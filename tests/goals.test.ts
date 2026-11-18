import { describe, expect, it } from 'vitest';
import { chosenGoals, focusOptions, goalStatus, weekGoal, type GoalSettings } from '../src/calc/goals';
import { addDays } from '../src/data/dates';
import type { DayRow } from '../src/data/tracking';

const s: GoalSettings = { goalKg: 90, goalPaceKgPerWeek: 0.5, walkTargetMin: 45, stepsTarget: 8000, sleepGoalHours: 7, fastGoalHours: 18, strengthDaysGoal: 4, netCarbsLimit: 50 };
const today = '2026-03-01';
const days: DayRow[] = [];
for (let i = 0; i < 60; i++) {
  const date = addDays(today, -59 + i);
  days.push({ date, row: i + 4, f: { weight: 100 - i * 0.1, 'oura.walkMin': i % 7 < 4 ? 50 : 20, 'oura.sleepHours': 6.5 }, ex: {}, supps: {} } as unknown as DayRow);
}
const m = { days, byDate: new Map(days.map((d) => [d.date, d])) };

describe('goals', () => {
  it('defaults to weight, walking and sleep, max 3, known kinds only', () => {
    expect(chosenGoals(s)).toEqual(['weight', 'walking', 'sleep']);
    expect(chosenGoals({ ...s, goals: 'Steps, nonsense, carbs, fast, sleep' })).toEqual(['steps', 'carbs', 'fast']);
  });

  it('reads each goal from logged data', () => {
    const walk = goalStatus('walking', m, s, today)!;
    expect(walk.onTrack).toBe(false);
    expect(walk.now).toMatch(/^4\.0 days a week/);
    const sleep = goalStatus('sleep', m, s, today)!;
    expect(sleep.pace).toBe('Behind by 30 min');
    const w = goalStatus('weight', m, s, today)!;
    expect(w.onTrack).toBe(true); // 0.7 kg a week
    expect(w.progress).toBeGreaterThan(0.3);
  });

  it('gives a week view and puts goals that are behind first in the focus list', () => {
    const wk = { from: addDays(today, -6), to: today };
    const g = (['weight', 'walking', 'sleep'] as const).map((k) => weekGoal(k, m, s, wk, today)!);
    expect(g[2].onTrack).toBe(false);
    expect(focusOptions(g, null)[0]).toBe('Walk after dinner on 4 days');
  });
});
