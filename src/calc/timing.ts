// Sleep and eating timing over many days: one row per day from noon to noon,
// so each night sits whole in the middle of its row. Plus how regular your
// sleep is: how much the middle of the night moves from night to night, and
// how much later it sits on weekend nights (social jet lag).

import { addDays, isoToSerial, type IsoDate } from '../data/dates';
import type { Fast } from '../data/fasts';
import type { Workout } from '../data/oura';
import { toMinutes } from '../data/drinks';
import { spans, type Night } from './day';

export interface TimingBar { kind: 'sleep' | 'bed' | 'eat'; a: number; b: number }
/** Hours from noon of `date` (0 = noon, 12 = midnight, 24 = next noon). */
export interface TimingRow { date: IsoDate; bars: TimingBar[]; walks: { a: number; b: number }[] }

export function timingRows(fasts: Fast[], nights: Night[], workouts: Workout[], today: IsoDate, days: number, now: number, goal: number): TimingRow[] {
  const walksBy = new Map<IsoDate, Workout[]>();
  for (const w of workouts) if (w.activity.includes('walk') && w.start) walksBy.set(w.date, [...(walksBy.get(w.date) ?? []), w]);
  const rows: TimingRow[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, -i);
    const from = isoToSerial(date) + 0.5;
    if (from > now) continue;
    const to = from + 1;
    const h = (s: number) => (s - from) * 24;
    const bars: TimingBar[] = spans(fasts, nights, from, Math.min(to, now), now, goal)
      .filter((s) => s.kind === 'sleep' || s.kind === 'bed' || s.kind === 'eat')
      .map((s) => ({ kind: s.kind as TimingBar['kind'], a: h(s.a), b: h(s.b) }));
    const walks: { a: number; b: number }[] = [];
    // Afternoon walks belong to this row; morning walks to the next morning's part of it.
    for (const [d, off] of [[date, -12], [addDays(date, 1), 12]] as const) {
      for (const w of walksBy.get(d) ?? []) {
        const m = toMinutes(w.start);
        if (m == null) continue;
        const a = m / 60 + off;
        if (a >= 0 && a < 24) walks.push({ a, b: Math.min(24, a + w.minutes / 60) });
      }
    }
    rows.push({ date, bars, walks });
  }
  return rows;
}

/** Minutes after noon for the middle of a night (so midnight = 720). */
export function midpointMin(n: Night): number | null {
  if (n.bed == null || n.up == null || n.up <= n.bed) return null;
  const mid = (n.bed + n.up) / 2;
  const frac = mid - Math.floor(mid);
  return ((frac - 0.5 + 1) % 1) * 1440;
}

export interface Regularity {
  nights: number;
  /** Typical night-to-night change in the middle of the night, minutes. */
  shiftMin: number | null;
  /** Weekend nights (Fri, Sat) minus the rest, minutes; positive = later at weekends. */
  jetLagMin: number | null;
  /** Usual middle of the night, minutes after noon. */
  midMin: number | null;
}

export function regularity(nights: Night[], today: IsoDate, days = 28, minNights = 7): Regularity {
  const from = addDays(today, -days);
  const rows = nights
    .filter((n) => n.wake > from && n.wake <= today)
    .map((n) => ({ wake: n.wake, mid: midpointMin(n) }))
    .filter((r): r is { wake: IsoDate; mid: number } => r.mid != null)
    .sort((a, b) => (a.wake < b.wake ? -1 : 1));
  if (rows.length < minNights) return { nights: rows.length, shiftMin: null, jetLagMin: null, midMin: null };
  const diffs: number[] = [];
  for (let i = 1; i < rows.length; i++) if (isoToSerial(rows[i].wake) - isoToSerial(rows[i - 1].wake) === 1) diffs.push(Math.abs(rows[i].mid - rows[i - 1].mid));
  const med = (xs: number[]) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };
  // Wake-up day: Saturday and Sunday mornings end the Friday and Saturday nights.
  const dow = (d: IsoDate) => ((((isoToSerial(d) - 2) % 7) + 7) % 7); // 0 = Monday
  const weekend = rows.filter((r) => dow(r.wake) >= 5).map((r) => r.mid);
  const weekday = rows.filter((r) => dow(r.wake) < 5).map((r) => r.mid);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    nights: rows.length,
    shiftMin: med(diffs),
    jetLagMin: weekend.length >= 2 && weekday.length >= 4 ? mean(weekend) - mean(weekday) : null,
    midMin: med(rows.map((r) => r.mid)),
  };
}

/** Clock time for minutes after noon, e.g. 840 -> "02:00". */
export function clockAfterNoon(minAfterNoon: number): string {
  const m = Math.round((minAfterNoon + 720) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Night-to-night shift for one week against the week before, for the weekly summary. */
export function weekRegularity(nights: Night[], weekTo: IsoDate, today: IsoDate): { value: number | null; prev: number | null; mid: number | null } {
  const end = weekTo < today ? weekTo : today;
  const cur = regularity(nights, end, 7, 5);
  const before = regularity(nights, addDays(end, -7), 7, 5);
  return { value: cur.shiftMin, prev: before.shiftMin, mid: cur.midMin };
}
