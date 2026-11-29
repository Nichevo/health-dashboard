// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import { findAll, prepare, type Habit } from '../src/calc/findings';
import { dayDots, lagGaps, lagOf } from '../src/calc/evidence';

const day = (date: string, f: Record<string, number | string | null>, supps: Record<string, boolean> = {}): DayRow => ({ date, row: 0, f, ex: {}, supps }) as DayRow;
const TODAY = '2034-01-01';
const pill: Habit = { source: 'supp:Pill', rule: 'marked', value: '', phrase: 'took Pill', name: 'Pill' };
const noise = (i: number) => ((i * 37) % 11) / 2 - 2.5;

describe('the days behind a finding', () => {
  const ds = Array.from({ length: 900 }, (_, i) => day(addDays(TODAY, i - 900), { 'oura.sleepScore': 75 + noise(i) + (i % 2 === 1 ? 6 : 0) }, { Pill: i % 2 === 0, Other: true }));
  const byDate = new Map(ds.map((d) => [d.date, d]));
  const f = findAll(byDate, [pill], [], TODAY).findings.find((x) => x.outcome === 'sleep_score_night')!;
  const p = prepare(byDate, TODAY);

  it('splits the last year into days with and without, plain values', () => {
    const dots = dayDots(p, f);
    expect(dots.length).toBeGreaterThan(300);
    expect(dots.every((d) => d.date >= addDays(TODAY, -365))).toBe(true);
    const mean = (on: boolean) => { const xs = dots.filter((d) => d.on === on).map((d) => d.v); return xs.reduce((a, b) => a + b, 0) / xs.length; };
    expect(mean(true) - mean(false)).toBeGreaterThan(4);
  });

  it('reads the same habit at other lags', () => {
    expect(lagOf(f)).toBe(0);
    const g = lagGaps(p, f);
    expect(g.map((x) => x.lag)).toEqual([0, 1, 2, 3]);
    expect(g[0].gap).toBeGreaterThan(4);
    expect(lagOf({ key: 'supp:Pill~lag2>sleep_score_night' })).toBe(2);
  });
});
