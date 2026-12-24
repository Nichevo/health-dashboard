// Google Sheets stores dates as serial numbers: days since 1899-12-30.
const MS_PER_DAY = 86_400_000;
const SHEETS_EPOCH_UTC = Date.UTC(1899, 11, 30);

/** ISO calendar date, e.g. "2026-11-16". All app dates use this form. */
export type IsoDate = string;

export function serialToIso(serial: number): IsoDate {
  const ms = SHEETS_EPOCH_UTC + Math.floor(serial) * MS_PER_DAY;
  return new Date(ms).toISOString().slice(0, 10);
}

export function isoToSerial(iso: IsoDate): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - SHEETS_EPOCH_UTC) / MS_PER_DAY);
}

/** Fraction-of-day serial (e.g. 0.75) to "18:00". */
export function serialToTime(serial: number): string {
  const mins = Math.round((serial - Math.floor(serial)) * 24 * 60) % (24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

// Date arithmetic runs in tight loops (every day of history, for every
// measure), so whole-day conversions are remembered both ways.
const serialOf = new Map<string, number>();
const isoOf = new Map<number, IsoDate>();

export function addDays(iso: IsoDate, days: number): IsoDate {
  let n = serialOf.get(iso);
  if (n === undefined) {
    n = isoToSerial(iso);
    if (Number.isFinite(n) && serialOf.size < 200_000) serialOf.set(iso, n);
  }
  const k = n + Math.floor(days);
  let out = isoOf.get(k);
  if (out === undefined) {
    out = serialToIso(k);
    if (Number.isFinite(k) && isoOf.size < 200_000) isoOf.set(k, out);
  }
  return out;
}

export function daysBetween(a: IsoDate, b: IsoDate): number {
  return isoToSerial(b) - isoToSerial(a);
}

/** Monday on or before the date. */
export function weekStart(iso: IsoDate): IsoDate {
  const s = isoToSerial(iso);
  // Serial 2 (1900-01-01) was a Monday.
  const dow = (((s - 2) % 7) + 7) % 7; // 0 = Monday
  return serialToIso(s - dow);
}

/** Today's date on this device, in local time. */
export function todayIso(now = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Now, by this device's clock: "2026-12-22 09:05". */
export function nowLocal(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${todayIso(now)} ${two(now.getHours())}:${two(now.getMinutes())}`;
}

export function isIsoDate(s: unknown): boolean {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/** The day a row is about: its first cell that holds a date (sheet serial, 2026-11-23 or 23/11/2026). */
export function rowDate(row: unknown[] | undefined): IsoDate | null {
  for (const v of (row ?? []).slice(0, 2)) {
    if (typeof v === 'number' && v > 20000 && v < 80000) return serialToIso(Math.floor(v));
    if (typeof v === 'string') {
      const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
      const dmy = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
  }
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function formatShort(iso: IsoDate): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function formatWithDay(iso: IsoDate): string {
  const dow = (((isoToSerial(iso) - 2) % 7) + 7) % 7;
  return `${DAYS[dow]} ${formatShort(iso)}`;
}

/** "Thu 17 Dec 2026", for lists that go back over the years. */
export const formatWithYear = (iso: IsoDate) => `${formatWithDay(iso)} ${iso.slice(0, 4)}`;

export function formatMonthYear(iso: IsoDate): string {
  const [y, m] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
