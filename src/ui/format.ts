import { formatMonthYear, formatShort, formatWithDay, type IsoDate } from '../data/dates';

export const DASH = '–';

export function fmt(n: number | null | undefined, dp = 1, unit = ''): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  const s = n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return unit ? `${s} ${unit}` : s;
}

export function signed(n: number | null | undefined, dp = 1, unit = ''): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  const s = fmt(Math.abs(n), dp);
  const r = Math.round(n * 10 ** dp);
  const sign = r > 0 ? '+' : r < 0 ? '−' : '±';
  return `${sign}${s}${unit ? ` ${unit}` : ''}`;
}

/** CSS class for a change, where `lowerIsBetter` says which way is good. */
export function tone(n: number | null | undefined, lowerIsBetter = true): string {
  if (n == null || n === 0) return 'muted';
  return (n < 0) === lowerIsBetter ? 'good' : 'bad';
}

export const shortDate = (d?: IsoDate | null) => (d ? formatShort(d) : DASH);
export const dayDate = (d?: IsoDate | null) => (d ? formatWithDay(d) : DASH);
export const monthYear = (d?: IsoDate | null) => (d ? formatMonthYear(d) : DASH);

/** Minutes as "7 h 05", or "40 min" under an hour. */
export function hoursMin(min: number): string {
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
