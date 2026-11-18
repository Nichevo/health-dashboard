import { describe, expect, it } from 'vitest';
import { mealResponses, slotOf } from '../src/calc/mealGlucose';
import type { GlucoseDay } from '../src/data/glucose';
import type { FoodEntry } from '../src/data/food';

const day = (date: string, meals: GlucoseDay['meals']): GlucoseDay => ({
  date, sensor: '1', sensorDay: 1, dayType: 'Full', full: true, avg: 5, high: 7, low: 4,
  inRange: 100, above: 0, below: 0, meals, note: '', carbs: null,
});
const food = (date: string, meal: string, name: string, carbs: number, fibre = 0): FoodEntry => ({ date, meal, food: name, kcal: 100, carbs, fibre });

describe('meal glucose responses', () => {
  it('maps FatSecret meals to Ottai slots', () => {
    expect(slotOf('Breakfast')).toBe('Breakfast');
    expect(slotOf('Snacks/Other')).toBe('Snack');
    expect(slotOf('dinner')).toBe('Dinner');
  });

  it('matches food to the same day and meal, smallest rise first', () => {
    const days = [day('2026-01-02', { Lunch: { pre: 5, peak: 8, rise: 3 }, Breakfast: { pre: 5, peak: 5.4, rise: 0.4 } }), day('2026-01-03', { Dinner: { pre: null, peak: 6, rise: null } })];
    const entries = [food('2026-01-02', 'Lunch', 'Rice', 40, 2), food('2026-01-02', 'Lunch', 'Chicken', 0), food('2026-01-02', 'Dinner', 'Steak', 0), food('2026-01-02', 'Breakfast', 'Eggs', 1)];
    const r = mealResponses(days, entries);
    expect(r.map((x) => `${x.date} ${x.meal}`)).toEqual(['2026-01-02 Breakfast', '2026-01-02 Lunch', '2026-01-03 Dinner']);
    expect(r[1].foods).toEqual(['Rice', 'Chicken']);
    expect(r[1].carbs).toBe(38);
    expect(r[2].foods).toEqual([]);
    expect(r[2].carbs).toBeNull();
  });
});
