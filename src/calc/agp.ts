// The standard CGM picture (ambulatory glucose profile): every day folded
// onto one 24-hour axis, with the middle line and the bands most days fall
// in, plus time in range, variability (CV) and estimated HbA1c (GMI). And
// the hours after each time you broke a fast, overlaid.

import { SLOTS, type ReadingDay } from '../data/glucoseReadings';
import type { Fast } from '../data/fasts';
import { isoToSerial } from '../data/dates';
import { quantile } from './normal';

export interface AgpPoint { h: number; p5: number; p25: number; p50: number; p75: number; p95: number }
export interface Tir { veryLow: number; low: number; inRange: number; high: number; veryHigh: number; n: number }

/** Percentiles in 15-minute bins (3 readings per day per bin), smoothed over the bins either side. */
export function agp(days: ReadingDay[], binSlots = 3): AgpPoint[] {
  const bins = SLOTS / binSlots;
  const pts: AgpPoint[] = [];
  for (let b = 0; b < bins; b++) {
    const vals: number[] = [];
    for (const off of [-1, 0, 1]) {
      const bb = (b + off + bins) % bins;
      for (const d of days) for (let k = 0; k < binSlots; k++) { const v = d.values[bb * binSlots + k]; if (v != null) vals.push(v); }
    }
    if (vals.length < 6) continue;
    vals.sort((a, c) => a - c);
    pts.push({ h: ((b + 0.5) * binSlots * 5) / 60, p5: quantile(vals, 0.05), p25: quantile(vals, 0.25), p50: quantile(vals, 0.5), p75: quantile(vals, 0.75), p95: quantile(vals, 0.95) });
  }
  return pts;
}

/** Share of readings in each standard range (mmol/L), as percentages. */
export function timeInRange(days: ReadingDay[]): Tir {
  let vl = 0, l = 0, r = 0, h = 0, vh = 0;
  for (const d of days) for (const v of d.values) {
    if (v == null) continue;
    if (v < 3.0) vl++; else if (v < 3.9) l++; else if (v <= 7.8) r++; else if (v <= 10) h++; else vh++;
  }
  const n = vl + l + r + h + vh;
  const p = (x: number) => (n ? (x / n) * 100 : 0);
  return { veryLow: p(vl), low: p(l), inRange: p(r), high: p(h), veryHigh: p(vh), n };
}

export function variability(days: ReadingDay[]): { mean: number | null; cv: number | null; gmi: number | null } {
  const vs = days.flatMap((d) => d.values.filter((v): v is number => v != null));
  if (vs.length < 12) return { mean: null, cv: null, gmi: null };
  const mean = vs.reduce((a, b) => a + b, 0) / vs.length;
  const sd = Math.sqrt(vs.reduce((a, b) => a + (b - mean) ** 2, 0) / (vs.length - 1));
  // GMI (%) = 3.31 + 0.02392 × mean glucose in mg/dL.
  return { mean, cv: (sd / mean) * 100, gmi: 3.31 + 0.02392 * mean * 18.016 };
}

export interface FastBreak { date: string; at: string; points: { min: number; v: number }[]; start: number; peak: number; rise: number }

/** The 3 hours after each fast you broke on a CGM day, every 5 minutes from the first bite. */
export function afterFastBreaks(days: ReadingDay[], fasts: Fast[], hours = 3): FastBreak[] {
  const by = new Map(days.map((d) => [d.date, d]));
  const out: FastBreak[] = [];
  for (const f of fasts) {
    if (f.end == null || f.leaveOut) continue;
    const base = Math.floor(f.end);
    const slot0 = Math.round(((f.end - base) * 1440) / 5);
    const date = days.find((d) => isoToSerial(d.date) === base)?.date;
    if (!date) continue;
    const points: { min: number; v: number }[] = [];
    for (let k = 0; k <= (hours * 60) / 5; k++) {
      const s = slot0 + k;
      const day = by.get(date);
      const next = days.find((d) => isoToSerial(d.date) === base + 1);
      const v = s < SLOTS ? day?.values[s] : next?.values[s - SLOTS];
      if (v != null) points.push({ min: k * 5, v });
    }
    if (points.length < 12) continue;
    const start = points[0].min <= 10 ? points[0].v : NaN;
    if (!Number.isFinite(start)) continue;
    const peak = Math.max(...points.map((p) => p.v));
    const mins = slot0 * 5;
    out.push({ date, at: `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`, points, start, peak, rise: peak - start });
  }
  return out;
}
