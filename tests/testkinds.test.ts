// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import type { OuraDay } from '../src/data/oura';
import { parseTests, type TestDef } from '../src/data/tests';
import { compareFilter, evaluate } from '../src/calc/testEngine';
import { evaluateAlert, evaluateEvent, illness, retestsDue, seasonal } from '../src/calc/testKinds';

const START = '2030-01-01';
const day = (date: string, f: Record<string, number | null>): DayRow => ({ date, row: 0, f, ex: {}, supps: {} }) as DayRow;
const mapOf = (ds: DayRow[]) => new Map(ds.map((d) => [d.date, d]));

const base: TestDef = {
  id: 't1', name: 'Sample', category: 'Weight loss', kind: 'event', status: 'Planned', round: 1,
  testSource: 'field:food.bigDay', testRule: 'at_least', testValue: '1', compare: 'all other days',
  outcome: 'weight_back', readWhen: '', better: '', start: START, end: undefined, daysEachSide: 4, notes: '', retestAfterDays: 0, row: 2,
};

describe('Event tests', () => {
  it('counts mornings until weight is back, and treats a new event mid-recovery as the same one', () => {
    const kg = [100, 100.6, 100.3, 99.9, 100, 100, 100.2, 99.8, 100, 100, 100, 100, 100, 100];
    const big = new Set([0, 1, 6]);
    const ds = kg.map((w, i) => day(addDays(START, i), { weight: w, 'food.bigDay': big.has(i) ? 1 : 0 }));
    const r = evaluateEvent(base, mapOf(ds), addDays(START, 13));
    // Day 0: back on day 3 (99.9 <= 100). Day 1 is inside that recovery. Day 6: back the next morning.
    expect(r.events.map((e) => [e.date, e.days])).toEqual([[addDays(START, 6), 1], [START, 3]]);
    expect(r.avgDays).toBe(2);
    expect(r.status).toBe('collecting');
  });

  it('waits when the recovery window runs past today', () => {
    const ds = [day(START, { weight: 100, 'food.bigDay': 1 }), day(addDays(START, 1), { weight: 101 })];
    const r = evaluateEvent(base, mapOf(ds), addDays(START, 1));
    expect(r.events[0].waiting).toBe(true);
    expect(r.counted).toBe(0);
  });
});

describe('Early warnings', () => {
  const today = addDays(START, 60);
  const series = (before: number, now: number) => Array.from({ length: 56 }, (_, i) => day(addDays(today, -56 + i), { 'oura.lowestHr': i < 28 ? before : now }));
  const alert = { testSource: 'field:oura.lowestHr', testValue: '1.5', better: 'lower' as const };

  it('turns Rising when the last 28 days move the wrong way by the limit', () => {
    expect(evaluateAlert(alert, mapOf(series(55, 57)), today).state).toBe('rising');
    expect(evaluateAlert(alert, mapOf(series(55, 56)), today).state).toBe('quiet');
    expect(evaluateAlert(alert, mapOf(series(57, 55)), today).state).toBe('quiet');
  });

  it('reads a percentage limit and the higher-is-better direction', () => {
    const pct = { testSource: 'field:oura.lowestHr', testValue: '5%', better: 'higher' as const };
    expect(evaluateAlert(pct, mapOf(series(60, 56)), today).state).toBe('rising');
    expect(evaluateAlert(pct, mapOf(series(60, 58)), today).state).toBe('quiet');
  });

  it('says no data with too few readings', () => {
    expect(evaluateAlert(alert, mapOf([day(addDays(today, -1), { 'oura.lowestHr': 50 })]), today).state).toBe('no_data');
  });
});

describe('Compare limits', () => {
  it('leaves out days outside the compare limit', () => {
    expect(compareFilter('below 100')).toEqual({ rule: 'below', value: '100' });
    expect(compareFilter('all other days')).toBeNull();
    const ds = [30, 40, 70, 80, 150].map((c, i) => day(addDays(START, i), { 'food.netCarbs': c, ketosis: 3 }));
    const r = evaluate({ testSource: 'field:food.netCarbs', testRule: 'below', testValue: '50', compare: 'below 100', outcome: 'ketosis_same', start: START, end: addDays(START, 4), daysEachSide: 7, better: '' }, mapOf(ds), addDays(START, 10));
    expect([r.test.length, r.comparison.length]).toEqual([2, 2]); // 150 g left out
  });
});

describe('Tests tab', () => {
  it('reads start and end saved as date cells, and the retest column', () => {
    const rows = [
      ['id', 'name', 'kind', 'start', 'end', 'retest_after_days'],
      ['t1', 'Sample', 'compare', 47484, '2030-01-14', 90],
    ];
    const [t] = parseTests(rows);
    expect(t.start).toBe('2030-01-01');
    expect(t.end).toBe('2030-01-14');
    expect(t.retestAfterDays).toBe(90);
    const [u] = parseTests([['name', 'test_rule', 'test_value'], ['Late coffee', 'before_time', 0.5]]);
    expect(u.testValue).toBe('12:00');
  });

  it('suggests a retest once the latest round is old enough', () => {
    const done = { ...base, kind: 'compare' as const, end: START, retestAfterDays: 30 };
    expect(retestsDue([done], addDays(START, 29))).toHaveLength(0);
    expect(retestsDue([done], addDays(START, 30))).toHaveLength(1);
    expect(retestsDue([done, { ...done, round: 2, start: addDays(START, 31), end: addDays(START, 44) }], addDays(START, 40))).toHaveLength(0);
  });
});

describe('History questions', () => {
  const o = (date: string, x: Partial<OuraDay>): OuraDay => ({ date, sleepScore: 80, hrv: 30, stressMin: 40, lowestHr: 55, tempDev: 0, ...x }) as OuraDay;

  it('averages by calendar month', () => {
    const s = seasonal([o('2030-01-05', { sleepScore: 70 }), o('2031-01-05', { sleepScore: 80 }), o('2030-06-01', { sleepScore: 90 })]);
    expect(s.rows[0].sleep).toBe(75);
    expect(s.rows[5].sleep).toBe(90);
    expect(s.from).toBe('2030-01-05');
  });

  it('finds the first warm night of each run and what HR did before it', () => {
    const days: OuraDay[] = [];
    for (let i = 0; i < 40; i++) days.push(o(addDays(START, i), { lowestHr: i >= 32 && i < 35 ? 58 : 55, tempDev: i === 35 || i === 36 ? 0.7 : 0 }));
    const r = illness(days, 0.5);
    expect(r.episodes).toHaveLength(1);
    expect(r.episodes[0].date).toBe(addDays(START, 35));
    expect(r.hrChange).toBeCloseTo(3);
  });
});
