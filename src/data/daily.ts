// Work that this device does once a day while the app is open: the backups and
// the comparisons.

import { daysBetween, type IsoDate } from './dates';

interface Kept { day?: IsoDate; triedAt?: number }
const keptOf = (key: string): Kept => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') as Kept; } catch { return {}; } };

/** The day this device last saw something through. */
export const doneOn = (key: string): IsoDate | undefined => keptOf(key).day;

/** What failed is tried again after this long. */
const RETRY_MS = 60 * 60_000;
const going = new Set<string>();

/**
 * Does something, unless it has been done today or is going on already. `work`
 * says how it went: 'again' is for the next chance there is, and 'later' for in
 * an hour. That's also when something that failed is tried again.
 */
export async function onceADay(key: string, day: IsoDate, work: () => Promise<'done' | 'again' | 'later'>): Promise<void> {
  const { day: last, triedAt } = keptOf(key);
  if (going.has(key) || last === day || (triedAt && Date.now() - triedAt < RETRY_MS)) return;
  going.add(key);
  const started = Date.now();
  const went = await work().catch(() => 'later' as const);
  going.delete(key);
  const next: Kept = went === 'done' ? { day } : went === 'later' ? { triedAt: started } : {};
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
}

/** On mobile data what takes some megabytes waits this many days for Wi-Fi. */
const PATIENCE_DAYS = 3;
/** Whether it's better to wait for Wi-Fi. `last` is when it was last done, on any device. */
export function waitsForWifi(last: IsoDate | undefined, day: IsoDate): boolean {
  const c = (navigator as { connection?: { type?: string; saveData?: boolean } }).connection;
  return (c?.type === 'cellular' || !!c?.saveData) && !!last && daysBetween(last, day) < PATIENCE_DAYS;
}
