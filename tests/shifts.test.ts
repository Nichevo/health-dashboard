// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { slowShifts } from '../src/calc/shifts';
import type { OuraDay } from '../src/data/oura';

const today = '2030-06-30';
const days = (f: (i: number) => number) =>
  Array.from({ length: 280 }, (_, i) => ({ date: addDays(today, -279 + i), lowestHr: f(i), hrv: 40 + (i % 5), sleepScore: null, sleepMin: null, readiness: null, daytimeHr: null, steps: null } as unknown as OuraDay));

describe('slow changes', () => {
  it('finds a lasting step down in lowest heart rate, dated', () => {
    // 58 bpm, then from day 210 (about 10 weeks ago) 54 bpm, with a little wobble.
    const s = slowShifts(days((i) => (i < 210 ? 58 : 54) + ((i * 7) % 3) - 1), today);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: 'lowestHr', up: false, good: true });
    expect(Math.abs(s[0].after - 54)).toBeLessThan(0.6);
    const from = addDays(today, -279 + 210);
    expect(Math.abs((Date.parse(s[0].from) - Date.parse(from)) / 86400000)).toBeLessThan(8);
  });
  it('ignores a short blip', () => {
    expect(slowShifts(days((i) => (i > 255 && i < 266 ? 52 : 58) + ((i * 7) % 3) - 1), today)).toHaveLength(0);
  });
});
