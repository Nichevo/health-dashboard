// The dashboard's own database, reached through functions/api/data. For now it
// holds a copy of the sheet, which stays the master: this copies every tab
// across and compares the two cell by cell.
//
// A copy only sends rows that differ from what the database already has, so
// running it again is cheap, and one that was cut short carries on from where
// it stopped. A check reads each row of the database once.

import { batchGet, sheetSizes, tab as quoted } from '../google/sheets';
import { columnLetter } from './headers';
import { rowDate } from './store';
import type { Backups } from '../../server/backup';
import type { Overview as Tables, TabState } from '../../server/database';

export type Cell = string | number | boolean;
export type Row = Cell[];
/** A tab's rows by row number. Blank rows are left out. */
export type Rows = Map<number, Row>;

export type { TabState } from '../../server/database';
export type Overview = Tables & { backups: Backups };

/** The database isn't connected to the site yet. */
export class NotSetUp extends Error {
  constructor() { super('The database isn\'t set up yet.'); }
}

/** The Cloudflare login in front of the site has run out. Reloading doesn't help: the app opens from this device's cache. */
export class LoginEnded extends Error {
  constructor() { super('Your dashboard login has run out.'); }
}

/** The day's free allowance is used up, or the share of it that copies and checks may use (server/limits.ts). */
export class AllowanceUsed extends Error {
  constructor() { super('Today\'s free allowance is used up.'); }
}

/** When the free allowance starts again: midnight UTC. */
export const allowanceResets = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
/** The same as a local time, e.g. "1:00 pm". */
export const resetTime = () => allowanceResets().toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true });

const TIMEOUT_MS = 45_000;
const RETRY_MS = [1_000, 4_000];

/** One request to the front door. Every action can safely be sent twice, so passing problems are tried again. */
export async function call<T>(action: string, body: unknown = {}, signal?: AbortSignal): Promise<T> {
  type Answer = { error?: string; message?: string } & T;
  const text = JSON.stringify(body);
  for (let i = 0; ; i++) {
    let res: Response | null = null;
    let answer: Answer | null = null;
    try {
      const got = await fetch(`/api/data/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { 'x-hd': '1', 'content-type': 'application/json' },
        body: text,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
      });
      // Read to the end before it counts as an answer: a connection lost half way is no answer.
      const all = await got.text();
      try { answer = JSON.parse(all) as Answer; } catch { /* a web page, not one of our answers */ }
      res = got;
    } catch {
      signal?.throwIfAborted();
    }
    // Access answers with a redirect to its login page, which a request can't follow.
    if (res && (res.status === 0 || res.type === 'opaqueredirect')) throw new LoginEnded();
    if (res?.ok && answer) return answer;
    // No server function here at all (local development), or no database connected to it.
    if (res && (res.status === 501 || res.status === 404 || res.status === 405 || (res.ok && !answer))) throw new NotSetUp();
    if (answer?.error === 'allowance') throw new AllowanceUsed();
    const passing = !res || res.status === 429 || res.status >= 500;
    if (!passing || i >= RETRY_MS.length) {
      if (!res) throw new Error('Can\'t reach the database. Check your connection.');
      throw new Error(answer?.message ?? `The database didn't answer properly (${res.status}). Try again in a minute.`);
    }
    await new Promise((r) => setTimeout(r, RETRY_MS[i]));
    signal?.throwIfAborted();
  }
}

export const readOverview = (signal?: AbortSignal) => call<Overview>('overview', {}, signal);

// ---------- comparing ----------

/** A row as it is stored: no blank cells at the end, and blanks in between as ''. */
export function tidyRow(cells: readonly unknown[] | undefined): Row {
  const row = (cells ?? []).map((c) => (typeof c === 'string' || typeof c === 'number' || typeof c === 'boolean' ? c : ''));
  while (row.length && row[row.length - 1] === '') row.pop();
  return row;
}

export const sameRow = (a: Row, b: Row) => a.length === b.length && a.every((c, i) => c === b[i]);

export interface Diff {
  /** Rows the database is missing or has different values for. */
  changed: number[];
  /** Rows the database has but the sheet doesn't. */
  gone: number[];
}

export function diffRows(sheet: Rows, database: Rows): Diff {
  const changed: number[] = [];
  for (const [n, row] of sheet) {
    const have = database.get(n);
    if (!have || !sameRow(row, have)) changed.push(n);
  }
  return { changed, gone: [...database.keys()].filter((n) => !sheet.has(n)) };
}

/** One cell that differs, to show on the page. A blank is ''. */
export interface CellDiff { cell: string; sheet: Cell; database: Cell }

/** The first few cells that differ. */
export function firstCells(sheet: Rows, database: Rows, d: Diff, max = 5): CellDiff[] {
  const out: CellDiff[] = [];
  for (const n of [...d.changed, ...d.gone].sort((a, b) => a - b)) {
    const a = sheet.get(n) ?? [];
    const b = database.get(n) ?? [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] ?? '') === (b[i] ?? '')) continue;
      out.push({ cell: `${columnLetter(i)}${n}`, sheet: a[i] ?? '', database: b[i] ?? '' });
      if (out.length === max) return out;
    }
  }
  return out;
}

// ---------- reading both sides ----------

export interface SheetTab { title: string; rows: number; columns: number }

/** Rows asked of Google at a time. The longest tabs have about 25,000. */
const SHEET_PAGE = 10_000;
/** Cells asked of the database at a time, to stay inside the free plan's computing time per request. */
const READ_CELLS = 30_000;
const MAX_ROWS = 2_000;

/** Tabs to copy: all of them, except ones named with a leading underscore (sync tests and the like). */
export const tabsToCopy = (all: SheetTab[]) => all.filter((t) => t.rows > 0 && t.columns > 0 && !t.title.startsWith('_'));

/** The sheet's tabs that no copy has finished yet, in the sheet's order. */
export async function stillToCopy(sheetId: string, tabs: TabState[]): Promise<string[]> {
  return tabsToCopy(await sheetSizes(sheetId)).map((t) => t.title).filter((name) => !tabs.some((t) => t.name === name && t.copiedAt));
}

async function readSheet(sheetId: string, t: SheetTab, signal?: AbortSignal): Promise<Rows> {
  const out: Rows = new Map();
  for (let from = 1; from <= t.rows; from += SHEET_PAGE) {
    signal?.throwIfAborted();
    const [got] = await batchGet(sheetId, [`${quoted(t.title)}!A${from}:${columnLetter(t.columns - 1)}${Math.min(t.rows, from + SHEET_PAGE - 1)}`]);
    (got?.values ?? []).forEach((cells, i) => {
      const row = tidyRow(cells);
      if (row.length) out.set(from + i, row);
    });
  }
  return out;
}

/** A tab's rows in the database, all of them or only those after a row number. */
async function readDatabase(name: string, columns: number, signal?: AbortSignal, after = 0): Promise<Rows> {
  const out: Rows = new Map();
  const limit = Math.max(50, Math.min(MAX_ROWS, Math.floor(READ_CELLS / columns)));
  for (;;) {
    const { rows, more } = await call<{ rows: [number, Row][]; more: boolean }>('read', { tab: name, after, limit }, signal);
    for (const [n, cells] of rows) out.set(n, cells);
    if (!more) return out;
    after = rows[rows.length - 1][0];
  }
}

// ---------- copying and checking ----------

/** Characters sent to the database at a time: about 3 ms of computing, where the free plan allows 10 ms per request. */
const SEND_CHARS = 100_000;
const SEND_ROWS = 500;

/** Splits rows into requests. */
export function batches(sheet: Rows, numbers: number[]): [number, string | null, Row][][] {
  const out: [number, string | null, Row][][] = [];
  let size = Infinity;
  for (const n of numbers) {
    const row = sheet.get(n)!;
    const chars = JSON.stringify(row).length + 24;
    if (size + chars > SEND_CHARS || out[out.length - 1].length >= SEND_ROWS) { out.push([]); size = 0; }
    out[out.length - 1].push([n, rowDate(row), row]);
    size += chars;
  }
  return out;
}

export interface TabResult {
  name: string;
  /** Rows in the sheet that hold something. */
  rows: number;
  /** Rows sent or removed by this copy. */
  sent: number;
  /** Rows that differ now. After a copy this should be 0. */
  differences: number;
  cells: CellDiff[];
  /** Nothing was done, because the sheet's tab came back empty while the database has rows. */
  empty?: boolean;
  /** The sheet has no tab of this name any more (deleted or renamed). Its copy is kept. */
  missing?: boolean;
}

export interface Step { tab: string; index: number; of: number; doing: 'reading' | 'copying' | 'checking'; part?: number }

/**
 * Compares one tab of the database with the rows it should have. With `write`
 * it first sends what differs, and then reads that back.
 */
export async function matchTab(name: string, columns: number, want: Rows, write: boolean, tell: (doing: Step['doing'], part?: number) => void, signal?: AbortSignal): Promise<{ database: Rows; diff: Diff; sent: number }> {
  let database = await readDatabase(name, columns, signal);
  let diff = diffRows(want, database);
  let sent = 0;
  if (write && (diff.changed.length || diff.gone.length)) {
    const total = diff.changed.length + diff.gone.length;
    tell('copying', 0);
    for (const rows of batches(want, diff.changed)) {
      await call('save', { tab: name, rows }, signal);
      sent += rows.length;
      tell('copying', sent / total);
    }
    for (let i = 0; i < diff.gone.length; i += SEND_ROWS) {
      const gone = diff.gone.slice(i, i + SEND_ROWS);
      await call('save', { tab: name, gone }, signal);
      sent += gone.length;
      tell('copying', sent / total);
    }
    tell('checking');
    // The rows above the first change were compared a moment ago and haven't been touched since.
    const first = [...diff.changed, ...diff.gone].reduce((a, b) => Math.min(a, b));
    const above = [...database].filter(([n]) => n < first);
    database = new Map([...above, ...(await readDatabase(name, columns, signal, first - 1))]);
    diff = diffRows(want, database);
  }
  return { database, diff, sent };
}

interface Options { copy: boolean; onStep?: (s: Step) => void; onResult?: (r: TabResult) => void; signal?: AbortSignal }

/**
 * Goes through every tab. With `copy` it brings the database up to date with
 * the sheet and then reads it back to compare; without, it only compares.
 * Throws AllowanceUsed when the rest has to wait for another day.
 */
export async function run(sheetId: string, { copy, onStep, onResult, signal }: Options): Promise<TabResult[]> {
  const before = await readOverview(signal);
  const inSheet = await sheetSizes(sheetId);
  const tabs = tabsToCopy(inSheet);
  const results: TabResult[] = [];
  const add = (r: TabResult) => { results.push(r); onResult?.(r); };

  for (const [index, t] of tabs.entries()) {
    const tell = (doing: Step['doing'], part?: number) => onStep?.({ tab: t.title, index, of: tabs.length, doing, part });
    tell('reading');
    const sheet = await readSheet(sheetId, t, signal);
    // A tab that suddenly reads as empty is more likely a mistake than a wish to clear the copy.
    const { database, diff, sent } = await matchTab(t.title, t.columns, sheet, copy && sheet.size > 0, tell, signal);
    const empty = !sheet.size && database.size > 0;
    const differences = diff.changed.length + diff.gone.length;
    await call('note', { tab: t.title, position: index, rows: database.size, copied: copy && !empty, differences }, signal);
    add({ name: t.title, rows: sheet.size, sent, differences, cells: firstCells(sheet, database, diff), ...(empty ? { empty } : {}) });
  }
  for (const [i, t] of before.tabs.filter((b) => !inSheet.some((s) => s.title === b.name)).entries()) {
    await call('note', { tab: t.name, position: tabs.length + i, rows: t.rows, copied: false, differences: t.rows }, signal);
    add({ name: t.name, rows: 0, sent: 0, differences: t.rows, cells: [], missing: true });
  }
  return results;
}
