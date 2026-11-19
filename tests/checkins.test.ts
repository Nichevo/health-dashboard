import { describe, expect, it } from 'vitest';
import { checkHeader, checkInToRow, checkItemsFrom, parseCheckIns } from '../src/data/checkins';
import { mergeCheckIns } from '../src/data/store';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import { endOf, planOn, progress } from '../src/calc/experiments';
import type { Experiment } from '../src/data/experiments';
import { MEASURES, pattern, seasonOf, standouts, weekdayOf } from '../src/calc/patterns';
import { OUTCOMES } from '../src/calc/testEngine';

const day = (date: string, f: Record<string, number> = {}): DayRow => ({ date, row: 1, f, ex: {}, supps: {} } as unknown as DayRow);

describe('check-ins', () => {
  it('reads known items by name and keeps their scales; others are 1-5', () => {
    const items = checkItemsFrom('Mood, Stool, Eczema, Bloating');
    expect(items.map((i) => i.key)).toEqual(['mood', 'stool', 'eczema', 'bloating']);
    expect(items[1].max).toBe(7);
    expect(items[2].min).toBe(0);
    expect(items[3].max).toBe(5);
  });

  it('reads a tab with only some item columns and adds missing columns', () => {
    const rows = [['Date', 'Eczema', 'Stool (Bristol)', 'Note'], ['2020-02-10', '2', '5', 'a note'], ['2020-02-15', '2.5', '0'], ['2019-01-03', '1']];
    const cs = parseCheckIns(rows);
    expect(cs.map((c) => c.date)).toEqual(['2019-01-03', '2020-02-10', '2020-02-15']);
    expect(cs[1].values).toEqual({ eczema: 2, stool: 5 });
    expect(cs[1].note).toBe('a note');
    const header = checkHeader(rows[0], checkItemsFrom('Mood, Eczema, Stool'));
    expect(header).toEqual(['Date', 'Eczema', 'Stool (Bristol)', 'Note', 'Time', 'Mood', 'Tags']);
    expect(checkInToRow({ date: '2026-11-19', time: '07:10', values: { mood: 4, stool: 4 }, tags: ['Office day'], note: '' }, header)).toEqual(['2026-11-19', '', '4', '', '07:10', '4', 'Office day']);
  });

  it('puts answers and tags on the day; no stool is left out of the stool reading', () => {
    const days = [day('2026-11-17'), day('2026-11-18'), day('2026-11-19')];
    mergeCheckIns(days, [
      { date: '2026-11-17', time: '', values: { stool: 6, mood: 3 }, tags: ['Office day'], note: '', row: 2 },
      { date: '2026-11-18', time: '', values: { stool: 0 }, tags: ['Travel'], note: '', row: 3 },
    ]);
    expect(days[0].f).toMatchObject({ 'check.stool': 6, 'check.stoolOff': 2, 'check.mood': 3, 'tag.office_day': 1, 'tag.travel': 0 });
    expect(days[1].f['check.stoolOff']).toBeUndefined();
    expect(days[1].f['tag.office_day']).toBe(0);
    expect(days[2].f['tag.office_day']).toBeUndefined();
  });

  it('turns answers into next-morning outcomes', () => {
    const b = new Map([day('2026-11-17'), day('2026-11-18', { 'check.mood': 4, 'check.stoolOff': 1 })].map((d) => [d.date, d]));
    expect(OUTCOMES.find((o) => o.id === 'check_mood_next')!.value(b, '2026-11-17')).toBe(4);
    expect(OUTCOMES.find((o) => o.id === 'check_stool_next')!.value(b, '2026-11-17')).toBe(1);
  });
});

const exp = (over: Partial<Experiment> = {}): Experiment => ({
  id: 'x1', name: 'Magnesium', source: 'supp:Magnesium', rule: 'marked', value: '', habitName: 'Magnesium', outcomes: ['sleep_score_night'],
  schedule: 'weeks', start: '2026-11-02', weeks: 4, status: 'Running', note: '', row: 2, ...over,
});

describe('experiments', () => {
  it('plans on and off days for each schedule', () => {
    const e = exp();
    expect(endOf(e)).toBe('2026-11-29');
    expect(planOn(e, '2026-11-01')).toBeNull();
    expect(planOn(e, '2026-11-08')).toBe(true);
    expect(planOn(e, '2026-11-09')).toBe(false);
    expect(planOn(e, '2026-11-30')).toBeNull();
    const alt = exp({ schedule: 'alternate' });
    expect([0, 1, 2, 3].map((i) => planOn(alt, addDays(alt.start, i)))).toEqual([true, false, true, false]);
    const rnd = exp({ schedule: 'random' });
    const week = (w: number) => [0, 1, 2, 3, 4, 5, 6].filter((i) => planOn(rnd, addDays(rnd.start, w * 7 + i))).length;
    expect([week(0), week(1), week(2), week(3)]).toEqual([4, 3, 4, 3]);
    // The same on every device.
    expect(planOn(rnd, '2026-11-05')).toBe(planOn({ ...rnd }, '2026-11-05'));
  });

  it('counts followed days from the logs', () => {
    const e = exp();
    const days = [day('2026-11-02'), day('2026-11-03'), day('2026-11-09')];
    days[0].supps = { Magnesium: true };
    days[1].supps = { Fish: true, Magnesium: false }; // logged, no magnesium: a miss on an on day
    days[2].supps = { Fish: true, Magnesium: false }; // off day, followed
    const p = progress(e, new Map(days.map((d) => [d.date, d])), '2026-11-10');
    expect(p).toMatchObject({ days: 8, followed: 2, missed: 1, unknown: 5, onDays: 1, offDays: 2, today: false });
  });
});

describe('weekdays and seasons', () => {
  it('knows weekdays and southern and northern seasons', () => {
    expect(weekdayOf('2026-11-16')).toBe(0); // a Monday
    expect(seasonOf('2025-12-10', 'south')).toEqual({ season: 0, year: 2026 });
    expect(seasonOf('2026-07-01', 'south').season).toBe(2);
    expect(seasonOf('2026-07-01', 'north').season).toBe(0);
  });

  it('finds a weekday that runs worse, against the rest of its week', () => {
    const days: DayRow[] = [];
    const start = '2024-01-01';
    for (let i = 0; i < 700; i++) {
      const d = addDays(start, i);
      // Friday nights sleep 8 points worse; a slow drift and some noise everywhere.
      const noise = ((i * 37) % 11) - 5;
      days.push(day(d, { 'oura.sleepScore': 80 + i / 100 + noise }));
    }
    // Night measures sit on the evening: Friday's night is Saturday's row.
    for (const d of days) if (weekdayOf(d.date) === 5) d.f['oura.sleepScore'] = (d.f['oura.sleepScore'] as number) - 8;
    const by = new Map(days.map((d) => [d.date, d]));
    const m = MEASURES.find((x) => x.id === 'sleep_score_night')!;
    const p = pattern(by, m, addDays(start, 700), 'south');
    expect(p.weekdays[4].diff!).toBeLessThan(-6);
    expect(p.weekdays[4].sure).toBeGreaterThan(0.99);
    const top = standouts([p]);
    expect(top[0]).toMatchObject({ what: 'weekday', good: false });
    expect(top[0].bar.label).toBe('Fri');
  });
});
