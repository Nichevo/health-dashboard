import { describe, expect, it } from 'vitest';
import { DEFAULT_WHEN, answerOf, answerText, checkHeader, checkInToRow, checkItemsFrom, itemsFor, parseCheckIns, parseWhen, partNow, partsInUse, partsOf } from '../src/data/checkins';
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
    // Allergy and night water are added even to a list saved before they existed.
    expect(items.map((i) => i.key)).toEqual(['mood', 'stool', 'eczema', 'bloating', 'allergy', 'night_water']);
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
    expect(header).toEqual(['Date', 'Eczema', 'Stool (Bristol)', 'Note', 'Time', 'Mood', 'Allergy', 'Night water', 'Allergy symptoms', 'Tags']);
    expect(checkInToRow({ date: '2026-11-19', time: '07:10', values: { mood: 4, stool: 4 }, tags: ['Office day'], note: '' }, header)).toEqual(['2026-11-19', '', '4', '', '07:10', '4', '', '', '', 'Office day']);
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

  it('reads a morning answer as about the day before, a midday or evening one as about that day', () => {
    const days = [day('2026-11-16'), day('2026-11-17'), day('2026-11-18')];
    mergeCheckIns(days, [
      { date: '2026-11-17', time: '07:00', values: { mood: 2, energy: 3 }, tags: [], note: '', row: 2 },
      { date: '2026-11-18', time: '07:00', values: { mood: 4, stool_midday: 5, mood_evening: 3, energy_evening: 4 }, tags: [], note: '', row: 3 },
    ]);
    const b = new Map(days.map((d) => [d.date, d]));
    const out = (id: string, d: string) => OUTCOMES.find((o) => o.id === id)!.value(b, d);
    // Morning of the 17th is about the 16th.
    expect(out('check_mood_next', '2026-11-16')).toBe(2);
    expect(out('check_energy_next', '2026-11-16')).toBe(3);
    // The 17th: the morning of the 18th; the 18th: that day's evening wins.
    expect(out('check_mood_next', '2026-11-17')).toBe(4);
    expect(out('check_mood_next', '2026-11-18')).toBe(3);
    expect(out('check_energy_next', '2026-11-18')).toBe(4);
    expect(out('check_stool_next', '2026-11-18')).toBe(1);
    // Charts: the evening answer stands in for an item with no morning answer that day.
    expect(days[2].f).toMatchObject({ 'check.mood': 4, 'check.mood_evening': 3, 'check.energy': 4, 'check.stool': 5 });
  });

  it('reads which part of the day each question is asked', () => {
    const w = parseWhen(DEFAULT_WHEN);
    expect(partsOf(w, 'mood')).toEqual(['morning', 'evening']);
    expect(partsOf(w, 'stool')).toEqual(['midday']);
    expect(partsOf(w, 'sleep_felt')).toEqual(['morning']);
    expect(partsOf(w, 'headache')).toEqual(['mid_morning']);
    expect(partsOf(w, 'allergy')).toEqual(['mid_morning', 'evening']);
    expect(partsOf(w, 'energy')).toEqual(['evening']);
    expect(w.tags).toBe('evening');
    const items = checkItemsFrom('Mood, Energy, Stool, Sleep felt');
    expect(partsInUse(items, w)).toEqual(['morning', 'mid_morning', 'midday', 'evening']);
    expect(itemsFor(items, w, 'evening').map((i) => i.key)).toEqual(['mood', 'energy', 'allergy']);
    expect(partNow(items, w, 8)).toBe('morning');
    expect(partNow(items, w, 9)).toBe('mid_morning');
    expect(partNow(items, w, 13)).toBe('midday');
    expect(partNow(items, w, 19)).toBe('evening');
    expect(parseWhen('Mood: morning and evening; rest: midday').rest).toEqual(['midday']);
    // "Wake up" is the morning part; "mid-morning" is its own.
    expect(parseWhen('Mood: wake up + mid-morning; Headache: Mid morning').items).toEqual({ mood: ['morning', 'mid_morning'], headache: ['mid_morning'] });
  });

  it('gives later parts their own columns so earlier answers stay apart', () => {
    const w = parseWhen(DEFAULT_WHEN);
    const header = checkHeader(['Date', 'Time', 'Mood', 'Energy', 'Stool (Bristol)', 'Tags', 'Note'], checkItemsFrom('Mood, Energy, Stool'), w);
    expect(header).toEqual(['Date', 'Time', 'Mood', 'Energy', 'Stool (Bristol)', 'Tags', 'Note', 'Mood evening', 'Energy evening', 'Stool midday', 'Allergy mid-morning', 'Allergy evening', 'Night water', 'Allergy symptoms', 'Mid-morning time', 'Midday time', 'Evening time']);
    const row = checkInToRow({ date: '2026-11-21', time: '07:10', eveTime: '21:00', values: { mood: 4, mood_evening: 3, energy_evening: 2, stool_midday: 4 }, tags: [], note: '' }, header);
    expect(row).toEqual(['2026-11-21', '07:10', '4', '', '', '', '', '3', '2', '4', '', '', '', '', '', '', '21:00']);
    const back = parseCheckIns([header, row])[0];
    expect(back.values).toEqual({ mood: 4, mood_evening: 3, energy_evening: 2, stool_midday: 4 });
    expect(back.eveTime).toBe('21:00');
    expect(answerOf(back, 'energy')).toBe(2);
    expect(answerOf(back, 'mood')).toBe(4);
  });

  it('asks allergy 0-3, with symptoms in their own column', () => {
    // A when setting saved before allergy existed puts it mid-morning and evening; one naming midday keeps midday.
    expect(partsOf(parseWhen('Sleep felt: morning; Everything else: evening'), 'allergy')).toEqual(['mid_morning', 'evening']);
    const old = parseWhen('Sleep felt: morning; Mood: morning + evening; Stool: midday; Allergy: midday; Everything else: evening');
    expect(partsOf(old, 'allergy')).toEqual(['midday']);
    const items = checkItemsFrom('Mood, Stool');
    expect(itemsFor(items, old, 'midday').map((i) => i.key)).toEqual(['stool', 'allergy']);
    // "Allergy: off" stops it, and no allergy columns are added.
    const off = parseWhen('Allergy: off; Everything else: evening');
    expect(itemsFor(items, off, 'midday')).toEqual([]);
    expect(checkHeader(['Date'], items, off)).not.toContain('Allergy symptoms');
    const header = checkHeader(['Date', 'Time'], items, old);
    expect(header).toEqual(['Date', 'Time', 'Mood', 'Mood evening', 'Stool midday', 'Allergy midday', 'Night water', 'Allergy symptoms', 'Midday time', 'Evening time', 'Tags', 'Note']);
    const row = checkInToRow({ date: '2026-11-28', time: '', midTime: '12:40', values: { allergy_midday: 2 }, symptoms: ['Sneezing', 'Itchy eyes'], tags: [], note: '' }, header);
    expect(row).toEqual(['2026-11-28', '', '', '', '', '2', '', 'Sneezing, Itchy eyes', '12:40', '', '', '']);
    const back = parseCheckIns([header, row])[0];
    expect(back.values).toEqual({ allergy_midday: 2 });
    expect(back.symptoms).toEqual(['Sneezing', 'Itchy eyes']);
    expect(answerText(items.find((i) => i.key === 'allergy')!, 2)).toBe('moderate');
  });

  it('asks night water at wake up and reads it as about the day before', () => {
    // Also with settings saved before it existed; "off" stops it.
    const items = checkItemsFrom('Mood');
    expect(itemsFor(items, parseWhen('Everything else: evening'), 'morning').map((i) => i.key)).toEqual(['night_water']);
    expect(itemsFor(items, parseWhen('Night water: off'), 'morning')).toEqual([]);
    const it = items.find((i) => i.key === 'night_water')!;
    expect([0, 1, 2, 3].map((v) => answerText(it, v))).toEqual(['none', 'sips', 'a glass', '2+ glasses']);
    const back = parseCheckIns([['Date', 'Time', 'Night water'], ['2026-11-18', '07:00', '2'], ['2026-11-19', '07:00', '0']]);
    expect(back.map((c) => c.values)).toEqual([{ night_water: 2 }, { night_water: 0 }]);
    const days = [day('2026-11-17'), day('2026-11-18')];
    mergeCheckIns(days, back);
    const b = new Map(days.map((d) => [d.date, d]));
    const out = OUTCOMES.find((o) => o.id === 'check_night_water_next')!;
    expect(out.value(b, '2026-11-17')).toBe(2);
    expect(out.value(b, '2026-11-18')).toBe(0);
  });

  it('saves mid-morning answers in their own columns and joins them with older ones', () => {
    const w = parseWhen(DEFAULT_WHEN);
    const items = checkItemsFrom('Headache');
    const existing = ['Date', 'Time', 'Headache', 'Allergy midday', 'Allergy symptoms', 'Midday time', 'Tags', 'Note'];
    const header = checkHeader(existing, items, w);
    expect(header).toEqual([...existing, 'Headache mid-morning', 'Allergy mid-morning', 'Allergy evening', 'Night water', 'Mid-morning time', 'Evening time']);
    const old = checkInToRow({ date: '2026-11-27', time: '07:00', midTime: '12:00', values: { headache: 2, allergy_midday: 1 }, tags: [], note: '' }, header);
    const now = checkInToRow({ date: '2026-11-29', time: '', mmTime: '09:30', values: { headache_mid_morning: 3, allergy_mid_morning: 2 }, symptoms: ['Sneezing'], tags: [], note: '' }, header);
    expect(now).toEqual(['2026-11-29', '', '', '', 'Sneezing', '', '', '', '3', '2', '', '', '09:30', '']);
    const [a, b] = parseCheckIns([header, old, now]);
    expect(b.values).toEqual({ headache_mid_morning: 3, allergy_mid_morning: 2 });
    expect(b.mmTime).toBe('09:30');
    expect(answerOf(a, 'headache')).toBe(2);
    expect(answerOf(b, 'headache')).toBe(3);
    const days = [day('2026-11-26'), day('2026-11-27'), day('2026-11-28'), day('2026-11-29')];
    mergeCheckIns(days, [a, b]);
    const by = new Map(days.map((d) => [d.date, d]));
    const out = (id: string, d: string) => OUTCOMES.find((o) => o.id === id)!.value(by, d);
    // Old wake-up headache is about the day before; a mid-morning one about that day.
    expect(out('check_headache_next', '2026-11-26')).toBe(2);
    expect(out('check_headache_next', '2026-11-29')).toBe(3);
    expect(out('check_allergy_next', '2026-11-27')).toBe(1);
    expect(out('check_allergy_next', '2026-11-29')).toBe(2);
    // Charts read one series per item.
    expect(days[1].f['check.allergy']).toBe(1);
    expect(days[3].f['check.allergy']).toBe(2);
    expect(days[3].f['check.headache']).toBe(3);
  });

  it('reads a midday allergy answer as about that same day', () => {
    const days = [day('2026-11-27'), day('2026-11-28')];
    mergeCheckIns(days, [{ date: '2026-11-28', time: '', midTime: '12:40', values: { allergy_midday: 0 }, tags: [], note: '', row: 2 }]);
    const b = new Map(days.map((d) => [d.date, d]));
    expect(OUTCOMES.find((o) => o.id === 'check_allergy_next')!.value(b, '2026-11-28')).toBe(0);
    expect(OUTCOMES.find((o) => o.id === 'check_allergy_next')!.value(b, '2026-11-27')).toBeNull();
    expect(days[1].f['check.allergy']).toBe(0);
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
