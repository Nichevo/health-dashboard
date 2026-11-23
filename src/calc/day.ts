import { addDays, type IsoDate } from '../data/dates';
import { dateOf, serialFrom, timeOf, type Fast } from '../data/fasts';
import type { OuraDay } from '../data/oura';
import { tapWakeDate, type SleepTap } from '../data/sleepTimes';
import { median, mean } from './stats';

// The day clock: eating, fasting and sleep as stretches of time, so the Fast
// tab can draw them on one 24-hour circle and the week view as strips.

export interface Night {
  /** The morning this night ends on (Oura's date for it). */
  wake: IsoDate;
  bed: number | null;
  up: number | null;
  /** Where bed and up come from: Oura once it has synced, otherwise your taps. */
  from: 'Oura' | 'You';
  /** Your own taps for this night, kept beside Oura's as a second source. */
  tap?: SleepTap;
  /** Oura's sleep minutes, when it has them. */
  sleepMin: number | null;
  /** Minutes from getting into bed to falling asleep (Oura). */
  latencyMin: number | null;
}

/** One night per morning. Oura's bed and wake times win; your taps stay attached. */
export function buildNights(oura: OuraDay[], taps: SleepTap[]): Night[] {
  const by = new Map<IsoDate, Night>();
  for (const o of oura) {
    if (o.bedStart == null || o.bedEnd == null || o.bedEnd <= o.bedStart) continue;
    by.set(o.date, { wake: o.date, bed: o.bedStart, up: o.bedEnd, from: 'Oura', sleepMin: o.sleepMin, latencyMin: o.latencyMin });
  }
  for (const t of taps) {
    const wake = tapWakeDate(t);
    const n = by.get(wake);
    if (n) n.tap = t;
    else by.set(wake, { wake, bed: t.bed, up: t.up, from: 'You', tap: t, sleepMin: null, latencyMin: null });
  }
  return [...by.values()].sort((a, b) => (a.wake < b.wake ? -1 : 1));
}

/** eat and fast are food; bed is time in bed, sleep is asleep (bed plus Oura's latency). */
export type SpanKind = 'eat' | 'fast' | 'target' | 'bed' | 'sleep';
export interface Span { kind: SpanKind; a: number; b: number }

/** Gaps between fasts longer than this are missing data, not an eating window. */
export const MAX_EATING_H = 16;

/**
 * Eating, fasting, time still to target, time in bed and time asleep, clipped
 * to [from, to]. A running fast runs to `now`; an open bed tap too. Asleep is
 * bed plus Oura's latency; a tapped night counts as asleep from bed to up.
 */
export function spans(fasts: Fast[], nights: Night[], from: number, to: number, now: number, goal: number): Span[] {
  const out: Span[] = [];
  const add = (kind: SpanKind, a: number, b: number) => {
    const x = Math.max(a, from);
    const y = Math.min(b, to);
    if (y > x) out.push({ kind, a: x, b: y });
  };
  const fs = fasts.filter((f) => !f.leaveOut).sort((a, b) => a.start - b.start);
  fs.forEach((f, i) => {
    const end = f.end ?? now;
    add('fast', f.start, end);
    if (f.end == null) add('target', now, f.start + (f.target ?? goal) / 24);
    const next = fs[i + 1];
    const eatTo = next ? next.start : f.end != null ? now : null;
    if (f.end != null && eatTo != null && eatTo > f.end && (eatTo - f.end) * 24 <= MAX_EATING_H) add('eat', f.end, eatTo);
  });
  for (const n of nights) {
    if (n.bed == null) continue;
    // A bed tap with no wake-up runs to now, but never more than 16 h.
    const up = n.up ?? Math.min(now, n.bed + 16 / 24);
    add('bed', n.bed, up);
    // Oura knows when you fell asleep; for a tapped night, lights out (else bed) to up counts as asleep.
    const lights = n.from === 'You' && n.tap?.lights != null && n.tap.lights >= n.bed ? n.tap.lights : null;
    add('sleep', n.from === 'Oura' ? n.bed + (n.latencyMin ?? 0) / 1440 : lights ?? n.bed, up);
  }
  return out;
}

/** The window the clock shows: the last 24 hours up to now (less a small gap, so start and end don't touch). */
export function clockWindow(now: number): { from: number; to: number } {
  return { from: now - 1 + 0.5 / 24, to: now };
}

/** The fast running at a moment (the last bite before it), or null if you were eating. */
export function fastAt(fasts: Fast[], s: number, now: number): Fast | null {
  for (let i = fasts.length - 1; i >= 0; i--) {
    const f = fasts[i];
    if (f.leaveOut || f.start > s) continue;
    return (f.end ?? now) > s ? f : null;
  }
  return null;
}

/** Hours from the last bite to bed, by the evening's date (the day before the wake-up). */
export function biteToBed(fasts: Fast[], nights: Night[], now: number): Map<IsoDate, number> {
  const out = new Map<IsoDate, number>();
  for (const n of nights) {
    if (n.bed == null) continue;
    const f = fastAt(fasts, n.bed, now);
    if (!f) continue;
    const h = (n.bed - f.start) * 24;
    if (h >= 0 && h <= 12) out.set(addDays(n.wake, -1), Math.round(h * 100) / 100);
  }
  return out;
}

/** Minutes in bed before lights out, by the evening's date, from your taps. */
export function bedToLightsByEvening(nights: Night[]): Map<IsoDate, number> {
  const out = new Map<IsoDate, number>();
  for (const n of nights) {
    const t = n.tap;
    if (!t || t.bed == null || t.lights == null || t.lights < t.bed) continue;
    const m = Math.round((t.lights - t.bed) * 1440);
    if (m <= 6 * 60) out.set(addDays(n.wake, -1), m);
  }
  return out;
}

/** Hours from getting up to the first food, by the morning's date. */
export function upToFood(fasts: Fast[], nights: Night[]): Map<IsoDate, number> {
  const out = new Map<IsoDate, number>();
  for (const n of nights) {
    if (n.up == null) continue;
    const f = fasts.find((x) => !x.leaveOut && x.start < n.up! && x.end != null && x.end > n.up!);
    if (!f) continue;
    const h = (f.end! - n.up) * 24;
    if (h <= MAX_EATING_H) out.set(n.wake, Math.round(h * 100) / 100);
  }
  return out;
}

/** Minutes after noon for an evening clock time, so 23:00 and 01:00 sit next to each other. */
const fromNoon = (s: number) => {
  const [h, m] = timeOf(s).split(':').map(Number);
  return ((h * 60 + m - 720) % 1440 + 1440) % 1440;
};
const noonClock = (min: number | null) => {
  if (min == null) return null;
  const t = Math.round(min + 720) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export interface DayHabits {
  lastBite: string | null;
  lastBitePrev: string | null;
  /** Minutes earlier (negative) or later than the 30 days before. */
  lastBiteShift: number | null;
  bed: string | null;
  bedNights: number;
  biteToBed: number | null;
  upToFood: number | null;
}

/** Typical times over the 30 days to `today`, against the 30 before for the last bite. */
export function dayHabits(fasts: Fast[], nights: Night[], today: IsoDate, now: number): DayHabits {
  const from = addDays(today, -29);
  const prevFrom = addDays(today, -59);
  const starts = (a: IsoDate, b: IsoDate) => fasts.filter((f) => !f.leaveOut && !f.short && dateOf(f.start) >= a && dateOf(f.start) <= b).map((f) => fromNoon(f.start));
  const lb = median(starts(from, today));
  const lbPrev = median(starts(prevFrom, addDays(from, -1)));
  const beds = nights.filter((n) => n.bed != null && n.wake > from && n.wake <= addDays(today, 1)).map((n) => fromNoon(n.bed!));
  const b2b = [...biteToBed(fasts, nights, now)].filter(([d]) => d >= from).map(([, h]) => h);
  const u2f = [...upToFood(fasts, nights)].filter(([d]) => d >= from).map(([, h]) => h);
  return {
    lastBite: noonClock(lb),
    lastBitePrev: noonClock(lbPrev),
    lastBiteShift: lb != null && lbPrev != null ? Math.round(lb - lbPrev) : null,
    bed: noonClock(median(beds)),
    bedNights: beds.length,
    biteToBed: median(b2b),
    upToFood: median(u2f),
  };
}

export interface BiteBucket { label: string; nights: number; sleep: number | null; lowestHr: number | null }

/** Last bite to bed in three bands against that night's sleep score and lowest heart rate. */
export function biteBuckets(gaps: Map<IsoDate, number>, oura: Map<IsoDate, OuraDay>, from: IsoDate): BiteBucket[] {
  const bands = [
    { label: 'Under 2 h', lo: -1, hi: 2 },
    { label: '2 to 4 h', lo: 2, hi: 4 },
    { label: 'Over 4 h', lo: 4, hi: 99 },
  ];
  return bands.map((b) => {
    const o = [...gaps].filter(([d, h]) => d >= from && h >= b.lo && h < b.hi).map(([d]) => oura.get(addDays(d, 1))).filter((x): x is OuraDay => !!x);
    const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x != null);
    return { label: b.label, nights: o.length, sleep: mean(nums(o.map((x) => x.sleepScore))), lowestHr: mean(nums(o.map((x) => x.lowestHr))) };
  });
}

/** Noon on a date to noon the next day, for the week strips. */
export const noonWindow = (d: IsoDate) => {
  const from = serialFrom(d, '12:00')!;
  return { from, to: from + 1 };
};
