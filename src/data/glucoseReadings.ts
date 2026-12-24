import { get, set } from 'idb-keyval';
import { tab } from '../google/sheets';
import { batchGet } from './source';
import { toDate } from './oura';
import type { IsoDate } from './dates';

// The "Glucose readings" tab: one row per day, Date, Sensor, then 288
// five-minute readings headed 00:00 to 23:55 (mmol/L). Read only when the
// Glucose page is open, kept on the device for 6 hours, so normal refreshes
// don't get any bigger.

export interface ReadingDay { date: IsoDate; sensor: string; values: (number | null)[] }
export const SLOTS = 288;
const KEY = 'hd.glucoseReadings';
const KEEP_MS = 6 * 60 * 60 * 1000;

export function parseReadings(rows: unknown[][]): ReadingDay[] {
  const head = (rows[0] ?? []).map((c) => String(c ?? '').trim());
  const di = head.findIndex((h) => /^date$/i.test(h));
  const si = head.findIndex((h) => /^sensor$/i.test(h));
  // Columns by their time header, so the order in the sheet doesn't matter.
  const slotCol: number[] = Array(SLOTS).fill(-1);
  head.forEach((h, i) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(h);
    if (!m) return;
    const slot = (Number(m[1]) * 60 + Number(m[2])) / 5;
    if (Number.isInteger(slot) && slot >= 0 && slot < SLOTS) slotCol[slot] = i;
  });
  if (di < 0) return [];
  const out: ReadingDay[] = [];
  for (const r of rows.slice(1)) {
    const date = toDate(r[di]);
    if (!date) continue;
    const values = slotCol.map((c) => {
      if (c < 0 || r[c] === '' || r[c] == null) return null;
      const v = Number(r[c]);
      return Number.isFinite(v) && v > 0 ? v : null;
    });
    if (values.some((v) => v != null)) out.push({ date, sensor: si >= 0 ? String(r[si] ?? '').trim() : '', values });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Readings from the device if fresh, else one read of the tab. Null when there's no such tab. */
export async function loadReadings(sheetId: string, tabName: string, force = false): Promise<ReadingDay[] | null> {
  if (!force) {
    try {
      const c = await get<{ at: number; sheetId: string; days: ReadingDay[] }>(KEY);
      if (c && c.sheetId === sheetId && Date.now() - c.at < KEEP_MS) return c.days;
    } catch { /* no cache: read it */ }
  }
  let rows: unknown[][];
  try {
    const [r] = await batchGet(sheetId, [`${tab(tabName)}!A1:KF400`]);
    rows = r?.values ?? [];
  } catch (e) {
    if (/Unable to parse range|400/.test(String((e as Error).message))) return null;
    throw e;
  }
  const days = parseReadings(rows);
  try { await set(KEY, { at: Date.now(), sheetId, days }); } catch { /* fine */ }
  return days;
}
