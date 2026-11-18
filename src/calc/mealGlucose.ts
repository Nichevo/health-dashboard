import type { IsoDate } from '../data/dates';
import type { FoodEntry } from '../data/food';
import { MEALS, type GlucoseDay, type Meal } from '../data/glucose';

// Meal glucose responses: each Ottai meal marker (pre-meal and peak) matched
// to what FatSecret says you ate in that meal on the same day.

export interface MealResponse {
  date: IsoDate;
  meal: Meal;
  pre: number | null;
  peak: number;
  /** Peak minus pre-meal, mmol/L; null when there's no pre-meal reading. */
  rise: number | null;
  foods: string[];
  carbs: number | null;
  kcal: number | null;
}

/** FatSecret's meal name → the Ottai meal slot. Anything that isn't breakfast, lunch or dinner is a snack. */
export function slotOf(fatsecretMeal: string): Meal {
  const m = fatsecretMeal.trim().toLowerCase();
  if (m.startsWith('breakfast')) return 'Breakfast';
  if (m.startsWith('lunch')) return 'Lunch';
  if (m.startsWith('dinner')) return 'Dinner';
  return 'Snack';
}

export function mealResponses(days: GlucoseDay[], entries: FoodEntry[] | null): MealResponse[] {
  const byKey = new Map<string, FoodEntry[]>();
  for (const e of entries ?? []) {
    if (!e.meal) continue;
    const k = `${e.date}|${slotOf(e.meal)}`;
    const list = byKey.get(k);
    if (list) list.push(e);
    else byKey.set(k, [e]);
  }
  const out: MealResponse[] = [];
  for (const d of days) {
    for (const meal of MEALS) {
      const g = d.meals[meal];
      if (!g || g.peak == null) continue;
      const eaten = byKey.get(`${d.date}|${meal}`) ?? [];
      out.push({
        date: d.date,
        meal,
        pre: g.pre,
        peak: g.peak,
        rise: g.rise,
        foods: eaten.map((e) => e.food),
        carbs: eaten.length ? eaten.reduce((s, e) => s + Math.max(0, e.carbs - e.fibre), 0) : null,
        kcal: eaten.length ? eaten.reduce((s, e) => s + e.kcal, 0) : null,
      });
    }
  }
  // Smallest rise first; meals with no pre-meal reading go last, by peak.
  return out.sort((a, b) => {
    if (a.rise != null && b.rise != null) return a.rise - b.rise;
    if (a.rise != null) return -1;
    if (b.rise != null) return 1;
    return a.peak - b.peak;
  });
}
