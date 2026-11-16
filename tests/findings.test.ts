// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import type { TestDef } from '../src/data/tests';
import { findAll, groupChanges, habitEffects, prepare, readPair, type Habit } from '../src/calc/findings';
import { OUTCOMES } from '../src/calc/testEngine';
import { habitCat, keyParts, measureCat } from '../src/calc/categories';

const day = (date: string, f: Record<string, number | string | null>, supps: Record<string, boolean> = {}): DayRow => ({ date, row: 0, f, ex: {}, supps }) as DayRow;
const mapOf = (ds: DayRow[]) => new Map(ds.map((d) => [d.date, d]));
const TODAY = '2034-01-01';
const pill: Habit = { source: 'supp:Pill', rule: 'marked', value: '', phrase: 'took Pill', name: 'Pill' };
const walk: Habit = { source: 'field:oura.walkMin', rule: 'at_least', value: '45', phrase: 'walked', name: 'Walk 45 min+' };
const noise = (i: number) => ((i * 37) % 11) / 2 - 2.5;

/** n days ending yesterday. `f(i, d)` builds each day. */
function days(n: number, f: (i: number, d: string) => DayRow) {
  return Array.from({ length: n }, (_, i) => f(i, addDays(TODAY, i - n)));
}

describe('Findings', () => {
  it('confirms a habit that helps in both earlier years and the last 12 months', () => {
    // Pill on alternate days; sleep score that night is 6 higher after a pill day.
    const ds = days(900, (i, d) => day(d, { 'oura.sleepScore': 75 + noise(i) + (i % 2 === 1 ? 6 : 0) }, { Pill: i % 2 === 0, Other: true }));
    const r = findAll(mapOf(ds), [pill], [], TODAY);
    const f = r.findings.find((x) => x.outcome === 'sleep_score_night')!;
    expect(f.group).toBe('confirmed');
    expect(f.helps).toBe(true);
    expect(f.sure).toBeGreaterThan(0.99);
    expect(f.change).toBe('same');
  });

  it("doesn't call a slow trend a finding", () => {
    // Walking rises over the years while sleep score drifts up too, with no day-to-day link.
    const ds = days(900, (i, d) => day(d, { 'oura.walkMin': i > 450 ? (i % 3 ? 60 : 10) : (i % 3 ? 10 : 60), 'oura.sleepScore': 60 + i / 30 + noise(i) }, { Other: true }));
    const r = findAll(mapOf(ds), [walk], [], TODAY);
    expect(r.findings.find((x) => x.outcome === 'sleep_score_night' && x.group === 'confirmed')).toBeUndefined();
  });

  it("treats a blank supplement as unknown on days nothing was marked", () => {
    // Pill every logged day; unlogged days (no supplements at all) have bad sleep but mustn't count as "no pill".
    const ds = days(400, (i, d) => (i % 4 === 0 ? day(d, { 'oura.sleepScore': 60 + noise(i) }, {}) : day(d, { 'oura.sleepScore': 80 + noise(i) }, { Pill: true })));
    const r = findAll(mapOf(ds), [pill], [], TODAY);
    expect(r.findings.some((x) => x.group === 'confirmed' || x.group === 'building')).toBe(false);
    const focus = r.findings.find((x) => x.group === 'focus')!;
    expect(focus.reason).toMatch(/only 0 days without/);
  });

  it('adds a focused test as its own period', () => {
    const ds = days(500, (i, d) => day(d, { 'oura.sleepScore': 75 + noise(i) + (i % 2 === 1 ? 4 : 0) }, { Pill: i % 2 === 0, Other: true }));
    const t = { kind: 'compare', testSource: 'supp:Pill', outcome: 'sleep_score_night', start: addDays(TODAY, -30), end: addDays(TODAY, -16), status: 'Planned' } as TestDef;
    const f = findAll(mapOf(ds), [pill], [t], TODAY).findings.find((x) => x.outcome === 'sleep_score_night')!;
    expect(f.eras.map((e) => e.label)).toContain('Focused test');
  });

  it('reads a combination as a 2×2', () => {
    // Long fast and low carbs each add 1 to ketosis next morning; together they add 3.
    const ds = days(400, (i, d) => {
      const fast = i % 2 === 0;
      const low = Math.floor(i / 2) % 2 === 0;
      return day(d, { 'fast.hours': fast ? 21 : 15, 'food.netCarbs': low ? 30 : 90 });
    });
    ds.forEach((x, i) => {
      const prev = ds[i - 1];
      if (!prev) return;
      const fast = (prev.f['fast.hours'] as number) >= 20;
      const low = (prev.f['food.netCarbs'] as number) < 50;
      x.f.ketosis = 2 + (fast ? 1 : 0) + (low ? 1 : 0) + (fast && low ? 1 : 0) + noise(i) / 10;
    });
    const p = prepare(mapOf(ds), TODAY);
    const r = readPair(p, { testSource: 'field:fast.hours', testRule: 'at_least', testValue: '20', andSource: 'field:food.netCarbs', andRule: 'below', andValue: '50', outcome: 'ketosis_next' })!;
    expect(r.ready).toBe(true);
    expect(r.cells.find((c) => c.a && c.b)!.raw).toBeGreaterThan(r.cells.find((c) => c.a && !c.b)!.raw!);
    expect(r.sure!).toBeGreaterThan(0.99);
  });

  it('remembers groups without flooding Today the first time', () => {
    const ds = days(900, (i, d) => day(d, { 'oura.sleepScore': 75 + noise(i) + (i % 2 === 1 ? 6 : 0) }, { Pill: i % 2 === 0, Other: true }));
    const found = findAll(mapOf(ds), [pill], [], TODAY).findings;
    const first = groupChanges([], found, TODAY);
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((r) => r.since === undefined)).toBe(true);
    const saved = first.map((r, i) => ({ ...r, row: i + 2 }));
    expect(groupChanges(saved, found, TODAY)).toEqual([]);
    const changed = groupChanges(saved.map((r) => ({ ...r, group: 'building' as const })), found, TODAY);
    expect(changed.some((r) => r.group === 'confirmed' && r.since === TODAY)).toBe(true);
  });

  it('lists what else changes on habit days, findings or not', () => {
    // Pill lifts sleep score and has no link to hours asleep.
    const ds = days(900, (i, d) => day(d, { 'oura.sleepScore': 75 + noise(i) + (i % 2 === 1 ? 6 : 0), 'oura.sleepHours': 7 + noise(i * 3) / 10 }, { Pill: i % 2 === 0, Other: true }));
    const p = prepare(mapOf(ds), TODAY, OUTCOMES.map((o) => o.id));
    const fx = habitEffects(p, pill, []);
    const score = fx.find((e) => e.outcome === 'sleep_score_night')!;
    expect(score.helps).toBe(true);
    expect(score.sure).toBeGreaterThan(0.99);
    const hours = fx.find((e) => e.outcome === 'sleep_hours_night')!;
    expect(hours.group).toBeNull();
    expect(fx[0].sure).toBeGreaterThanOrEqual(fx[fx.length - 1].sure);
  });

  it('puts findings into measure and habit categories', () => {
    expect(measureCat('hrv_night')).toBe('Sleep');
    expect(measureCat('weight_change_3')).toBe('Weight');
    expect(measureCat('bp_am_sys_next')).toBe('Heart and stress');
    expect(habitCat('supp:Pill')).toBe('Supplements');
    expect(habitCat('field:drink.lateMl')).toBe('Drinks');
    expect(habitCat('field:oura.walkMin')).toBe('Exercise and walking');
    expect(keyParts('field:fast.hours|at_least|20&field:food.netCarbs|below|50>ketosis_next')).toEqual({ sources: ['field:fast.hours', 'field:food.netCarbs'], outcome: 'ketosis_next' });
  });
});
