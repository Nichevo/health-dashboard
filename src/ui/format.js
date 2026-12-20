import { formatMonthYear, formatShort, formatWithDay } from '../data/dates';
export const DASH = '–';
export function fmt(n, dp = 1, unit = '') {
    if (n == null || !Number.isFinite(n))
        return DASH;
    const s = n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
    return unit ? `${s} ${unit}` : s;
}
export function signed(n, dp = 1, unit = '') {
    if (n == null || !Number.isFinite(n))
        return DASH;
    const s = fmt(Math.abs(n), dp);
    const r = Math.round(n * 10 ** dp);
    const sign = r > 0 ? '+' : r < 0 ? '−' : '±';
    return `${sign}${s}${unit ? ` ${unit}` : ''}`;
}
/** CSS class for a change, where `lowerIsBetter` says which way is good. */
export function tone(n, lowerIsBetter = true) {
    if (n == null || n === 0)
        return 'muted';
    return (n < 0) === lowerIsBetter ? 'good' : 'bad';
}
export const shortDate = (d) => (d ? formatShort(d) : DASH);
export const dayDate = (d) => (d ? formatWithDay(d) : DASH);
export const monthYear = (d) => (d ? formatMonthYear(d) : DASH);
