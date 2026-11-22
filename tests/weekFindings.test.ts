// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';
import type { FindingRecord } from '../src/data/findings';
import { groupChanges, type Finding, type Habit } from '../src/calc/findings';
import { areaOf, isObvious, miniChart, weekLines } from '../src/calc/weekFindings';

const TODAY = '2026-03-15';

const habit = (source: string, rule: Habit['rule'], value: string, name: string): Habit => ({ source, rule, value, name, phrase: name });

function finding(h: Habit, outcome: string, o: Partial<Finding> = {}): Finding {
  return {
    key: `${h.source}|${h.rule}|${h.value}>${outcome}`, kind: 'daily', habit: h, outcome, outcomeLabel: outcome, unit: '', better: 'higher',
    group: 'confirmed', sure: 0.99, helps: true, gap: 1, se: 0.1, lo: 0.9, hi: 1.1, rawGap: 1, rawSe: 0.1, sd: 1, notice: 0.5, pNotice: 0.9,
    worth: 100, inflation: 1, testMean: 1, otherMean: 0, test: 50, other: 50, eras: [], change: 'same', score: 1, ...o,
  } as Finding;
}

const rec = (f: Finding, o: Partial<FindingRecord> = {}): FindingRecord => ({ key: f.key, name: f.habit.name, group: f.group, since: TODAY, sure: f.sure, row: 2, ...o });

function days(n: number, fill: (i: number) => Record<string, number>): Map<string, DayRow> {
  const m = new Map<string, DayRow>();
  for (let i = 0; i < n; i++) {
    const date = addDays(TODAY, i - n);
    m.set(date, { date, row: i + 2, f: fill(i), ex: {}, supps: {} });
  }
  return m;
}

describe('weekly summary findings', () => {
  it('sorts outcomes into areas', () => {
    expect(areaOf('weight_change_3')).toBe('Weight');
    expect(areaOf('awake_night')).toBe('Sleep and recovery');
    expect(areaOf('ketosis_2')).toBe('Food, ketosis and glucose');
    expect(areaOf('stress_same')).toBe('Stress and heart');
  });

  it('treats food explaining food as obvious', () => {
    const kcal = habit('field:food.kcal', 'below', '1400', 'Under 1,400 kcal day');
    expect(isObvious(finding(kcal, 'net_carbs_same'))).toBe(true);
    expect(isObvious(finding(kcal, 'weight_change_next'))).toBe(false);
    expect(isObvious(finding(habit('field:oura.steps', 'below', '8500', 'Under 8,500 steps'), 'net_carbs_same'))).toBe(false);
  });

  it('puts one habit on one line, pairs opposite habits, and keeps obvious ones aside', () => {
    const early = habit('field:oura.bedEve', 'below', '22.25', 'In bed before 22:15');
    const late = habit('field:oura.bedEve', 'at_least', '23.25', 'In bed 23:15 or later');
    const kcal = habit('field:food.kcal', 'below', '1400', 'Under 1,400 kcal day');
    const fs = [
      finding(early, 'sleep_hours_night'), finding(early, 'awake_night'), finding(late, 'sleep_hours_night', { helps: false, gap: -1 }),
      finding(kcal, 'weight_change_next'), finding(kcal, 'net_carbs_same'),
      finding(habit('field:oura.steps', 'below', '8500', 'Under 8,500 steps'), 'weight_change_next', { group: 'faded' }),
    ];
    const w = weekLines(fs.map((f) => rec(f, f.habit.name.startsWith('In bed 23') ? { moves: 3 } : {})), fs, () => 1, new Map(), TODAY);
    const sleep = w.confirmed.find((g) => g.area === 'Sleep and recovery')!;
    expect(sleep.lines).toHaveLength(1);
    expect(sleep.lines[0].habits.map((h) => h.habit.name)).toEqual(['In bed before 22:15', 'In bed 23:15 or later']);
    expect(sleep.lines[0].habits[0].effects).toHaveLength(2);
    expect(sleep.lines[0].onOff).toBe(true);
    expect(w.obvious).toHaveLength(1);
    expect(w.faded[0].lines[0].fadedWhy).toBe('Not done in the last 4 weeks');
    expect(w.counts).toEqual({ confirmed: 5, faded: 1 });
  });

  it('charts the last 14 days with habit days marked, and says when there are too few', () => {
    const h = habit('field:oura.walkMin', 'at_least', '45', 'Walk 45 min+');
    const f = finding(h, 'steps_same');
    const byDate = days(20, (i) => ({ 'oura.walkMin': i % 2 ? 60 : 10, 'oura.steps': i % 2 ? 12000 : 6000 }));
    const c = miniChart(byDate, { habits: [{ habit: h, mark: 1, effects: [] }], lead: f }, TODAY);
    expect(c.days).toHaveLength(14);
    expect(c.days[c.days.length - 1].date).toBe(addDays(TODAY, -1));
    expect(c.avg.with1).toBe(12000);
    expect(c.avg.without).toBe(6000);
    expect(c.thin).toBeUndefined();
    const rare = days(20, (i) => ({ 'oura.walkMin': i === 19 ? 60 : 10, 'oura.steps': 8000 }));
    expect(miniChart(rare, { habits: [{ habit: h, mark: 1, effects: [] }], lead: f }, TODAY).thin).toMatch(/Only 1 day/);
  });

  it('counts group changes so on-and-off findings can be spotted', () => {
    const f = finding(habit('field:oura.steps', 'below', '8500', 'Under 8,500 steps'), 'weight_change_next');
    const saved: FindingRecord[] = [{ ...rec(f), group: 'building', moves: 2, method: 2 }];
    expect(groupChanges(saved, [f], TODAY)[0].moves).toBe(3);
    expect(groupChanges([{ ...rec(f), method: 2 }], [], TODAY)[0].moves).toBe(1);
  });
});
