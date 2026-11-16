// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import type { TestDef } from '../src/data/tests';
import { evaluate } from '../src/calc/testEngine';
import { answerFor, thenAndNow } from '../src/calc/answers';

const day = (date: string, f: Record<string, number | null>, supps: Record<string, boolean> = {}): DayRow => ({ date, row: 0, f, ex: {}, supps }) as DayRow;
const mapOf = (ds: DayRow[]) => new Map(ds.map((d) => [d.date, d]));

const base: TestDef = {
  id: 't', name: 'Pill every day', category: 'x', kind: 'compare', status: 'Planned', round: 1,
  testSource: 'supp:Pill', testRule: 'marked', testValue: '', compare: 'all other days', outcome: 'stress_same',
  readWhen: '', better: 'lower', start: '2032-03-01', end: '2032-03-07', daysEachSide: 7, notes: '', retestAfterDays: 0,
} as TestDef;

/** Days from `from` for `n` days: pill on alternate days lowers stress by `effect`, with a little noise. */
function series(from: string, n: number, effect: number, everyDayFrom?: string) {
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(from, i);
    const on = everyDayFrom && d >= everyDayFrom ? true : i % 2 === 0;
    return day(d, { 'oura.stressMin': 60 - (on ? effect : 0) + ((i * 7) % 5) - 2 }, { Pill: on });
  });
}

describe('Block tests borrow other days from before', () => {
  it('reads a week of every-day pills against the days just before', () => {
    const byDate = mapOf(series('2032-02-01', 36, 10, '2032-03-01'));
    const r = evaluate(base, byDate, '2032-03-20');
    expect(r.test.length).toBe(7);
    expect(r.comparison.length).toBe(7);
    expect(r.before).toBe(7);
    expect(r.verdict).toBe('clear');
  });
  it('says plainly when a finished test had too few days', () => {
    const byDate = mapOf(series('2032-03-01', 7, 10, '2032-03-01'));
    const a = answerFor(base, [base], byDate, (s) => s, '2032-03-20');
    expect(a.tag).toBe('Ended, too few days');
    expect(a.short).toMatch(/^Too few days/);
  });
});

describe('Then and now', () => {
  const t = { ...base, start: '2032-03-01', end: '2032-03-14' };
  it('pools history and the test into one confidence that the pill helps', () => {
    const byDate = mapOf(series('2030-01-01', 805, 8));
    const tn = thenAndNow(t, byDate, '2032-03-20')!;
    expect(tn.rows.map((r) => r.label)).toEqual(['Earlier years', 'Last 12 months', 'This test']);
    expect(tn.change).toBe('same');
    expect(tn.confidence!.better).toBe('test');
    expect(tn.confidence!.sure).toBeGreaterThan(0.99);
  });
  it('spots an effect that has faded', () => {
    const early = series('2030-01-01', 440, 12);
    const late = series('2031-03-16', 351, 2);
    const tn = thenAndNow(t, mapOf([...early, ...late]), '2032-03-02')!;
    expect(tn.change).toBe('weaker');
  });
  it('has low confidence when there is no effect', () => {
    const byDate = mapOf(series('2031-01-01', 420, 0));
    const tn = thenAndNow(t, byDate, '2032-03-20')!;
    expect(tn.confidence!.sure).toBeLessThan(0.9);
  });
});
