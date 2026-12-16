import type { IsoDate } from './dates';
import { readTable, toDate } from './oura';

// The Reviews tab: one row per Sunday review, and one per month, quarter or
// year note ("one thing for next ..."). Period is empty for a week.

export const REVIEWS_TAB = 'Reviews';
export const REVIEW_COLUMNS = ['Week', 'Saved', 'Goals on track', 'Got in the way', 'Focus', 'Note', 'Period'] as const;
export type ReviewPeriod = '' | 'month' | 'quarter' | 'year';
export const IN_THE_WAY = ['Late nights', 'Work', 'Travel', 'Sick', 'Social', 'Weather', 'Low motivation'] as const;

export interface Review {
  /** Monday of the week reviewed, or the first day of the month, quarter or year. */
  week: IsoDate;
  /** Empty for a weekly (Sunday) review. */
  period: ReviewPeriod;
  saved: string;
  onTrack: string;
  inTheWay: string[];
  focus: string;
  note: string;
  row: number;
}

export function parseReviews(rows: unknown[][]): Review[] {
  const t = readTable(rows);
  const out: Review[] = [];
  t.rows.forEach((get, i) => {
    const week = toDate(get('Week'));
    if (!week) return;
    const s = (h: string) => String(get(h) ?? '').trim();
    const p = s('Period').toLowerCase();
    out.push({ week, period: p === 'month' || p === 'quarter' || p === 'year' ? p : '', saved: s('Saved'), onTrack: s('Goals on track'), inTheWay: s('Got in the way').split(',').map((x) => x.trim()).filter(Boolean), focus: s('Focus'), note: s('Note'), row: i + 2 });
  });
  return out.sort((a, b) => (a.week < b.week ? -1 : 1));
}

export function reviewToRow(r: Omit<Review, 'row'>): string[] {
  return [r.week, r.saved, r.onTrack, r.inTheWay.join(', '), r.focus, r.note, r.period];
}
