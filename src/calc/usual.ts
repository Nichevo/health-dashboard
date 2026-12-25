import { addDays, type IsoDate } from '../data/dates';

// Learns when you usually enter something, from the last four weeks: the time
// it's first entered on each day, and on how many days it's entered at all.
// Pure, so the To do list can be tested without a clock.

export const LEARN_DAYS = 28;
/** Fewer days with a time than this says nothing yet: the fixed time of day is used. */
export const LEARN_MIN = 5;
/** Entered on fewer than half the days: something you only do some days. */
export const SOME_SHARE = 0.5;
const DAY = 24 * 60;
/** Before 4 am still belongs to the evening before. */
const NIGHT = 4 * 60;

export interface Usual {
  /** Minutes after midnight; `to` can run past midnight (over 1440). */
  from: number;
  to: number;
  /** The time in the middle, to the nearest 5 minutes; only when learned. */
  typical?: number;
  /** Learned from your own entries, or the fixed time of day. */
  learned: boolean;
}

/** Minutes after midnight from "9:05" or from the day fraction a sheet cell can hold. */
export function minutesOf(v: string | number | null | undefined): number | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round((n % 1) * DAY) % DAY : null;
}

/** From about the earliest to about the latest time (one day in ten either way is left out), in half hours. */
export function learnUsual(times: { date: IsoDate; time: string | number | null | undefined }[], today: IsoDate, fallback: number): Usual {
  const since = addDays(today, -LEARN_DAYS);
  const first = new Map<IsoDate, number>();
  for (const { date, time } of times) {
    if (date < since || date >= today) continue;
    const m = minutesOf(time);
    if (m == null) continue;
    const at = m < NIGHT ? m + DAY : m;
    first.set(date, Math.min(first.get(date) ?? Infinity, at));
  }
  const all = [...first.values()].sort((a, b) => a - b);
  if (all.length < LEARN_MIN) return { from: fallback, to: fallback, learned: false };
  const lo = all[Math.floor(0.1 * (all.length - 1))];
  const hi = all[Math.ceil(0.9 * (all.length - 1))];
  // Never later than 10 pm, so it's asked before the day is over.
  const from = Math.min(Math.floor(lo / 30) * 30, 22 * 60);
  // Kept before midnight, since it's filled in as a time on that same day.
  const typical = Math.min(Math.round(all[Math.floor((all.length - 1) / 2)] / 5) * 5, DAY - 5);
  return { from, to: Math.max(from, Math.ceil(hi / 30) * 30), typical, learned: true };
}

/** "09:05", as times are kept in the sheet. */
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** "9 am", "8:30 pm", "midnight". */
export function clock(min: number): string {
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  if (m === 0) return 'midnight';
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** "usually 9 am to 3 pm"; nothing when it isn't learned yet. */
export function usualText(u: Usual): string {
  if (!u.learned) return '';
  if (u.to - u.from <= 30) return `usually about ${clock(u.from)}`;
  return `${u.to - u.from >= 6 * 60 ? 'any time from' : 'usually'} ${clock(u.from)} to ${clock(u.to)}`;
}
