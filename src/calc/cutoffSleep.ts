import { isoToSerial, type IsoDate } from '../data/dates';
import type { Fast } from '../data/fasts';
import type { OuraDay } from '../data/oura';
import type { DayRow } from '../data/tracking';
import type { Night } from './day';
import { inflation, noticeFor, sizeOf, type Size } from './effect';
import { eveningMin } from './food';
import { mean, median, stdev } from './stats';

// Eating cut-off vs sleep: hours from the last bite to getting into bed, and
// how that night went. Last bite comes from the Fasts tab (a fast starting in
// the 12 hours before bed), else the Last meal time in Tracking.

export interface GapNight {
  wake: IsoDate;
  /** Hours from last bite to bed. */
  gap: number;
  bed: number;
  oura: OuraDay;
}

export interface CutoffOutcome {
  id: 'deep' | 'score' | 'lowestHr' | 'sleep';
  label: string;
  unit: string;
  /** Lower is better (heart rate). */
  lowerBetter: boolean;
  get: (o: OuraDay) => number | null;
  noticeKey: string;
}

export const CUTOFF_OUTCOMES: CutoffOutcome[] = [
  { id: 'deep', label: 'Deep sleep', unit: 'min', lowerBetter: false, get: (o) => o.deepMin, noticeKey: 'deep_night' },
  { id: 'score', label: 'Sleep score', unit: 'pts', lowerBetter: false, get: (o) => o.sleepScore, noticeKey: 'sleep_score_night' },
  { id: 'lowestHr', label: 'Lowest HR', unit: 'bpm', lowerBetter: true, get: (o) => o.lowestHr, noticeKey: 'lowest_hr_night' },
  { id: 'sleep', label: 'Asleep', unit: 'min', lowerBetter: false, get: (o) => o.sleepMin, noticeKey: 'sleep_min_night' },
];

export const GAP_BANDS = [
  { label: 'Under 2 h', lo: 0, hi: 2 },
  { label: '2 to 3 h', lo: 2, hi: 3 },
  { label: '3 to 4 h', lo: 3, hi: 4 },
  { label: '4 to 5 h', lo: 4, hi: 5 },
  { label: '5 h or more', lo: 5, hi: Infinity },
];

const MIN_EACH = 8;

/** Nights with a last-bite time and an Oura record, oldest first. `skip` leaves out sick or travel days. */
export function gapNights(nights: Night[], oura: Map<IsoDate, OuraDay>, fasts: Fast[], days: Map<IsoDate, DayRow>, from: IsoDate, skip?: Map<IsoDate, string>): GapNight[] {
  const starts = fasts.map((f) => f.start).sort((a, b) => a - b);
  const out: GapNight[] = [];
  for (const n of nights) {
    if (n.wake < from || n.from !== 'Oura' || n.bed == null || skip?.has(n.wake)) continue;
    const o = oura.get(n.wake);
    if (!o || !o.nightOk) continue;
    let meal: number | null = null;
    for (const s of starts) if (s <= n.bed && s > n.bed - 0.5) meal = s;
    if (meal == null) {
      const m = eveningMin(days.get(n.wake)?.f.fastStart);
      // Minutes after noon of the evening before the wake date.
      if (m != null) meal = isoToSerial(n.wake) - 1 + 0.5 + m / 1440;
    }
    if (meal == null) continue;
    const gap = (n.bed - meal) * 24;
    if (gap < 0 || gap > 12) continue;
    out.push({ wake: n.wake, gap, bed: n.bed, oura: o });
  }
  return out;
}

export interface Band { label: string; nights: number; value: number | null }

export function bandsFor(ns: GapNight[], oc: CutoffOutcome): Band[] {
  return GAP_BANDS.map((b) => {
    const xs = ns.filter((n) => n.gap >= b.lo && n.gap < b.hi).map((n) => oc.get(n.oura)).filter((v): v is number => v != null);
    return { label: b.label, nights: xs.length, value: mean(xs) };
  });
}

export interface CutoffRead {
  hours: number;
  /** Better-direction gap: (nights with gap ≥ hours) − (nights under), sign flipped for lower-is-better. */
  size: Size;
  /** Raw difference in the outcome's own units, ≥ hours minus under. */
  diff: number;
  on: number;
  off: number;
}

/** The same read at 2, 3 and 4 hours; nights are compared as "at least that long" against "less". */
export function cutoffReads(ns: GapNight[], oc: CutoffOutcome, raw?: Record<string, string>): CutoffRead[] {
  const vals = ns.map((n) => oc.get(n.oura));
  const sd = stdev(vals.filter((v): v is number => v != null));
  const notice = noticeFor(oc.noticeKey, raw, sd);
  const out: CutoffRead[] = [];
  for (const hours of [2, 2.5, 3, 3.5, 4]) {
    const on = ns.map((n) => n.gap >= hours);
    const a = vals.filter((v, i) => v != null && on[i]) as number[];
    const b = vals.filter((v, i) => v != null && !on[i]) as number[];
    if (a.length < MIN_EACH || b.length < MIN_EACH) continue;
    const va = stdev(a) ?? 0;
    const vb = stdev(b) ?? 0;
    const diff = mean(a)! - mean(b)!;
    const se = Math.sqrt((va * va) / a.length + (vb * vb) / b.length) * Math.sqrt(inflation(on, vals));
    out.push({ hours, diff, size: sizeOf(oc.lowerBetter ? -diff : diff, se, notice), on: a.length, off: b.length });
  }
  return out;
}

/** The cut-off most likely to give a change you'd notice in the better direction. */
export function bestCutoff(reads: CutoffRead[]): CutoffRead | null {
  const good = reads.filter((r) => r.size.gap > 0);
  if (!good.length) return null;
  return good.reduce((best, r) => (r.size.pNotice > best.size.pNotice + 0.02 || (Math.abs(r.size.pNotice - best.size.pNotice) <= 0.02 && r.size.gap > best.size.gap) ? r : best));
}

/** Usual bedtime over the last 30 nights, as minutes after noon. */
export function usualBed(ns: GapNight[]): number | null {
  const recent = ns.slice(-30).map((n) => (((n.bed % 1) * 1440 - 720 + 1440) % 1440));
  return median(recent);
}
