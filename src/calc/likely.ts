import { isoToSerial, type IsoDate } from '../data/dates';
import type { DayNumbers } from './mixedUp';

// The numbers a scale shows beside your weight barely have a life of their own:
// it measures weight and resistance, and works out the rest. So once the weight
// is there the others can be guessed from your own recent weigh-ins, and once
// muscle or body fat is there too, most are exactly what the scale shows. A
// guess is only ever shown; it counts as a number when you save it.

/** A column as far as this needs it (see SCALE in data/dailyNumbers). */
export interface GuessDef { key: string; places: number; min: number; max: number; far: number }

/** Weigh-ins looked at, the fewest it takes, and how long ago they may be. */
const LAST = 45;
const ENOUGH = 10;
const DAYS = 150;
/** The scale works these out from the weight alone, and shifts them all at once (when your age in it goes up, say). */
const FROM_WEIGHT = ['metabolism'];
/** With the weight, these say what the scale measured: once typed, the others follow from them. */
export const TELLING = ['muscle', 'bodyFat'];

const isNumber = (n: number | null | undefined): n is number => n != null && !Number.isNaN(n);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);

/** Decimals a column is written with: the fewest that nearly all of its recent numbers fit in. */
function decimals(values: number[], places: number): number {
  const recent = values.slice(-20);
  for (let d = places; d < 2; d++) if (recent.filter((n) => Math.abs(n - Number(n.toFixed(d))) < 1e-6).length >= recent.length * 0.8) return d;
  return Math.max(2, places);
}

/** How much y goes up with each x (least squares, held back a touch so that columns that nearly say the same don't fight). `X` and `y` are around zero. */
function slopes(X: number[][], y: number[]): number[] {
  const k = X[0].length;
  const size = Array.from({ length: k }, (_, j) => Math.sqrt(mean(X.map((r) => r[j] * r[j]))) || 1);
  const Z = X.map((r) => r.map((v, j) => v / size[j]));
  const A = Array.from({ length: k }, (_, i) => [...Array.from({ length: k }, (_, j) => mean(Z.map((r) => r[i] * r[j])) + (i === j ? 0.0002 : 0)), mean(Z.map((r, n) => r[i] * y[n]))]);
  for (let i = 0; i < k; i++) {
    for (let r = 0; r < k; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let c = i; c <= k; c++) A[r][c] -= f * A[i][c];
    }
  }
  return A.map((row, i) => row[k] / row[i] / size[i]);
}

/** The slopes without the odd ones out (a number typed wrong). */
function steady(X: number[][], y: number[], unit: number, centre: boolean): number[] {
  const fit = (keep: number[]) => {
    const mx = X[0].map((_, j) => (centre ? mean(keep.map((i) => X[i][j])) : 0));
    const my = centre ? mean(keep.map((i) => y[i])) : 0;
    const b = slopes(keep.map((i) => X[i].map((v, j) => v - mx[j])), keep.map((i) => y[i] - my));
    return { b, off: X.map((r, i) => Math.abs(y[i] - my - dot(b, r.map((v, j) => v - mx[j])))) };
  };
  let now = fit(X.map((_, i) => i));
  for (let n = 0; n < 3; n++) {
    const most = Math.max(5 * median(now.off), 1.01 * unit);
    now = fit(X.flatMap((_, i) => (now.off[i] <= most ? [i] : [])));
  }
  return now.b;
}

/**
 * What the scale most likely shows for the numbers of a day that aren't there
 * yet. `before` are the days before it, oldest first; `known` is what the day
 * has. Empty without a weight, with too few weigh-ins to go by, or when the
 * weight is so far from the last ones that it's more likely a slip.
 */
export function likelyNumbers(date: IsoDate, before: DayNumbers[], known: DayNumbers['v'], defs: GuessDef[]): Map<string, number> {
  const out = new Map<string, number>();
  const kg = known.weight;
  const from = isoToSerial(date) - DAYS;
  const past = before.filter((d) => d.date < date && isoToSerial(d.date) >= from && isNumber(d.v.weight));
  const far = defs.find((d) => d.key === 'weight')?.far ?? 0;
  if (!isNumber(kg) || past.length < ENOUGH || Math.abs(kg - median(past.slice(-14).map((d) => d.v.weight!))) > far * 2) return out;
  for (const { key, places, min, max } of defs) {
    if (key === 'weight' || known[key] != null) continue;
    const alone = FROM_WEIGHT.includes(key);
    const use = ['weight', ...(alone ? [] : TELLING.filter((k) => k !== key && isNumber(known[k])))];
    const rows = past.filter((d) => isNumber(d.v[key]) && use.every((k) => isNumber(d.v[k]))).slice(-LAST);
    if (rows.length < ENOUGH) continue;
    const X = rows.map((d) => use.map((k) => d.v[k]!));
    const y = rows.map((d) => d.v[key]!);
    const dp = decimals(y, places);
    const unit = 10 ** -dp;
    // Going by the change from one weigh-in to the next, a shift of the whole column counts once instead of bending the line.
    const b = alone
      ? steady(X.slice(1).map((r, i) => r.map((v, j) => v - X[i][j])), y.slice(1).map((v, i) => v - y[i]), unit, false)
      : steady(X, y, unit, true);
    const rest = y.map((v, i) => v - dot(b, X[i]));
    const mid = median(rest.slice(-14));
    const spread = Math.max(5 * median(rest.slice(-14).map((v) => Math.abs(v - mid))), unit);
    const level = alone ? median(rest.slice(-5)) : mean(rest.slice(-14).filter((v) => Math.abs(v - mid) <= spread));
    const n = Number((level + dot(b, use.map((k) => known[k]!))).toFixed(dp));
    if (n >= min && n <= max) out.set(key, n);
  }
  return out;
}
