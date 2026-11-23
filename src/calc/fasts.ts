import { addDays, weekStart, type IsoDate } from '../data/dates';
import { dateOf, fastLength, timeOf, type Fast } from '../data/fasts';

/**
 * Fast hours per day. A fast counts on the day it ended; one over 24 h is split
 * counting back from its end, so each day gets up to 24 h (a 41 h fast ending
 * Friday noon gives Friday 24 h and Thursday 17 h). When two fasts end on the
 * same day the longer one counts. Fasts marked Leave out and short fasts are skipped.
 */
export function dailyFastHours(fasts: Fast[]): Map<IsoDate, number> {
  const out = new Map<IsoDate, number>();
  for (const f of fasts) {
    if (f.end == null || f.leaveOut || f.short) continue;
    let rest = fastLength(f);
    let day = dateOf(f.end);
    while (rest > 0.01) {
      const take = Math.min(24, rest);
      out.set(day, Math.max(out.get(day) ?? 0, Math.round(take * 100) / 100));
      rest -= take;
      day = addDays(day, -1);
    }
  }
  return out;
}

export interface Streak {
  /** Days in the current run, counting excused misses. */
  current: number;
  best: number;
  /** Misses used this week (Monday to Sunday). */
  missesThisWeek: number;
}

/**
 * Days in a row at or over the target. Up to `missesPerWeek` misses a week
 * (Monday to Sunday) are excused and keep the run going. Today only counts
 * once it has a finished fast, so a fast still under way doesn't break it.
 */
export function fastStreak(daily: Map<IsoDate, number>, target: number, today: IsoDate, missesPerWeek: number): Streak {
  const days = [...daily.keys()].sort();
  if (!days.length) return { current: 0, best: 0, missesThisWeek: 0 };
  let run = 0;
  let best = 0;
  let week = '';
  let misses = 0;
  const last = (daily.get(today) ?? 0) >= target ? today : addDays(today, -1);
  for (let d = days[0]; d <= last; d = addDays(d, 1)) {
    const w = weekStart(d);
    if (w !== week) { week = w; misses = 0; }
    if ((daily.get(d) ?? 0) >= target) run++;
    else if (run > 0 && misses < missesPerWeek) { misses++; run++; }
    else run = 0;
    best = Math.max(best, run);
  }
  return { current: run, best, missesThisWeek: week === weekStart(today) ? Math.min(misses, missesPerWeek) : 0 };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Typical length and break-fast clock time over the last 30 finished fasts. */
export function usualFast(fasts: Fast[]): { hours: number | null; endMin: number | null } {
  const done = fasts.filter((f) => f.end != null && !f.leaveOut && !f.short).slice(-30);
  return {
    hours: median(done.map((f) => fastLength(f))),
    endMin: median(done.map((f) => {
      const [h, m] = timeOf(f.end!).split(':').map(Number);
      return h * 60 + m;
    })),
  };
}

/** A running fast this far past the usual length probably wasn't ended. */
export const FORGOT_AFTER_H = 8;

/** The usual break-fast time after a fast's start, as a serial; null if unknown. */
export function usualEndAfter(start: number, endMin: number | null): number | null {
  if (endMin == null) return null;
  const day = Math.floor(start);
  let t = day + endMin / 1440;
  while (t <= start + 4 / 24) t += 1;
  return t;
}

export interface Marker { h: number; text: string }

/** Markers along a fast. General markers, not medical advice. */
export function fastMarkers(target: number): Marker[] {
  const list: Marker[] = [
    { h: 12, text: 'Stored sugar running low, fat use rising' },
    { h: 16, text: 'A good time for a ketone reading' },
    { h: target, text: 'Your target' },
    { h: 24, text: 'A full day' },
  ];
  if (target >= 24) list.push({ h: 36, text: 'Long fast: electrolytes matter' });
  if (target >= 36) list.push({ h: 48, text: 'Two full days' });
  const seen = new Set<number>();
  return list.filter((m) => (seen.has(m.h) ? false : (seen.add(m.h), true))).sort((a, b) => a.h - b.h);
}

export const TARGET_PRESETS = [16, 18, 20, 24, 36];

/** "18 h 25 m". */
export function hm(hours: number): string {
  const mins = Math.max(0, Math.round(hours * 60));
  return `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} m`;
}

/** "18:25:07" for the running timer. */
export function clockHms(hours: number): string {
  const s = Math.max(0, Math.floor(hours * 3600));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
