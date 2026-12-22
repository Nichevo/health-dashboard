// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import type { LifeEvent } from '../src/data/lifeEvents';
import { matches, valueProblem } from '../src/calc/testEngine';
import { didStrength } from '../src/data/tracking';
import { markAddedMoves } from '../src/data/store';
import { bestCutoff, cutoffs, findAll, kindOfKey, laggedSeries, moreHabits, prepare, readEventEffect, type Habit } from '../src/calc/findings';

const TODAY = '2034-01-01';
const day = (date: string, f: Record<string, number | string | null>, supps: Record<string, boolean> = {}, ex: DayRow['ex'] = {}): DayRow => ({ date, row: 0, f, ex, supps }) as DayRow;
const mapOf = (ds: DayRow[]) => new Map(ds.map((d) => [d.date, d]));
function rng(seed: number) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}
const gauss = (r: () => number) => r() + r() + r() + r() + r() + r() - 3;
const days = (n: number, f: (i: number, d: string) => DayRow) => Array.from({ length: n }, (_, i) => f(i, addDays(TODAY, i - n)));

describe('More habits', () => {
  it('reads each strength exercise on its own, and weekends', () => {
    const d = day('2033-06-04', {}, {}, { pushups: { target: 20, actual: 20 }, squats: { target: 20, actual: 0 } });
    expect(matches(d, 'ex:pushups', 'marked', '')).toBe(true);
    expect(matches(d, 'ex:squats', 'marked', '')).toBe(false);
    expect(matches(d, 'ex:any', 'marked', '')).toBe(true);
    expect(matches(d, 'dow:weekend', 'marked', '')).toBe(true); // a Saturday
    expect(matches(day('2033-06-06', {}), 'dow:weekend', 'marked', '')).toBe(false);
  });

  it('counts a day with only an added move as a strength day', () => {
    const m = mapOf([day('2033-06-04', {}), day('2033-06-05', {}), day('2033-06-06', {})]);
    markAddedMoves(m, [
      { date: '2033-06-04', exercise: 'wallsit', amount: 2, kg: null, row: 2 },
      { date: '2033-06-05', exercise: 'wallsit', amount: 0, kg: 8, row: 3 }, // only the weight changed
      { date: '2033-07-01', exercise: 'wallsit', amount: 2, kg: null, row: 4 }, // no Tracking row
    ]);
    expect([...m.values()].map(didStrength)).toEqual([true, false, false]);
    expect(matches(m.get('2033-06-04'), 'ex:any', 'marked', '')).toBe(true);
  });

  it('asks for a value before a rule can be saved', () => {
    expect(valueProblem('at_least', '')).toMatch(/number/);
    expect(valueProblem('below', ' ')).toMatch(/number/);
    expect(valueProblem('below', '1,500')).toMatch(/number/);
    expect(valueProblem('at_least', '0')).toBeNull();
    expect(valueProblem('before_time', '7pm')).toMatch(/HH:MM/);
    expect(valueProblem('after_time', '19:00')).toBeNull();
    expect(valueProblem('marked', '')).toBeNull();
  });

  it('sets bedtime, step and calorie cut-offs from your own last year', () => {
    const r = rng(4);
    const ds = days(400, (i, d) => day(d, { 'oura.bedEve': 600 + Math.round(gauss(r) * 40), 'oura.steps': 7000 + Math.round(gauss(r) * 2500), 'food.kcal': 1800 + Math.round(gauss(r) * 300), 'fast.hours': 16 }, {}, { plank: { target: 1, actual: i % 3 ? 0 : 1 } }));
    const hs = moreHabits(mapOf(ds), TODAY, [{ key: 'plank', label: 'Plank' }, { key: 'situps', label: 'Situps' }]);
    const names = hs.map((h) => h.name);
    expect(names.some((n) => /^In bed before \d\d:\d\d$/.test(n))).toBe(true);
    expect(names.some((n) => /^Under [\d,]+ steps$/.test(n))).toBe(true);
    expect(names.some((n) => /kcal day$/.test(n))).toBe(true);
    expect(names).toContain('Plank');
    expect(names).not.toContain('Situps');
    expect(names).toContain('Weekend');
    expect(names).toContain('Fast 24 h+');
  });

  it("doesn't read a step habit against steps that same day", () => {
    const r = rng(8);
    const steps: Habit = { source: 'field:oura.steps', rule: 'below', value: '5000', phrase: 'did under 5,000 steps', name: 'Under 5,000 steps' };
    const ds = days(600, (i, d) => { const s = i % 2 ? 3000 : 9000; return day(d, { 'oura.steps': s + Math.round(gauss(r) * 200), 'oura.sleepScore': 75 + gauss(r) }, { Other: true }); });
    const res = findAll(mapOf(ds), [steps], [], TODAY);
    expect(res.findings.some((f) => f.outcome === 'steps_same' && f.kind === 'daily')).toBe(false);
  });
});

describe('Days later', () => {
  it('only counts a habit from days before when it was not done since', () => {
    expect(laggedSeries([true, false, false, true, false, null, false], 2)).toEqual([null, null, true, null, null, null, null]);
    expect(laggedSeries([false, false, false], 2)).toEqual([null, null, false]);
  });

  it('finds a habit that changes sleep 2 days later and not the same day', () => {
    const r = rng(12);
    const pill: Habit = { source: 'supp:Pill', rule: 'marked', value: '', phrase: 'took Pill', name: 'Pill' };
    // Pill on random days; sleep that is helped 2 nights later (the night of date i+1 belongs to day i).
    const took = Array.from({ length: 1500 }, () => r() < 0.3);
    const ds = days(1500, (i, d) => day(d, { 'oura.sleepScore': 75 + gauss(r) * 0.8 + (took[i - 3] ? 5 : 0) }, { Pill: took[i], Other: true }));
    const res = findAll(mapOf(ds), [pill], [], TODAY);
    const later = res.findings.find((f) => f.kind === 'later' && f.outcome === 'sleep_score_night' && f.key.includes('~lag2>'));
    expect(later?.helps).toBe(true);
    expect(later?.group).toBe('confirmed');
    expect(kindOfKey(later!.key)).toBe('later');
    expect(res.checkedBy.later).toBeGreaterThan(0);
  });
});

describe('Life events', () => {
  it('reads the 2 weeks after each event against the 4 weeks before', () => {
    const r = rng(5);
    const evs: LifeEvent[] = [100, 250, 400, 550].map((i, k) => ({ kind: 'Travel', from: addDays(TODAY, i - 700), to: addDays(TODAY, i - 700 + 6), note: '', leaveOut: true, row: k + 2 }));
    const after = new Set<number>();
    for (const i of [100, 250, 400, 550]) for (let j = 7; j < 21; j++) after.add(i + j);
    const ds = days(700, (i, d) => day(d, { 'oura.sleepScore': 75 + gauss(r) * 0.8 - (after.has(i - 1) ? 6 : 0) }));
    const p = prepare(mapOf(ds), TODAY);
    const e = readEventEffect(p, 'Travel', evs, 'sleep_score_night')!;
    expect(e.kind).toBe('event');
    expect(e.eras.length).toBe(4);
    expect(e.gap).toBeLessThan(-3);
    expect(e.group).toBe('confirmed');
    expect(kindOfKey(e.key)).toBe('event');
  });
});

describe('Best cut-off', () => {
  it('shows the read at several cut-offs and picks the one nearest the real line', () => {
    const r = rng(21);
    const walk: Habit = { source: 'field:oura.walkMin', rule: 'at_least', value: '20', phrase: 'walked', name: 'Walk 20 min+' };
    // That night's sleep is on the next date's row.
    let prev = 0;
    const ds = days(1000, (_i, d) => { const m = Math.round(r() * 90); const row = day(d, { 'oura.walkMin': m, 'oura.sleepScore': 75 + (prev >= 45 ? 4 : 0) + gauss(r) * 0.8 }); prev = m; return row; });
    const p = prepare(mapOf(ds), TODAY);
    const cs = cutoffs(p, walk, 'sleep_score_night');
    expect(cs.length).toBeGreaterThanOrEqual(5);
    const best = bestCutoff(cs, 'higher')!;
    expect(best.value).toBeGreaterThanOrEqual(35);
    expect(best.value).toBeLessThanOrEqual(55);
  });
});
