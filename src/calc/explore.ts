// Compare any two measures: pairs of days (the second measure optionally 1
// or 2 days later), how closely they move together, and a plain sentence.

import { addDays, type IsoDate } from '../data/dates';
import { MOOD_FIELD } from '../data/moods';
import type { DayRow } from '../data/tracking';

export interface Measure { key: string; label: string; unit: string; dp: number }

/** Daily numbers from the Tracking rows that are worth comparing. */
export const MEASURES: Measure[] = [
  { key: 'oura.sleepScore', label: 'Sleep score', unit: '', dp: 0 },
  { key: 'oura.sleepHours', label: 'Hours asleep', unit: 'h', dp: 1 },
  { key: 'oura.hrv', label: 'Overnight HRV', unit: 'ms', dp: 0 },
  { key: 'oura.lowestHr', label: 'Lowest heart rate', unit: 'bpm', dp: 0 },
  { key: 'oura.readiness', label: 'Readiness', unit: '', dp: 0 },
  { key: 'oura.daytimeHr', label: 'Daytime heart rate', unit: 'bpm', dp: 0 },
  { key: 'oura.stressMin', label: 'High-stress minutes', unit: 'min', dp: 0 },
  { key: 'oura.steps', label: 'Steps', unit: '', dp: 0 },
  { key: 'oura.walkMin', label: 'Walking minutes', unit: 'min', dp: 0 },
  { key: 'weight', label: 'Weight', unit: 'kg', dp: 1 },
  { key: 'food.netCarbs', label: 'Net carbs', unit: 'g', dp: 0 },
  { key: 'food.kcal', label: 'Calories', unit: 'kcal', dp: 0 },
  { key: 'fast.hours', label: 'Fast length', unit: 'h', dp: 1 },
  { key: 'drink.caffeineMg', label: 'Caffeine', unit: 'mg', dp: 0 },
  { key: 'drink.alcohol', label: 'Alcohol (standard drinks)', unit: '', dp: 1 },
  { key: 'glucose.avg', label: 'Average glucose', unit: 'mmol/L', dp: 1 },
  { key: 'ketosis', label: 'Ketosis', unit: '', dp: 1 },
  { key: MOOD_FIELD, label: 'Mood (LifeHelper)', unit: '', dp: 1 },
];

export interface Pair { date: IsoDate; a: number; b: number }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Days with A, and B `lag` days later, from `from` to `to`. */
export function pairs(byDate: Map<IsoDate, DayRow>, a: string, b: string, lag: number, from: IsoDate, to: IsoDate): Pair[] {
  const out: Pair[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const x = num(byDate.get(d)?.f[a]);
    const y = num(byDate.get(addDays(d, lag))?.f[b]);
    if (x != null && y != null) out.push({ date: d, a: x, b: y });
  }
  return out;
}

export interface Relation { n: number; r: number; slope: number; intercept: number; /** Rough chance a link this strong is luck, two-sided. */ p: number }

export function relation(ps: Pair[]): Relation | null {
  const n = ps.length;
  if (n < 10) return null;
  const mx = ps.reduce((s, p) => s + p.a, 0) / n;
  const my = ps.reduce((s, p) => s + p.b, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of ps) { sxx += (p.a - mx) ** 2; syy += (p.b - my) ** 2; sxy += (p.a - mx) * (p.b - my); }
  if (!sxx || !syy) return null;
  const r = sxy / Math.sqrt(sxx * syy);
  const slope = sxy / sxx;
  // Fisher z for the luck check (days next to each other aren't fully independent, so treat it as a rough guide).
  const z = Math.atanh(Math.max(-0.999, Math.min(0.999, r))) * Math.sqrt(Math.max(1, n - 3));
  const p = 2 * (1 - normCdf(Math.abs(z)));
  return { n, r, slope, intercept: my - slope * mx, p };
}

function normCdf(x: number) {
  // Abramowitz–Stegun approximation.
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - q : q;
}

export function strengthWord(r: number): string {
  const a = Math.abs(r);
  return a < 0.1 ? 'no real link' : a < 0.3 ? 'a weak link' : a < 0.5 ? 'a moderate link' : 'a strong link';
}
