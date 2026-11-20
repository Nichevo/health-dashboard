import { readTable } from './oura';
import { dateOf, sheetDateTime, toDateTime } from './fasts';
import { safeText } from './write';
import type { IsoDate } from './dates';

// Going to bed and getting up, tapped in the app. They live in a "Sleep times"
// tab, one row per night, found by header name. Oura's own bed and wake times
// take over on the clock once they sync, but these rows are kept as a second
// source so the two can be compared. Times are sheet serials (local time).

export const SLEEP_TIMES_TAB = 'Sleep times';
// Lights out was added later, at the end, so older tabs keep their columns in place.
export const SLEEP_COLUMNS = ['Bed', 'Up', 'Hours', 'Source', 'Note', 'Lights out'] as const;

export interface SleepTap {
  /** Sheet serial, or null when only the wake-up was tapped. */
  bed: number | null;
  /** Sheet serial, or null while still in bed. */
  up: number | null;
  /** When you settled down to sleep (sheet serial), if tapped apart from going to bed. */
  lights?: number | null;
  source: string;
  note: string;
  /** Sheet row (1-based); 0 when only queued on this device. */
  row: number;
}

export function parseSleepTimes(rows: unknown[][]): SleepTap[] {
  const t = readTable(rows);
  const out: SleepTap[] = [];
  t.rows.forEach((get, i) => {
    const bed = toDateTime(get('Bed'));
    let up = toDateTime(get('Up'));
    if (bed == null && up == null) return;
    if (bed != null && up != null && up <= bed) up = null;
    let lights = toDateTime(get('Lights out'));
    if (lights != null && ((bed != null && lights < bed) || (up != null && lights > up))) lights = null;
    out.push({ bed, up, ...(lights != null ? { lights } : {}), source: String(get('Source') ?? '').trim(), note: String(get('Note') ?? '').trim(), row: i + 2 });
  });
  return out.sort((a, b) => tapTime(a) - tapTime(b));
}

const tapTime = (t: Pick<SleepTap, 'bed' | 'up'>) => t.bed ?? t.up ?? 0;

/** The morning a tapped night belongs to. */
export const tapWakeDate = (t: Pick<SleepTap, 'bed' | 'up'>): IsoDate => (t.up != null ? dateOf(t.up) : dateOf(t.bed! + 0.5));

/** Hours in bed, or '' when either end is missing. */
export const tapHours = (t: Pick<SleepTap, 'bed' | 'up'>) => (t.bed != null && t.up != null ? Math.round((t.up - t.bed) * 2400) / 100 : '');

export function sleepToRow(t: Omit<SleepTap, 'row'>): (string | number)[] {
  return [t.bed != null ? sheetDateTime(t.bed) : '', t.up != null ? sheetDateTime(t.up) : '', tapHours(t), safeText(t.source), safeText(t.note), t.lights != null ? sheetDateTime(t.lights) : ''];
}

/** Minutes in bed before lights out, or null when not tapped apart. */
export const bedToLights = (t: Pick<SleepTap, 'bed' | 'lights'>) => (t.bed != null && t.lights != null && t.lights >= t.bed ? Math.round((t.lights - t.bed) * 1440) : null);

/** Longest a tapped bedtime stays open waiting for "I'm up". */
export const OPEN_BED_H = 16;

/** The night you're in now: a bed tap with no wake-up, from the last 16 h. */
export function openBed(taps: SleepTap[], now: number): SleepTap | null {
  for (let i = taps.length - 1; i >= 0; i--) {
    const t = taps[i];
    if (t.bed != null && t.up == null && now - t.bed < OPEN_BED_H / 24 && t.bed <= now) return t;
  }
  return null;
}
