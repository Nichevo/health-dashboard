// Google Sheets stores dates as serial numbers: days since 1899-12-30.
const MS_PER_DAY = 86_400_000;
const SHEETS_EPOCH_UTC = Date.UTC(1899, 11, 30);
export function serialToIso(serial) {
    const ms = SHEETS_EPOCH_UTC + Math.floor(serial) * MS_PER_DAY;
    return new Date(ms).toISOString().slice(0, 10);
}
export function isoToSerial(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - SHEETS_EPOCH_UTC) / MS_PER_DAY);
}
/** Fraction-of-day serial (e.g. 0.75) to "18:00". */
export function serialToTime(serial) {
    const mins = Math.round((serial - Math.floor(serial)) * 24 * 60) % (24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}
// Date arithmetic runs in tight loops (every day of history, for every
// measure), so whole-day conversions are remembered both ways.
const serialOf = new Map();
const isoOf = new Map();
export function addDays(iso, days) {
    let n = serialOf.get(iso);
    if (n === undefined) {
        n = isoToSerial(iso);
        if (Number.isFinite(n) && serialOf.size < 200_000)
            serialOf.set(iso, n);
    }
    const k = n + Math.floor(days);
    let out = isoOf.get(k);
    if (out === undefined) {
        out = serialToIso(k);
        if (Number.isFinite(k) && isoOf.size < 200_000)
            isoOf.set(k, out);
    }
    return out;
}
export function daysBetween(a, b) {
    return isoToSerial(b) - isoToSerial(a);
}
/** Monday on or before the date. */
export function weekStart(iso) {
    const s = isoToSerial(iso);
    // Serial 2 (1900-01-01) was a Monday.
    const dow = (((s - 2) % 7) + 7) % 7; // 0 = Monday
    return serialToIso(s - dow);
}
/** Today's date on this device, in local time. */
export function todayIso(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}
export function isIsoDate(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function formatShort(iso) {
    const [, m, d] = iso.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}`;
}
export function formatWithDay(iso) {
    const dow = (((isoToSerial(iso) - 2) % 7) + 7) % 7;
    return `${DAYS[dow]} ${formatShort(iso)}`;
}
export function formatMonthYear(iso) {
    const [y, m] = iso.split('-').map(Number);
    return `${MONTHS[m - 1]} ${y}`;
}
