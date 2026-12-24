// Keeps the dashboard's own database level with the sheet while both are in use.
//
// Each refresh compares the sheet with the copy this device had before. Rows
// that differ (saved by the app, typed in the sheet, or brought in by the device
// feeds) are noted, read from the sheet in full, and sent to the database.
// Nothing waits for that, and what can't be sent now stays noted for later.
//
// Once a day, the first device that opens the app also compares everything
// cell by cell and brings across whatever is missing. It also holds what the app
// works out itself against the sheet's own formulas (sumsCheck.ts). Most of that is normal:
// changes no device had seen yet. A row that this device had seen and sent, and
// that the database has wrong all the same, is not. Those are counted, and shown
// on the Status page, because they decide whether the database can be trusted.

import { get, update } from 'idb-keyval';
import { SheetsError, batchGet, tab as quoted } from '../google/sheets';
import { AllowanceUsed, FRESH_MS, NotSetUp, allowanceResets, inTurn, readOverview, run, sameRow, sendRows, tidyRow, type Cell, type Compared, type Overview, type Row, type Rows, type Step, type TabResult, type TabState } from './database';
import { daysBetween, rowDate, todayIso, type IsoDate } from './dates';
import { columnLetter } from './headers';
import { databaseLeads } from './leads';
import type { TabCopy } from './snapshot';
import { checkSums } from './sumsCheck';
import type { Found, MissedCell } from '../../server/database';

export const SYNC_KEY = 'hd.database';

/** What this device knows about the database being level with the sheet. */
interface Noted {
  sheet: string;
  /** Since when this device has seen every change to a tab (ms). */
  since: Record<string, number>;
  /** Row numbers seen to change that aren't in the database yet, with when that was seen (ms). */
  unsent: Record<string, Record<string, number>>;
}

// ---------- finding what changed ----------

const sameCells = (a: unknown[] = [], b: unknown[] = []) => {
  for (let i = Math.max(a.length, b.length) - 1; i >= 0; i--) if ((a[i] ?? '') !== (b[i] ?? '')) return false;
  return true;
};

/** The numbers of the rows that aren't the same in two copies of a tab. */
export function changedRows(before: unknown[][], after: unknown[][]): number[] {
  const out: number[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    // Older rows are kept from the copy before, so most are the very same list.
    if (before[i] !== after[i] && !sameCells(before[i], after[i])) out.push(i + 1);
  }
  return out;
}

interface Copy { at: number; tabs: Map<string, TabCopy> }

/** Notes the rows that changed between this device's last copy of the sheet and the one just read. */
export async function noteChanges(sheet: string, before: Copy | undefined, after: Copy): Promise<void> {
  const changed = [...after.tabs].map(([name, t]): [string, number[]] => [name, before ? changedRows(before.tabs.get(name)?.rows ?? [], t.rows) : []]);
  await update<Noted>(SYNC_KEY, (had) => {
    // Another sheet was connected: what differs from the last copy says nothing.
    const follows = !!before && (!had || had.sheet === sheet);
    const now: Noted = follows && had ? had : { sheet, since: {}, unsent: {} };
    // A tab that was removed or renamed has nothing left to send.
    for (const name of Object.keys(now.since)) if (!after.tabs.has(name)) { delete now.since[name]; delete now.unsent[name]; }
    for (const [name, rows] of changed) {
      now.since[name] ??= follows ? before.at : after.at;
      if (follows) for (const n of rows) (now.unsent[name] ??= {})[n] = after.at;
    }
    return now;
  });
}

/** Forgets rows that are in the database now, unless they changed again after this time. */
const sent = (name: string, at: number, rows?: number[]) => update<Noted | undefined>(SYNC_KEY, (now) => {
  const noted = now?.unsent[name];
  if (noted) for (const n of rows ?? Object.keys(noted)) if (noted[n] <= at) delete noted[n];
  return now;
});

// ---------- sending it ----------

/** Rows this near each other are read as one stretch: each stretch makes the request longer. */
const NEAR = 20;
/** Stretches asked for in one request. */
export const MOST_PARTS = 50;

export interface Part { name: string; from: number; to: number }

/** Row numbers as stretches from–to. */
export function stretches(rows: number[]): [from: number, to: number][] {
  const out: [number, number][] = [];
  for (const n of [...rows].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && n - last[1] <= NEAR) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

/**
 * The rows of some stretches as they are in the sheet now, in full: the app
 * itself reads only the first columns of some tabs. Null for a tab that is gone.
 */
export async function readRows(sheet: string, parts: Part[]): Promise<(unknown[][] | null)[]> {
  try {
    const got = await batchGet(sheet, parts.map((p) => `${quoted(p.name)}!A${p.from}:ZZ${p.to}`));
    return parts.map((_, i) => got[i]?.values ?? []);
  } catch (e) {
    if (!(e instanceof SheetsError && e.status === 400)) throw e;
    // One bad stretch fails them all, so look for it. Past the end of its tab means that its rows were deleted.
    if (parts.length === 1) return [/exceeds grid limits/i.test(e.message) ? [] : null];
    const half = parts.length >> 1;
    return [...(await readRows(sheet, parts.slice(0, half))), ...(await readRows(sheet, parts.slice(half)))];
  }
}

/** No database here: nothing to do until the app is opened again. */
let none = false;
/** The sheet the database is known to be a copy of. */
let level: string | undefined;
let pausedUntil = 0;

/** Whether the database holds a copy of this sheet, so changes can go straight to it. A first copy is started by hand. */
const holds = (o: Overview, sheet: string) => o.tabs.length > 0 && (o.sheet ?? sheet) === sheet;

async function send(sheet: string): Promise<void> {
  if (none || Date.now() < pausedUntil || databaseLeads()) return;
  const noted = await get<Noted>(SYNC_KEY);
  const tabs = Object.entries(noted?.sheet === sheet ? noted.unsent : {}).map(([name, rows]) => ({ name, rows: Object.keys(rows).map(Number) })).filter((t) => t.rows.length);
  if (!tabs.length) return;
  if (level !== sheet) {
    if (!holds(await readOverview(), sheet)) return;
    level = sheet;
  }
  const parts = tabs.flatMap((t) => stretches(t.rows).map(([from, to]): Part => ({ name: t.name, from, to })));
  for (let i = 0; i < parts.length; i += MOST_PARTS) {
    const some = parts.slice(i, i + MOST_PARTS);
    const at = Date.now();
    const got = await readRows(sheet, some);
    for (const { name, rows } of tabs) {
      const now: Rows = new Map();
      const mine: number[] = [];
      some.forEach((p, k) => {
        const read = got[k];
        if (p.name !== name || !read) return;
        for (const n of rows) if (n >= p.from && n <= p.to) {
          mine.push(n);
          const row = tidyRow(read[n - p.from]);
          if (row.length) now.set(n, row);
        }
      });
      if (!mine.length) continue;
      await sendRows(name, now, { changed: mine.filter((n) => now.has(n)), gone: mine.filter((n) => !now.has(n)) }, { until: at + FRESH_MS });
      await sent(name, at, mine);
    }
  }
}

/** Sends the rows noted so far. There's nothing to show for it: what fails stays noted for the next time. */
export const sendChanges = (sheet: string): Promise<void> => inTurn(() => send(sheet)).catch((e) => {
  if (e instanceof NotSetUp) none = true;
  if (e instanceof AllowanceUsed) pausedUntil = allowanceResets().getTime();
});

// ---------- comparing everything ----------

/** The heading above a column: the last one before the first row with a date, or the top row's. */
function heading(sheet: Rows, column: number): string {
  const dated = [...sheet].find(([, row]) => rowDate(row))?.[0] ?? 2;
  for (let n = dated - 1; n >= 1; n--) {
    const h = sheet.get(n)?.[column];
    if (h != null && h !== '') return String(h);
  }
  return '';
}

/** Examples kept per tab, and from one row. */
export const MOST_CELLS = 5;
const MOST_IN_ROW = 2;
const short = (c: Cell | undefined): Cell => (typeof c === 'string' ? c.slice(0, 100) : c ?? '');

/** The first cells of row `n` that aren't the same on both sides, among the columns the app reads. `tab` is for the headings. */
export function cellsOff(tab: Rows, n: number, sheet: Row, database: Row, columns: number): MissedCell[] {
  const out: MissedCell[] = [];
  for (let i = 0; i < Math.min(columns, Math.max(sheet.length, database.length)) && out.length < MOST_IN_ROW; i++) {
    if ((sheet[i] ?? '') !== (database[i] ?? '')) out.push({ cell: `${columnLetter(i)}${n}`, day: rowDate(sheet.length ? sheet : database), column: heading(tab, i).slice(0, 100), sheet: short(sheet[i]), database: short(database[i]) });
  }
  return out;
}

/**
 * Tells what the database had really missed from what no device had seen yet.
 * It counts rows that are in the sheet as this device last saw them, that it
 * has nothing left to send of, and that the database still has differently.
 * Null when this device hasn't seen every change since the tab was last copied.
 */
export function missedRows(c: Compared, copy: TabCopy | undefined, noted: Pick<Noted, 'since' | 'unsent'> | undefined): Found {
  const since = noted?.since[c.name];
  if (!copy || !since || !c.copiedAt || since > Date.parse(c.copiedAt)) return null;
  const part = (row: unknown[] | undefined) => tidyRow((row ?? []).slice(0, copy.columns));
  const rows = [...c.diff.changed, ...c.diff.gone].sort((a, b) => a - b).filter((n) => {
    if (n > copy.lastRow || noted!.unsent[c.name]?.[n]) return false;
    const now = part(c.sheet.get(n));
    return sameRow(now, part(copy.rows[n - 1])) && !sameRow(now, part(c.database.get(n)));
  });
  const cells = rows.slice(0, MOST_CELLS).flatMap((n) => cellsOff(c.sheet, n, c.sheet.get(n) ?? [], c.database.get(n) ?? [], copy.columns));
  return { missed: rows.length, cells: cells.slice(0, MOST_CELLS) };
}

/** The comparison going on now, by itself or asked for by hand. */
let busy: AbortController | undefined;
/** Says 'end' after each comparison, so an open page can show how it went. */
export const comparisons = new EventTarget();

interface CompareOptions { copy: boolean; skip?: (last: TabState | undefined) => boolean; onStep?: (s: Step) => void; onResult?: (r: TabResult) => void; signal?: AbortSignal }

/**
 * Goes through every tab (see `run`) and notes what the database had missed.
 * `copies` is what this device has of the sheet. A new comparison takes over
 * from one that is still going on.
 */
export async function compare(sheet: string, copies: Map<string, TabCopy> | undefined, o: CompareOptions): Promise<TabResult[]> {
  busy?.abort();
  const mine = (busy = new AbortController());
  try {
    // What was noted is sent first. What couldn't be sent isn't counted as missed.
    await sendChanges(sheet);
    const kept = await get<Noted>(SYNC_KEY);
    const noted = kept?.sheet === sheet ? kept : undefined;
    return await run(sheet, {
      ...o,
      signal: o.signal ? AbortSignal.any([o.signal, mine.signal]) : mine.signal,
      judge: (c) => missedRows(c, copies?.get(c.name), noted),
      onCopied: async (name, at) => { await sent(name, at); },
    });
  } finally {
    if (busy === mine) busy = undefined;
    comparisons.dispatchEvent(new Event('end'));
  }
}

/** Holds the app's own sums against the sheet's, and tells an open page. */
export async function compareSums(sheet: string, copies: Map<string, TabCopy>, day?: IsoDate): Promise<void> {
  if (await checkSums(sheet, copies, day)) comparisons.dispatchEvent(new Event('end'));
}

const CHECK_KEY = 'hd.databaseCheck';
/** The day this device last saw a comparison through. */
export function comparedOn(): IsoDate | undefined {
  try { return (JSON.parse(localStorage.getItem(CHECK_KEY) ?? '{}') as { day?: IsoDate }).day; } catch { return undefined; }
}
/** What failed is tried again after this long. */
export const RETRY_MS = 60 * 60_000;
/** On mobile data the comparison, some megabytes, waits this many days for Wi-Fi. */
const PATIENCE_DAYS = 3;
let looking = false;

const onMobileData = () => {
  const c = (navigator as { connection?: { type?: string; saveData?: boolean } }).connection;
  return c?.type === 'cellular' || !!c?.saveData;
};

/**
 * Once a day, on whichever device comes first: compares every tab and brings
 * across what's missing. Tabs already copied today are left out, so it carries
 * on where it was cut short, also from another device. A failed try is made
 * again after an hour.
 */
export async function compareIfDue(sheet: string, copies: Map<string, TabCopy>, day: IsoDate = todayIso()): Promise<void> {
  let kept: { day?: IsoDate; triedAt?: number } = {};
  try { kept = JSON.parse(localStorage.getItem(CHECK_KEY) ?? '{}'); } catch { /* start again */ }
  if (none || looking || busy || kept.day === day || (kept.triedAt && Date.now() - kept.triedAt < RETRY_MS)) return;
  looking = true;
  let next: typeof kept = { triedAt: Date.now() };
  try {
    const o = await readOverview();
    const last = o.checks[0]?.day;
    const wait = onMobileData() && !!last && daysBetween(last, day) < PATIENCE_DAYS;
    // One asked for by hand has started since: look again after it.
    if (busy) next = {};
    else if (holds(o, sheet) && !wait) {
      level = sheet;
      await compare(sheet, copies, { copy: true, skip: (t) => !!t?.copiedAt && todayIso(new Date(t.copiedAt)) === day });
      if (o.sums?.day !== day) await compareSums(sheet, copies, day);
      next = { day };
    }
  } catch (e) {
    if (e instanceof NotSetUp) none = true;
    // Or it took over from this one.
    if (e instanceof Error && e.name === 'AbortError') next = {};
  } finally {
    looking = false;
    try { localStorage.setItem(CHECK_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }
}
