import { describe, expect, it } from 'vitest';
import { buildPlan, type PlanInput } from '../src/calc/plan';
import { addDays } from '../src/data/dates';
import type { OuraDay } from '../src/data/oura';

const today = '2026-03-01';
function input(todayReady: number, todaySleep: number, ySteps: number): PlanInput {
  const oura: OuraDay[] = [];
  for (let i = 90; i >= 0; i--) {
    const date = addDays(today, -i);
    const o = { date, readiness: 60 + (i % 21), sleepMin: 420, steps: 8000, activityScore: 80 } as unknown as OuraDay;
    if (i === 0) Object.assign(o, { readiness: todayReady, sleepMin: todaySleep });
    if (i === 1) Object.assign(o, { steps: ySteps });
    oura.push(o);
  }
  return {
    today, oura, byOura: new Map(oura.map((o) => [o.date, o])), workouts: [{ date: addDays(today, -1), activity: 'walking', start: '18:00', minutes: 50 }],
    walkByDay: new Map([[addDays(today, -1), 50]]), byDate: new Map(), strength: [{ label: 'Pushups', target: 40, unit: 'reps' }],
    walkTargetMin: 45, stepsTarget: 8000, fastGoalHours: 18, fastStart: null, fastHours: null, usualBed: 630,
  };
}

describe('plan for today', () => {
  it('is a push day with high readiness, good sleep and a normal yesterday', () => {
    const p = buildPlan(input(80, 430, 8000))!;
    expect(p.type).toBe('push');
    expect(p.lines.map((l) => l.tag)).toEqual(['Mv', 'Wk', 'Bd']);
    expect(p.lines[2].what).toBe('Bed by 22:30');
  });
  it('is an easy day after a big day or a short night, and says why', () => {
    const big = buildPlan(input(70, 430, 16000))!;
    expect(big.type).toBe('easy');
    expect(big.why).toMatch(/yesterday was a big day/);
    const short = buildPlan(input(75, 330, 8000))!;
    expect(short.type).toBe('easy');
    expect(short.lines.find((l) => l.tag === 'Bd')!.what).toBe('Bed by 22:00');
  });
  it('shows yesterday and the week of activity', () => {
    const p = buildPlan(input(70, 420, 12000))!;
    expect(p.activity[0]).toMatchObject({ what: 'Steps', yesterday: '12,000', dir: 'up' });
    expect(p.activity[1].yesterday).toBe('50 min');
    expect(p.activity[4].yesterday).toBe('1 walking');
  });
});
