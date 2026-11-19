// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import type { TestDef } from '../src/data/tests';
import { answerFor, otherEffects } from '../src/calc/answers';

const START = '2030-01-01';
const label = (s: string) => s;
const base: TestDef = {
  id: 't1', name: 'Alpha at night', category: 'Sleep and stress', kind: 'compare', status: 'Planned', round: 1,
  testSource: 'supp:Alpha', testRule: 'marked', testValue: '', compare: 'all other days', outcome: 'ketosis_same',
  readWhen: '', better: 'higher', start: START, end: addDays(START, 19), daysEachSide: 7, notes: '', retestAfterDays: 0, row: 2,
};

/** 20 days, Alpha on even days. Ketosis and calories follow `gap`; weight is noise. */
function days(gap: number, kcalGap = 0) {
  const out: DayRow[] = [];
  for (let i = 0; i < 21; i++) {
    const on = i % 2 === 0;
    const wobble = ((i * 7) % 5) * 0.1;
    out.push({ date: addDays(START, i), row: 0, ex: {}, supps: { Alpha: on }, f: { ketosis: 3 + (on ? gap : 0) + wobble, calories: 1800 + (on ? kcalGap : 0) + wobble * 100, weight: 100 - i * 0.01 } } as DayRow);
  }
  return new Map(out.map((d) => [d.date, d]));
}

describe('Answers', () => {
  it('names the best choice when the gap is clear', () => {
    const a = answerFor(base, [base], days(1), label, addDays(START, 25));
    expect(a.tone).toBe('clear');
    expect(a.title).toBe('Alpha at night');
    expect(a.short).toMatch(/^Best/);
  });

  it('says "not this" when the comparison days do better', () => {
    const a = answerFor(base, [base], days(-1), label, addDays(START, 25));
    expect(a.tone).toBe('clear');
    expect(a.title).toMatch(/^Not this/);
  });

  it('says either is fine when there is no difference', () => {
    const a = answerFor(base, [base], days(0), label, addDays(START, 25));
    expect(a.tone).toBe('none');
    expect(a.title).toBe('Either is fine');
  });

  it('says too early before 7 days a side', () => {
    const a = answerFor(base, [base], days(1), label, addDays(START, 6));
    expect(a.tone).toBe('early');
  });

  it('lists other measures with the main one first and flags a clear side effect', () => {
    const fx = otherEffects(base, days(1, 300), addDays(START, 25));
    expect(fx[0].id).toBe('ketosis_same');
    expect(fx[0].main).toBe(true);
    const kcal = fx.find((e) => e.id === 'calories_same')!;
    expect(kcal.verdict).toBe('worse'); // more calories on test days, and lower is better
    expect(fx.find((e) => e.id === 'weight_change_next')?.verdict ?? null).toBeNull();
  });

  it('reads side effects of a block test from days just before and after it', () => {
    // Alpha only from day 20 to 26, every day; days without it on either side.
    const map = new Map<string, DayRow>();
    for (let i = 0; i < 60; i++) {
      const on = i >= 20 && i <= 26;
      const wobble = ((i * 7) % 5) * 0.1;
      map.set(addDays(START, i), { date: addDays(START, i), row: 0, ex: {}, supps: { Alpha: on }, f: { ketosis: 3 + wobble, calories: 1800 + (on ? 300 : 0) + wobble * 100 } } as DayRow);
    }
    const block: TestDef = { ...base, start: addDays(START, 20), end: addDays(START, 26) };
    const fx = otherEffects(block, map, addDays(START, 59));
    const kcal = fx.find((e) => e.id === 'calories_same')!;
    expect(kcal.near).toBeGreaterThan(0);
    expect(kcal.gap).toBeGreaterThan(200);
    expect(kcal.verdict).toBe('worse');
    // Nothing before it: the days just after it ended fill in.
    const early: TestDef = { ...base, start: START, end: addDays(START, 6) };
    const map2 = new Map([...map].map(([d, r]) => [d, { ...r, supps: { Alpha: d <= addDays(START, 6) } } as DayRow]));
    const fx2 = otherEffects(early, map2, addDays(START, 59));
    expect(fx2.find((e) => e.main)!.near).toBe(7);
  });
});
