// Trend weight, real pace and energy use (the way MacroFactor and Happy Scale
// do it): a smooth line through noisy weigh-ins, the pace that line has
// actually kept over the last weeks, where that pace lands you (with a range
// that widens the further out it goes), and how much energy you use a day,
// worked out from calories logged and how fast the trend moved.

import { addDays, daysBetween, isoToSerial, type IsoDate } from '../data/dates';
import type { WeighIn } from './weight';

export interface TrendPoint { date: IsoDate; kg: number; trend: number }

/**
 * Smoothed trend: each weigh-in pulls the line part of the way toward it, and
 * the line also follows its own recent slope (double exponential smoothing),
 * so it doesn't lag behind during a steady loss.
 */
export function trendLine(w: WeighIn[], perDay = 0.15, slopePerDay = 0.03): TrendPoint[] {
  const out: TrendPoint[] = [];
  let level = 0, slope = 0;
  let prev: IsoDate | null = null;
  for (const x of w) {
    if (prev == null) {
      level = x.kg; slope = 0;
    } else {
      const gap = Math.max(1, daysBetween(prev, x.date));
      if (gap > 21) {
        // A long gap means the old line says little: restart at the new weigh-in.
        level = x.kg; slope = 0;
      } else {
        const a = 1 - (1 - perDay) ** gap;
        const bt = 1 - (1 - slopePerDay) ** gap;
        const guess = level + slope * gap;
        const next = guess + a * (x.kg - guess);
        slope = slope + bt * ((next - level) / gap - slope);
        level = next;
      }
    }
    out.push({ date: x.date, kg: x.kg, trend: level });
    prev = x.date;
  }
  return out;
}

export interface Pace {
  /** kg per week, negative = losing. */
  perWeek: number;
  /** Standard error of perWeek. */
  se: number;
  from: IsoDate;
  to: IsoDate;
  n: number;
}

/** The straight-line pace of the trend over the last `days` days (needs 10+ weigh-ins over 3+ weeks). */
export function realPace(t: TrendPoint[], days = 35): Pace | null {
  const last = t[t.length - 1];
  if (!last) return null;
  const from = addDays(last.date, -days);
  const pts = t.filter((p) => p.date > from);
  if (pts.length < 10 || daysBetween(pts[0].date, last.date) < 21) return null;
  // Fit the raw weigh-ins (not the trend, whose points aren't independent).
  const xs = pts.map((p) => isoToSerial(p.date));
  const ys = pts.map((p) => p.kg);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx === 0) return null;
  const b = sxy / sxx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i] - (my + b * (xs[i] - mx))) ** 2;
  const se = Math.sqrt(sse / Math.max(1, n - 2) / sxx);
  return { perWeek: b * 7, se: se * 7, from: pts[0].date, to: last.date, n };
}

export interface GoalCone {
  /** Most likely date, at the real pace. */
  mid: IsoDate | null;
  /** Earliest and latest plausible dates (pace ± 1.5 standard errors); null = not heading there at the slow end. */
  early: IsoDate | null;
  late: IsoDate | null;
  /** Projected line and range by week, from the latest trend. */
  path: { date: IsoDate; mid: number; lo: number; hi: number }[];
}

/** Where the real pace leads, toward `goalKg` if given, for up to `weeks` weeks. */
export function goalCone(t: TrendPoint[], pace: Pace, goalKg: number | undefined, weeks = 26): GoalCone {
  const last = t[t.length - 1];
  const start = last.trend;
  const fast = pace.perWeek - 1.5 * pace.se;
  const slow = pace.perWeek + 1.5 * pace.se;
  const when = (rate: number): IsoDate | null => {
    if (goalKg == null) return null;
    const toGo = goalKg - start;
    if (toGo >= 0) return last.date;
    if (rate >= -0.01) return null;
    const w = toGo / rate;
    return w > 520 ? null : addDays(last.date, Math.ceil(w * 7));
  };
  const path: GoalCone['path'] = [];
  for (let k = 0; k <= weeks; k++) {
    const mid = start + pace.perWeek * k;
    // The range widens with distance: uncertainty in pace times weeks out.
    const spread = 1.5 * pace.se * k;
    path.push({ date: addDays(last.date, k * 7), mid, lo: mid - spread, hi: mid + spread });
    if (goalKg != null && mid + spread <= goalKg) break;
  }
  return { mid: when(pace.perWeek), early: when(fast), late: when(slow), path };
}

export interface EnergyUse { kcal: number; intake: number; daysLogged: number; from: IsoDate; to: IsoDate }

/**
 * Energy used a day = calories eaten + energy from the trend's change
 * (about 7,700 kcal per kg). Needs 14+ days with calories in the last 28 and a
 * trend change over the same weeks.
 */
export function energyUse(t: TrendPoint[], kcalByDate: Map<IsoDate, number>, days = 28): EnergyUse | null {
  const last = t[t.length - 1];
  if (!last) return null;
  const from = addDays(last.date, -days);
  const start = [...t].reverse().find((p) => p.date <= from);
  if (!start || daysBetween(start.date, from) > 7) return null;
  const logged: number[] = [];
  for (let d = addDays(from, 1); d <= last.date; d = addDays(d, 1)) {
    const k = kcalByDate.get(d);
    if (k != null && k >= 500) logged.push(k);
  }
  if (logged.length < 14) return null;
  const intake = logged.reduce((a, b) => a + b, 0) / logged.length;
  const span = daysBetween(start.date, last.date);
  const kgPerDay = (last.trend - start.trend) / span;
  return { kcal: intake - kgPerDay * 7700, intake, daysLogged: logged.length, from, to: last.date };
}
