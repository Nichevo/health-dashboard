import { serialToIso, serialToTime, type IsoDate } from './dates';
import { readTable, toNum } from './oura';
import { safeText } from './write';

// Fasts live in a "Fasts" tab in the user's sheet, one row per fast, found by
// header name. A fast with no Ended is still running, so the timer survives the
// app closing and shows on every device. Times are sheet serials in local
// wall-clock time (days since 1899-12-30, with the time as the fraction).

export const FASTS_TAB = 'Fasts';
export const FAST_COLUMNS = ['Started', 'Ended', 'Hours', 'Target (h)', 'Broke with', 'Note', 'Source', 'Check', 'Leave out'] as const;

/** What ended the fast. Black coffee and tea don't end one; anything else does. */
export const BREAKERS = ['Food', 'Coffee or tea with milk or cream', 'Other drink'] as const;

export interface Fast {
  /** Sheet serial (local time). */
  start: number;
  /** Sheet serial, or null while the fast is running. */
  end: number | null;
  /** Target in hours for this fast, or null to use the Settings goal. */
  target: number | null;
  brokeWith: string;
  note: string;
  source: string;
  check: string;
  leaveOut: boolean;
  /**
   * Counts even though it's short ("no" in Leave out). A short fast (under the
   * Settings cut-off) is kept but doesn't count, unless this is set.
   */
  countAnyway?: boolean;
  /** Set by markShort: ended, under the cut-off and not counted anyway. */
  short?: boolean;
  /** Sheet row (1-based); 0 for a fast that is only queued on this device. */
  row: number;
}

const MS_PER_DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

/** A local Date as a sheet serial (the sheet has no time zone: wall-clock time). */
export function toSerial(d: Date): number {
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - EPOCH) / MS_PER_DAY;
}

export const nowSerial = () => toSerial(new Date());

/** A sheet serial back to a local Date. */
export function fromSerial(s: number): Date {
  const u = new Date(EPOCH + Math.round(s * MS_PER_DAY));
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds());
}

/** "2026-11-17" + "07:50" to a serial; null if either part is invalid. */
export function serialFrom(date: string, time: string): number | null {
  const d = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!d || !t || Number(t[1]) > 23 || Number(t[2]) > 59) return null;
  return (Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]) - EPOCH) / MS_PER_DAY;
}

/** Date and time parts of a serial, for date and time inputs. */
export const dateOf = (s: number): IsoDate => serialToIso(s + 1 / 2880);
export const timeOf = (s: number): string => serialToTime(s);

/** "2026-11-17 07:50", which the sheet reads as a date-time cell. */
export const sheetDateTime = (s: number) => `${dateOf(s)} ${timeOf(s)}`;

/** Reads a date-time cell: a serial, "d/mm/yyyy hh:mm" or "yyyy-mm-dd hh:mm". */
export function toDateTime(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 1000) return v;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (m) return serialFrom(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
  if (m) return serialFrom(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, `${m[4]}:${m[5]}`);
  return null;
}

const no = (v: unknown) => ['no', 'n', 'false', '0', 'count'].includes(String(v ?? '').trim().toLowerCase());
const yes = (v: unknown) => v === true || ['yes', 'y', 'true', '1', 'x'].includes(String(v ?? '').trim().toLowerCase());

export function parseFasts(rows: unknown[][]): Fast[] {
  const t = readTable(rows);
  const out: Fast[] = [];
  t.rows.forEach((get, i) => {
    const start = toDateTime(get('Started'));
    if (start == null) return;
    const end = toDateTime(get('Ended'));
    const target = toNum(get('Target (h)'));
    out.push({
      start,
      end: end != null && end > start ? end : null,
      target: target != null && target > 0 ? target : null,
      brokeWith: String(get('Broke with') ?? '').trim(),
      note: String(get('Note') ?? '').trim(),
      source: String(get('Source') ?? '').trim(),
      check: String(get('Check') ?? '').trim(),
      leaveOut: yes(get('Leave out')),
      countAnyway: no(get('Leave out')),
      row: i + 2,
    });
  });
  return out.sort((a, b) => a.start - b.start);
}

/** Hours from start to end (or to `now` while running). */
export const fastLength = (f: Pick<Fast, 'start' | 'end'>, now = nowSerial()) => Math.max(0, ((f.end ?? now) - f.start) * 24);

/** Fasts under this many hours are short: kept, but not counted. Settings: fast_short_hours. */
export const SHORT_FAST_H = 6;

/** A finished fast under the cut-off that wasn't marked to count anyway. */
export const isShortFast = (f: Pick<Fast, 'start' | 'end' | 'countAnyway'>, shortH = SHORT_FAST_H) =>
  f.end != null && !f.countAnyway && fastLength(f) < shortH;

/** Marks short fasts (see isShortFast) so every figure can skip them. */
export const markShort = (fasts: Fast[], shortH = SHORT_FAST_H): Fast[] =>
  fasts.map((f) => ({ ...f, short: isShortFast(f, shortH) }));

/** A finished fast that counts: not left out and not short. */
export const counts = (f: Fast) => f.end != null && !f.leaveOut && !f.short;

/** The last finished fast that counts. */
export const lastCounted = (fasts: Fast[]) => [...fasts].reverse().find(counts) ?? null;

/** The last finished fast, short or not (for "eating since"). */
export const lastEnded = (fasts: Fast[]) => [...fasts].reverse().find((f) => f.end != null && !f.leaveOut) ?? null;

/** The fast still running: the latest one with no end. */
export const runningFast = (fasts: Fast[]) => [...fasts].reverse().find((f) => f.end == null && !f.leaveOut) ?? null;

export function fastToRow(f: Omit<Fast, 'row'>): (string | number)[] {
  return [
    sheetDateTime(f.start),
    f.end != null ? sheetDateTime(f.end) : '',
    f.end != null ? Math.round(fastLength(f) * 100) / 100 : '',
    f.target ?? '',
    safeText(f.brokeWith),
    safeText(f.note),
    safeText(f.source),
    safeText(f.check),
    f.leaveOut ? 'yes' : f.countAnyway ? 'no' : '',
  ];
}

/**
 * The Tracking row a fast fills when it ends: Fast start and Fast end on the day
 * it ended. A fast over 24 h (or one that began before the day before) keeps
 * the date on the start, as the sheet already does for long fasts.
 */
export function trackingCells(f: Pick<Fast, 'start' | 'end'>): { date: IsoDate; fastStart: string; fastEnd: string } | null {
  if (f.end == null) return null;
  const date = dateOf(f.end);
  const sameOrDayBefore = dateOf(f.start) === date || dateOf(f.start + 1) === date;
  const long = fastLength(f) >= 24 || !sameOrDayBefore;
  const [y, m, d] = dateOf(f.start).split('-');
  return {
    date,
    fastStart: long ? `${Number(d)}/${m}/${y} ${timeOf(f.start)}` : timeOf(f.start),
    fastEnd: timeOf(f.end),
  };
}
