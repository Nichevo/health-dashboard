import { describe, expect, it } from 'vitest';
import { likelyNumbers } from '../src/calc/likely';
import type { DayNumbers } from '../src/calc/mixedUp';
import { SCALE } from '../src/data/dailyNumbers';
import { addDays } from '../src/data/dates';

// A made-up scale: it measures weight and muscle, and works out the rest.

const start = '2026-03-01';
const scale = (kg: number, muscle: number, shift = 0): DayNumbers['v'] => {
  const bone = Number((muscle * 0.053).toFixed(2));
  const fat = Number(((100 * (kg - muscle - bone)) / kg).toFixed(1));
  return { weight: kg, muscle, bone, bodyFat: fat, water: Number((72 - fat * 0.7).toFixed(1)), metabolism: Math.round(kg * 14 + 500 - shift), visceral: 9 };
};
const kgOn = (i: number) => Number((82 - i * 0.05 + Math.sin(i * 1.7) * 0.6).toFixed(1));
const muscleOn = (i: number) => Number((kgOn(i) * 0.4 + 26 + Math.sin(i * 2.9) * 0.1).toFixed(2));
const days = (n: number, shiftFrom = Infinity): DayNumbers[] => Array.from({ length: n }, (_, i) => ({ date: addDays(start, i), v: scale(kgOn(i), muscleOn(i), i >= shiftFrom ? 12 : 0) }));
const next = addDays(start, 50);
const want = scale(79.6, 57.93);
const guess = (known: DayNumbers['v'], before = days(50)) => likelyNumbers(next, before, known, SCALE);

describe('likely numbers', () => {
  it('are near with the weight alone, and right once muscle is there', () => {
    const near = guess({ weight: 79.6 });
    expect(Math.abs(near.get('bodyFat')! - want.bodyFat!)).toBeLessThanOrEqual(0.4);
    expect(near.get('visceral')).toBe(9);
    const now = guess({ weight: 79.6, muscle: 57.93 });
    expect(Math.abs(now.get('bodyFat')! - want.bodyFat!)).toBeLessThanOrEqual(0.1001);
    expect(Math.abs(now.get('bone')! - want.bone!)).toBeLessThanOrEqual(0.0101);
    expect(now.has('muscle')).toBe(false);
  });

  it('take a shift of the metabolism in their stride', () => {
    expect(Math.abs(guess({ weight: 79.6 }, days(50, 44)).get('metabolism')! - scale(79.6, 57.93, 12).metabolism!)).toBeLessThanOrEqual(1);
  });

  it("aren't thrown by a number that was typed wrong", () => {
    const before = days(50);
    before[46].v.bodyFat = 72.5;
    before[30].v.muscle = 5.7;
    const now = guess({ weight: 79.6, muscle: 57.93 }, before);
    expect(Math.abs(now.get('bodyFat')! - want.bodyFat!)).toBeLessThanOrEqual(0.2001);
  });

  it('stay away without a weight, with a weight that looks like a slip, and with too little to go by', () => {
    expect(guess({}).size).toBe(0);
    expect(guess({ weight: 97.6 }).size).toBe(0);
    expect(guess({ weight: 79.6 }, days(50).slice(-8)).size).toBe(0);
    expect(likelyNumbers(addDays(next, 200), days(50), { weight: 79.6 }, SCALE).size).toBe(0);
  });

  it('never look at the days after it', () => {
    expect(guess({ weight: 79.6 }, [...days(50), { date: addDays(next, 1), v: { ...want, bodyFat: 60 } }])).toEqual(guess({ weight: 79.6 }));
  });
});
