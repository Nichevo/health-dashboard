// The dashboard's own database, reached through functions/api/data. For now it
// holds a copy of the sheet, which stays the master: this copies every tab
// across and compares the two cell by cell. (databaseSync.ts keeps it level in
// between, and decides when to compare.)
//
// A copy only sends rows that differ from what the database already has, so
// running it again is cheap, and one that was cut short carries on from where
// it stopped. A check reads each row of the database once.

import { CantReach, NeedsSignIn, noteLogin } from '../google/auth';
import { batchGet, sheetSizes, tab as quoted } from '../google/sheets';
import { columnLetter } from './headers';
import { rowDate, todayIso, type IsoDate } from './dates';
import { databaseLeads, heard } from './leads';
import type { Backups } from '../../server/backup';
import type { Found, TabNote, TabState } from '../../server/database';
import type { Leads } from '../../server/leads';
import type { Overview as Tables } from '../../server/overview';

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
export class LoginEnded extends NeedsSignIn {
  constructor() { super('Your dashboard login has run out.'); }
}

/** The day's free allowance is used up, or the share of it that copies and checks may use (server/limits.ts). */
export class AllowanceUsed extends CantReach {
  constructor() { super(`Today's free allowance is used up. It starts again at ${resetTime()}.`); }
}

/** No connection, or no proper answer: to the app it's as if the request itself failed. */
export class NoAnswer extends TypeError {}

/** The database won't do what was asked, and says why. */
export class Refused extends Error {}

/** What was read from the sheet has waited too long to be sent, so it has to be read again. */
export class TooOld extends Error {
  constructor() { super('This took too long. Try again.'); }
}

/** When the free allowance starts again: midnight UTC. */
export const allowanceResets = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
/** The same as a local time, e.g. "1:00 pm". */
export const resetTime = () => allowanceResets().toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit', hour12: true });

/** How long a request may take, and the waits before it's tried again. */
interface Patience { ms: number; waits: number[] }
const PATIENCE: Patience = { ms: 45_000, waits: [1_000, 4_000] };
/** Less of both for what you wait for yourself. */
const LESS: Record<string, Patience> = { leads: { ms: 5_000, waits: [] }, changes: { ms: 20_000, waits: [700, 2_000] }, edit: { ms: 20_000, waits: [700, 2_000] } };

/**
 * One request to the front door. Every action can safely be sent twice, so
 * passing problems are tried again. With `until` (ms) it isn't sent after that
 * time: a phone that slept half way must not put this morning's values back.
 */
export async function call<T>(action: string, body: unknown = {}, signal?: AbortSignal, until = Infinity): Promise<T> {
  type Answer = { error?: string; message?: string; leads?: Leads } & T;
  const text = JSON.stringify(body);
  const { ms, waits } = LESS[action] ?? PATIENCE;
  for (let i = 0; ; i++) {
    signal?.throwIfAborted();
    if (Date.now() > until) throw new TooOld();
    let res: Response | null = null;
    let answer: Answer | null = null;
    try {
      const got = await fetch(`/api/data/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { 'x-hd': '1', 'content-type': 'application/json' },
        body: text,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms),
      });
      // Read to the end before it counts as an answer: a connection lost half way is no answer.
      const all = await got.text();
      try { answer = JSON.parse(all) as Answer; } catch { /* a web page, not one of our answers */ }
      res = got;
    } catch {
      signal?.throwIfAborted();
    }
    // Access answers with a redirect to its login page, which a request can't follow.
    if (res && (res.status === 0 || res.type === 'opaqueredirect')) {
      noteLogin(false, databaseLeads());
      throw new LoginEnded();
    }
    if (res?.ok && answer) {
      noteLogin(true);
      return answer;
    }
    // No server function here at all (local development), or no database connected to it.
    if (res && (res.status === 501 || res.status === 404 || res.status === 405 || (res.ok && !answer))) throw new NotSetUp();
    if (answer?.error === 'allowance') throw new AllowanceUsed();
    if (answer?.error === 'leads') { heard(answer.leads); throw new Refused('Your sheet and your own database have changed places. Try again.'); }
    const passing = !res || res.status === 429 || res.status >= 500;
    if (!passing || i >= waits.length) {
      if (!res) throw new NoAnswer('Can\'t reach the database. Check your connection.');
      const why = answer?.message ?? `The database didn't answer properly (${res.status}). Try again in a minute.`;
      throw passing ? new NoAnswer(why) : new Refused(why);
    }
    await new Promise((r) => setTimeout(r, waits[i]));
  }
}

export const readOverview = (signal?: AbortSignal) => call<Overview>('overview', {}, signal);

let turn: Promise<unknown> = Promise.resolve();
/**
 * One thing at a time: rows read from the sheet reach the database before the
 * next are read, so older values can't land on top of newer ones.
 */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work);
  turn = mine.catch(() => {});
  return mine;
}

/** Splits a list into parts: each up to this size, and up to this many things. */
export function inPacks<T>(list: Iterable<T>, sizeOf: (x: T) => number, most: number, count = Infinity): T[][] {
  const out: T[][] = [];
  let size = Infinity;
  for (const x of list) {
    const more = sizeOf(x);
    if (size + more > most || out[out.length - 1].length >= count) { out.push([]); size = 0; }
    out[out.length - 1].push(x);
    size += more;
  }
  return out;
}

/** How long rows read from the sheet may still be sent. The longest tab takes about a minute. */
export const FRESH_MS = 5 * 60_000;

// ---------- comparing ----------

/** A row as it is stored: no blank cells at the end, and blanks in between as ''. */
export function tidyRow(cells: readonly unknown[] | undefined): Row {
  const row = (cells ?? []).map((c) => (typeof c === 'string' || typeof c === 'number' || typeof c === 'boolean' ? c : ''));
  while (row.length && row[row.length - 1] === '') row.pop();
  return row;
}

/** Rows in a list, row 1 first, by their numbers. They're copies, to do with as you like. */
export const byNumber = (rows: unknown[][]): Rows => new Map(rows.flatMap((r, i) => { const row = tidyRow(r); return row.length ? [[i + 1, row]] : []; }));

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
const FIRST_ROWS = 200;
const MAX_ROWS = 2_000;

/** Tabs to copy: all of them, except ones named with a leading underscore (sync tests and the like). */
export const tabsToCopy = (all: SheetTab[]) => all.filter((t) => t.rows > 0 && t.columns > 0 && !t.title.startsWith('_'));

/** The tabs in the database that are yours, so without the one the app keeps for itself (appTab.ts). */
export const yourTabs = <T extends { name: string }>(tabs: T[]) => tabs.filter((t) => !t.name.startsWith('_'));

/** The sheet's tabs that no copy has finished yet, in the sheet's order. */
export async function stillToCopy(sheetId: string, tabs: TabState[]): Promise<string[]> {
  return tabsToCopy(await sheetSizes(sheetId)).map((t) => t.title).filter((name) => !tabs.some((t) => t.name === name && t.copiedAt));
}

/** Tabs up to this many cells together are read in one request. */
const TOGETHER_CELLS = 150_000;

/** Puts small tabs that follow each other together, so going through the sheet takes few of the requests a minute that Google allows. */
export const inGroups = (tabs: SheetTab[]): SheetTab[][] => inPacks(tabs, (t) => t.rows * t.columns, TOGETHER_CELLS);

/** What the sheet has in some tabs: several in one request, or a long one a page at a time. */
export async function readSheet(sheetId: string, tabs: SheetTab[], signal?: AbortSignal): Promise<Map<string, Rows>> {
  const out = new Map(tabs.map((t): [string, Rows] => [t.title, new Map()]));
  const pages = tabs.flatMap((t) => Array.from({ length: Math.ceil(t.rows / SHEET_PAGE) }, (_, i) => ({ t, from: i * SHEET_PAGE + 1 })));
  for (const asked of tabs.length > 1 ? [pages] : pages.map((p) => [p])) {
    signal?.throwIfAborted();
    const got = await batchGet(sheetId, asked.map(({ t, from }) => `${quoted(t.title)}!A${from}:${columnLetter(t.columns - 1)}${Math.min(t.rows, from + SHEET_PAGE - 1)}`));
    asked.forEach(({ t, from }, k) => (got[k]?.values ?? []).forEach((cells, i) => {
      const row = tidyRow(cells);
      if (row.length) out.get(t.title)!.set(from + i, row);
    }));
  }
  return out;
}

interface Reading {
  /** How wide the tab is. Without it, the first few rows tell. */
  columns?: number;
  signal?: AbortSignal;
  /** Only the rows after this one. */
  after?: number;
  /** Only the first row and those about this day or a later one. */
  from?: IsoDate;
  /** To show your data, not to copy or check it. */
  everyday?: boolean;
}

/** A tab's rows in the database. */
export async function readDatabase(name: string, { columns, signal, after = 0, from, everyday }: Reading = {}): Promise<Rows> {
  const out: Rows = new Map();
  let wide = columns ?? READ_CELLS / FIRST_ROWS;
  for (;;) {
    const limit = Math.max(50, Math.min(MAX_ROWS, Math.floor(READ_CELLS / wide)));
    const { rows, more } = await call<{ rows: [number, Row][]; more: boolean }>('read', { tab: name, after, limit, from, everyday }, signal);
    for (const [n, cells] of rows) out.set(n, cells);
    if (!more) return out;
    after = rows[rows.length - 1][0];
    wide = columns ?? Math.max(...rows.map(([, cells]) => cells.length));
  }
}

// ---------- copying and checking ----------

/** Characters sent to the database at a time: about 3 ms of computing, where the free plan allows 10 ms per request. */
const SEND_CHARS = 100_000;
const SEND_ROWS = 500;

/** Splits rows into requests. */
export const batches = (sheet: Rows, numbers: number[]): [number, string | null, Row][][] =>
  inPacks(numbers.map((n): [number, string | null, Row] => [n, rowDate(sheet.get(n)!), sheet.get(n)!]), ([, , row]) => JSON.stringify(row).length + 24, SEND_CHARS, SEND_ROWS);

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

export interface Step { tab: string; index: number; of: number; doing: 'reading' | 'copying' | 'checking' | 'looking'; part?: number }

type Tell = (doing: Step['doing'], part?: number) => void;

interface Sending {
  signal?: AbortSignal;
  /** Not sent after this time (ms). */
  until?: number;
  /** Gets the share done. */
  tell?: Tell;
  /** Which of the two leads, for rows that may be saved either way. Without it they come from the sheet, and are refused once the database leads. */
  leads?: Leads;
}

/** Sends the rows of a tab that differ, and removes the ones that are gone. */
export async function sendRows(name: string, want: Rows, { changed, gone }: Diff, { signal, until, tell, leads }: Sending = {}): Promise<void> {
  const total = changed.length + gone.length;
  let sent = 0;
  const save = async (part: { rows: unknown[] } | { gone: number[] }, n: number) => {
    await call('save', { tab: name, ...part, leads }, signal, until);
    tell?.('copying', (sent += n) / total);
  };
  for (const rows of batches(want, changed)) await save({ rows }, rows.length);
  for (let i = 0; i < gone.length; i += SEND_ROWS) await save({ gone: gone.slice(i, i + SEND_ROWS) }, Math.min(SEND_ROWS, gone.length - i));
}

export interface Match { database: Rows; diff: Diff; sent: number }

/** Sends what differs between the rows a tab should have and those it has, and reads that back to compare again. */
export async function bringAcross(name: string, columns: number, want: Rows, have: Rows, diff: Diff, o: Sending): Promise<Match> {
  const rows = [...diff.changed, ...diff.gone];
  if (!rows.length) return { database: have, diff, sent: 0 };
  o.tell?.('copying', 0);
  await sendRows(name, want, diff, o);
  o.tell?.('checking');
  // The rows above the first change were compared a moment ago and haven't been touched since.
  const first = rows.reduce((a, b) => Math.min(a, b));
  const database = new Map([...[...have].filter(([n]) => n < first), ...(await readDatabase(name, { columns, signal: o.signal, after: first - 1 }))]);
  return { database, diff: diffRows(want, database), sent: rows.length };
}

/** A tab as both sides have it, before anything is copied. */
export interface Compared { name: string; sheet: Rows; database: Rows; diff: Diff; /** When it was last copied. */ copiedAt: string | null }

interface Options {
  copy: boolean;
  /** Leaves out a tab, by how it stood at the last copy. */
  skip?: (last: TabState | undefined) => boolean;
  /** What the database should have had right already. Only asked when copying. */
  judge?: (c: Compared) => Found;
  /** What a tab has in the sheet. */
  onRead?: (name: string, sheet: Rows) => void;
  /** A tab's rows, as they were in the sheet at this time (ms), are in the database. */
  onCopied?: (name: string, at: number) => Promise<void>;
  onStep?: (s: Step) => void;
  onResult?: (r: TabResult) => void;
  signal?: AbortSignal;
}

/**
 * Goes through every tab. With `copy` it brings the database up to date with
 * the sheet and then reads it back to compare; without, it only compares.
 * Throws AllowanceUsed when the rest has to wait for another day.
 */
export async function run(sheetId: string, { copy, skip, judge, onRead, onCopied, onStep, onResult, signal }: Options): Promise<TabResult[]> {
  const before = await readOverview(signal);
  const inSheet = await sheetSizes(sheetId);
  const tabs = tabsToCopy(inSheet);
  const last = new Map(before.tabs.map((t) => [t.name, t]));
  const results: TabResult[] = [];
  const add = (r: TabResult) => { results.push(r); onResult?.(r); };
  const note = (tab: string, n: TabNote) => call('note', { tab, ...n }, signal);

  const match = async (group: SheetTab[]) => {
    const tell = (t: SheetTab, ...now: Parameters<Tell>) => onStep?.({ tab: t.title, index: tabs.indexOf(t), of: tabs.length, doing: now[0], part: now[1] });
    // The database first: something that changes between the two then shows as newer in the sheet, and is copied.
    const had = new Map<string, Rows>();
    for (const t of group) {
      tell(t, 'reading');
      had.set(t.title, await readDatabase(t.title, { columns: t.columns, signal }));
    }
    const at = Date.now();
    const sheets = await readSheet(sheetId, group, signal);
    for (const t of group) {
      const name = t.title;
      const sheet = sheets.get(name)!;
      onRead?.(name, sheet);
      let now: Match = { database: had.get(name)!, diff: diffRows(sheet, had.get(name)!), sent: 0 };
      // A tab that suddenly reads as empty is more likely a mistake than a wish to clear the copy.
      const empty = !sheet.size && now.database.size > 0;
      const copied = copy && !empty;
      const differences = () => now.diff.changed.length + now.diff.gone.length;
      const noteNow = (done: boolean, found?: Found) => note(name, {
        position: tabs.indexOf(t), rows: now.database.size, copied: done, differences: differences(),
        ...(done ? { sheet: sheetId } : {}), ...(found === undefined ? {} : { check: { day: todayIso(), found } }),
      });
      let found: Found | undefined;
      if (copied) {
        found = judge?.({ name, sheet, ...now, copiedAt: last.get(name)?.copiedAt ?? null });
        // Noted before it is put right: when this is cut short, the next try can't tell any more.
        if (found?.missed) await noteNow(false, found);
        now = await bringAcross(name, t.columns, sheet, now.database, now.diff, { signal, until: at + FRESH_MS, tell: (...a) => tell(t, ...a) });
        await onCopied?.(name, at);
      }
      await noteNow(copied, found);
      add({ name, rows: sheet.size, sent: now.sent, differences: differences(), cells: firstCells(sheet, now.database, now.diff), ...(empty ? { empty } : {}) });
    }
  };

  for (const group of inGroups(tabs.filter((t) => !skip?.(last.get(t.title))))) {
    let left = group;
    for (let again = 0; left.length; again++) {
      await inTurn(() => match(left)).catch((e) => { if (!(e instanceof TooOld) || again > 2) throw e; });
      left = left.filter((t) => !results.some((r) => r.name === t.title));
    }
  }
  for (const [i, t] of yourTabs(before.tabs).filter((b) => !inSheet.some((s) => s.title === b.name)).entries()) {
    await note(t.name, { position: tabs.length + i, rows: t.rows, copied: false, differences: t.rows });
    add({ name: t.name, rows: 0, sent: 0, differences: t.rows, cells: [], missing: true });
  }
  return results;
}
