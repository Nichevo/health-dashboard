// The dashboard's own database (Cloudflare D1, which is SQLite). Used by the
// front door in functions/api/data.
//
// For now it holds a faithful copy of the sheet: one record per sheet row,
// with the row's cells as a JSON list in column order, exactly as Google gives
// them (dates are day numbers). Blank rows aren't stored. Keeping the sheet's
// own shape means a copy can be compared cell by cell, and the app can later
// read either one with the same code. The app sends each row that changes in
// the sheet, and compares everything once a day.
//
// One record per row (not per cell) also keeps the full copy near the free
// plan's 100,000 rows written a day. That is why the big table has no second
// index: each index would count every row again.

import type { Usage } from './limits';

/** The parts of Cloudflare's D1 binding used here. */
export interface D1Meta { rows_read?: number; rows_written?: number; size_after?: number }
export interface D1Result<T = Record<string, unknown>> { results: T[]; meta: D1Meta }
export interface D1Statement {
  bind(...values: (string | number | null)[]): D1Statement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}
export interface D1 {
  prepare(sql: string): D1Statement;
  batch<T = Record<string, unknown>>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}

const SCHEMA = [
  // One line per tab: how many rows it has and how the last copy or check went.
  `CREATE TABLE IF NOT EXISTS tabs (
    name TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    row_count INTEGER NOT NULL,
    copied_at TEXT,
    checked_at TEXT,
    differences INTEGER NOT NULL
  ) WITHOUT ROWID`,
  // The data. row_no is the row's number in the sheet; day is the date the row is about, if it has one.
  `CREATE TABLE IF NOT EXISTS sheet_rows (
    tab TEXT NOT NULL,
    row_no INTEGER NOT NULL,
    day TEXT,
    cells TEXT NOT NULL,
    PRIMARY KEY (tab, row_no)
  ) WITHOUT ROWID`,
  // Single facts the server keeps for itself, such as how far a backup got (server/backup.ts).
  `CREATE TABLE IF NOT EXISTS facts (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`,
  // How much of the daily allowance this database has used, per UTC day.
  `CREATE TABLE IF NOT EXISTS usage (
    day TEXT PRIMARY KEY,
    rows_read INTEGER NOT NULL,
    rows_written INTEGER NOT NULL
  ) WITHOUT ROWID`,
  // What the daily comparison with the sheet found, one line per day: a JSON object with a Found (below) per tab.
  `CREATE TABLE IF NOT EXISTS checks (day TEXT PRIMARY KEY, tabs TEXT NOT NULL) WITHOUT ROWID`,
  // A line per save: which rows it was about. Devices ask what changed since the last line they have seen (server/changes.ts).
  // was: what the cells that changed held before, when the save knows. Rows that come from the sheet are written as they are, so those don't.
  `CREATE TABLE IF NOT EXISTS log (no INTEGER PRIMARY KEY, at TEXT NOT NULL, tab TEXT NOT NULL, rows TEXT NOT NULL, was TEXT)`,
  // Saves made in the last days and their answers, so that one that is sent twice isn't done twice (server/edit.ts).
  `CREATE TABLE IF NOT EXISTS edits (id TEXT PRIMARY KEY, at TEXT NOT NULL, answer TEXT NOT NULL) WITHOUT ROWID`,
  // The first version kept old rows here. Nothing uses them any more.
  `DROP TABLE IF EXISTS changes`,
];

/** Makes the tables that aren't there yet. Only needed when one is missing: see the front door. */
export const makeTables = (db: D1) => db.batch(SCHEMA.map((s) => db.prepare(s)));

/** Adds what some statements used to today's count, and returns the day's total. */
export async function addUse(db: D1, done: D1Result<unknown>[]): Promise<Usage> {
  const sum = (k: 'rows_read' | 'rows_written') => done.reduce((n, r) => n + (r.meta[k] ?? 0), 0);
  // The count's own row is one more read and one more write.
  const { results } = await db.prepare(
    `INSERT INTO usage (day, rows_read, rows_written) VALUES (?1, ?2, ?3)
     ON CONFLICT (day) DO UPDATE SET rows_read = rows_read + ?2, rows_written = rows_written + ?3
     RETURNING rows_read AS read, rows_written AS written`,
  ).bind(utcDay(), sum('rows_read') + 1, sum('rows_written') + 1).all<Usage>();
  return results[0];
}

/** Counting is a write, so it fails once the day's writes are used up. That mustn't stop a read. */
const countRead = (db: D1, done: D1Result<unknown>) => addUse(db, [done]).catch(() => undefined);

const utcDay = () => new Date().toISOString().slice(0, 10);

/** What this database has used so far today. Costs one row read. */
export async function usedToday(db: D1): Promise<Usage> {
  const { results } = await db.prepare(`SELECT rows_read AS read, rows_written AS written FROM usage WHERE day = ?1`).bind(utcDay()).all<Usage>();
  return results[0] ?? { read: 0, written: 0 };
}

export interface TabState {
  name: string;
  rows: number;
  copiedAt: string | null;
  checkedAt: string | null;
  /** Rows that differed from the sheet at the last copy or check. */
  differences: number;
}

/** What one UTC day used. */
export interface DayUsage extends Usage { day: string }

/** A cell the database had wrong: where it is, what the sheet said and what the database said. A blank is ''. */
export interface MissedCell {
  cell: string;
  /** The date the row is about, if it has one. */
  day: string | null;
  /** The column's heading. */
  column: string;
  sheet: string | number | boolean;
  database: string | number | boolean;
}

/** Rows of a tab that should have been right already but weren't, with a few examples. Null when that couldn't be told. */
export type Found = { missed: number; cells: MissedCell[] } | null;

/** What the app gets for the columns that the sheet works out itself, held against the sheet's own answers. */
export interface SumsFound {
  day: string;
  /** Cells compared. */
  cells: number;
  /** Cells you changed by hand in the sheet, which stay as they are. */
  own: number;
  /** Cells where the app gets something else. */
  other: number;
  /** A few of those. */
  examples: { tab: string; cell: string; day: string | null; column: string; sheet: string | number | boolean; app: string | number | boolean }[];
}

/** The last time that was compared, and the first day since when it was all the same. */
export interface SumsCheck extends SumsFound { since: string | null }

/** How one of your devices gets on with the database, while the sheet still leads. */
export interface DeviceFound {
  /** Made up by the device, to know it again. */
  id: string;
  /** "Android phone". */
  name: string;
  /** When its version of the app was made. */
  built: string;
  day: string;
  /** Rows it reads for the app, and how many of those it had to ask for: after the first time only what changed. */
  rows: number;
  asked: number;
  /** Rows that weren't what the sheet has, and a few of their cells. */
  other: number;
  examples: (MissedCell & { tab: string })[];
  /** Cells saved from this device so far, how many the app would have stored in another way than the sheet did, and a few of those. */
  entered: { cells: number; other: number; examples: { cell: string; typed: string | number | boolean; sheet: string | number | boolean; app: string | number | boolean }[] };
}

/** The last time a device looked, and the first day since when it read the same as the sheet has. */
export interface DeviceCheck extends DeviceFound { since: string | null }

/** One day's comparison with the sheet, all tabs together. */
export interface DayCheck { day: string; missed: number | null; cells: (MissedCell & { tab: string })[] }

export interface Overview {
  tabs: TabState[];
  /** Used so far today. */
  usage: Usage;
  /** The last 30 days with any use, newest first. */
  days: DayUsage[];
  bytes: number;
  /** Which sheet this is a copy of. Null when that was never noted. */
  sheet: string | null;
  /** The last 30 daily comparisons, newest first. */
  checks: DayCheck[];
  /** How the app's own sums did last time. Null when they were never compared. */
  sums: SumsCheck | null;
  /** Your devices, the last one to look first. */
  devices: DeviceCheck[];
}

/** One line of `facts` per device. */
const DEVICE = 'device ';
const isDevice = `name >= '${DEVICE}' AND name < 'device!'`;

export async function overview(db: D1): Promise<Overview> {
  const [tabs, used, facts, checks] = await db.batch([
    db.prepare(`SELECT name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences FROM tabs ORDER BY position, name`),
    db.prepare(`SELECT day, rows_read AS read, rows_written AS written FROM usage ORDER BY day DESC LIMIT 30`),
    db.prepare(`SELECT name, value FROM facts WHERE name IN ('sheet', 'sums') OR (${isDevice})`),
    db.prepare(`SELECT day, tabs FROM checks ORDER BY day DESC LIMIT 30`),
  ]);
  const days = used.results as unknown as DayUsage[];
  const today = days.find((d) => d.day === utcDay());
  const known = facts.results as { name: string; value: string }[];
  const fact = (name: string) => known.find((f) => f.name === name)?.value;
  return {
    tabs: tabs.results as unknown as TabState[],
    usage: { read: today?.read ?? 0, written: today?.written ?? 0 },
    days,
    bytes: tabs.meta.size_after ?? 0,
    sheet: fact('sheet') ?? null,
    checks: (checks.results as { day: string; tabs: string }[]).map((c) => together(c.day, JSON.parse(c.tabs) as Record<string, Found>)),
    sums: JSON.parse(fact('sums') ?? 'null') as SumsCheck | null,
    devices: known.filter((f) => f.name.startsWith(DEVICE)).map((f) => JSON.parse(f.value) as DeviceCheck).sort((a, b) => (a.day < b.day ? 1 : -1)),
  };
}

function together(day: string, tabs: Record<string, Found>): DayCheck {
  const told = Object.entries(tabs).flatMap(([tab, found]) => (found ? [{ tab, ...found }] : []));
  return { day, missed: told.length ? told.reduce((n, t) => n + t.missed, 0) : null, cells: told.flatMap((t) => t.cells.map((c) => ({ tab: t.tab, ...c }))) };
}

/**
 * A page of a tab's rows as JSON text: {"rows":[[row, [cells]], …],"more":…}.
 * The cells are already JSON, so they are passed on without being read, which
 * keeps the request inside the free plan's computing time. With `from` it's only
 * the first row, for its headings, and the rows about that day or a later one.
 */
export async function readRows(db: D1, tab: string, after: number, limit: number, from: string | null = null): Promise<string> {
  const got = await db.prepare(`SELECT row_no, cells FROM sheet_rows WHERE tab = ?1 AND row_no > ?2${from ? ' AND (day >= ?4 OR row_no = 1)' : ''} ORDER BY row_no LIMIT ?3`)
    .bind(tab, after, limit, ...(from ? [from] : [])).all<{ row_no: number; cells: string }>();
  await countRead(db, got);
  return `{"rows":[${got.results.map((r) => `[${r.row_no},${r.cells}]`).join(',')}],"more":${got.results.length === limit}}`;
}

/** Lines kept in the log: weeks of saves. A device that was away for longer reads everything again. */
const KEEP_LINES = 5_000;

/** A row to save: its number, the date it is about, and its cells. */
export type RowIn = [row: number, day: string | null, cells: (string | number | boolean)[]];

/** Writes rows and removes the ones in `gone`. A row that is already the same isn't written again. */
export function rowStatements(db: D1, tab: string, rows: RowIn[], gone: number[]): D1Statement[] {
  const work: D1Statement[] = [];
  if (rows.length) {
    work.push(db.prepare(
      `INSERT INTO sheet_rows (tab, row_no, day, cells)
       SELECT ?1, n.value ->> '$[0]', n.value ->> '$[1]', n.value -> '$[2]' FROM json_each(?2) AS n WHERE true
       ON CONFLICT (tab, row_no) DO UPDATE SET day = excluded.day, cells = excluded.cells
       WHERE cells <> excluded.cells OR day IS NOT excluded.day`,
    ).bind(tab, JSON.stringify(rows)));
  }
  if (gone.length) {
    work.push(db.prepare(`DELETE FROM sheet_rows WHERE tab = ?1 AND row_no IN (SELECT value FROM json_each(?2))`).bind(tab, JSON.stringify(gone)));
  }
  return work;
}

/** The next line of the log, or exactly line `no`: that fails when another save has taken it. */
export const logLine = (db: D1, tab: string, rows: number[], no: number | null = null): D1Statement =>
  db.prepare(`INSERT INTO log (no, at, tab, rows) VALUES (?1, ?2, ?3, ?4)`).bind(no, new Date().toISOString(), tab, JSON.stringify(rows));
export const trimLog = (db: D1): D1Statement => db.prepare(`DELETE FROM log WHERE no <= (SELECT MAX(no) FROM log) - ?1`).bind(KEEP_LINES);

/**
 * Saves rows of a tab as they are in the sheet, all or nothing.
 *
 * What a row held before isn't kept: these are copies of the sheet, which has
 * its own history. Formulas there change a few hundred rows a day, so keeping
 * every old version here would fill the free plan's storage in a few years.
 */
export async function saveRows(db: D1, tab: string, rows: RowIn[], gone: number[]): Promise<Usage> {
  return addUse(db, await db.batch([...rowStatements(db, tab, rows, gone), logLine(db, tab, [...rows.map((r) => r[0]), ...gone]), trimLog(db)]));
}

export interface TabNote {
  position: number;
  /** Rows the tab has here. The app has just read them all, so they aren't counted again, which would double the reads of every check. Only an app that hasn't updated yet leaves it out. */
  rows: number | null;
  copied: boolean;
  /** Rows that differ from the sheet now. */
  differences: number;
  /** Which sheet it was copied from. */
  sheet?: string;
  /** What the comparison found, and the day it was where the user is. */
  check?: { day: string; found: Found };
}

/** Notes that a tab was copied or checked just now, and how that went. */
export async function noteTab(db: D1, tab: string, n: TabNote): Promise<TabState> {
  const at = new Date().toISOString();
  const work = [db.prepare(
    `INSERT INTO tabs (name, position, row_count, copied_at, checked_at, differences)
     VALUES (?1, ?2, COALESCE(?3, (SELECT COUNT(*) FROM sheet_rows WHERE tab = ?1)), ?4, ?5, ?6)
     ON CONFLICT (name) DO UPDATE SET position = excluded.position, row_count = excluded.row_count,
       copied_at = COALESCE(excluded.copied_at, copied_at), checked_at = excluded.checked_at, differences = excluded.differences
     RETURNING name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences`,
  ).bind(tab, n.position, n.rows, n.copied ? at : null, at, n.differences)];
  if (n.sheet) {
    work.push(db.prepare(`INSERT INTO facts (name, value) VALUES ('sheet', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value WHERE value <> excluded.value`).bind(n.sheet));
  }
  const looked: D1Result<{ tabs: string }>[] = [];
  if (n.check) {
    const { day, found } = n.check;
    const had = await db.prepare(`SELECT tabs FROM checks WHERE day = ?1`).bind(day).all<{ tabs: string }>();
    looked.push(had);
    const tabs = JSON.parse(had.results[0]?.tabs ?? '{}') as Record<string, Found>;
    // The day's worst counts, so a second comparison (or the same request sent twice) changes nothing.
    if (!(tab in tabs) || (tabs[tab]?.missed ?? -1) < (found?.missed ?? -1)) {
      tabs[tab] = found;
      work.push(db.prepare(`INSERT INTO checks (day, tabs) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET tabs = excluded.tabs`).bind(day, JSON.stringify(tabs)));
    }
  }
  const done = await db.batch(work);
  await addUse(db, [...looked, ...done]);
  return done[0].results[0] as unknown as TabState;
}

/** Notes how the app's own sums compared with the sheet's today. */
export async function noteSums(db: D1, found: SumsFound): Promise<SumsCheck> {
  const had = await db.prepare(`SELECT value FROM facts WHERE name = 'sums'`).bind().all<{ value: string }>();
  const before = JSON.parse(had.results[0]?.value ?? 'null') as SumsCheck | null;
  const now: SumsCheck = { ...found, since: found.other ? null : before?.since ?? found.day };
  const done = await db.prepare(`INSERT INTO facts (name, value) VALUES ('sums', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(now)).all();
  await addUse(db, [had, done]);
  return now;
}

/** A device that hasn't looked for this long isn't used any more (days). */
const GONE_AFTER = 60;

/** Notes how a device got on today, and forgets the ones that aren't used any more. */
export async function noteDevice(db: D1, found: DeviceFound): Promise<DeviceCheck> {
  const name = DEVICE + found.id;
  const had = await db.prepare(`SELECT value FROM facts WHERE name = ?1`).bind(name).all<{ value: string }>();
  const before = JSON.parse(had.results[0]?.value ?? 'null') as DeviceCheck | null;
  const now: DeviceCheck = { ...found, since: found.other ? null : before?.since ?? found.day };
  const old = new Date(Date.parse(found.day) - GONE_AFTER * 86_400_000).toISOString().slice(0, 10);
  const done = await db.batch([
    db.prepare(`INSERT INTO facts (name, value) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(name, JSON.stringify(now)),
    db.prepare(`DELETE FROM facts WHERE ${isDevice} AND value ->> '$.day' < ?1`).bind(old),
  ]);
  await addUse(db, [had, ...done]);
  return now;
}

/** Notes that a backup is being put back into a tab: until the next copy it isn't what the sheet was, and that is no fault. */
export async function noteRestore(db: D1, tab: string): Promise<void> {
  await addUse(db, [await db.prepare(`UPDATE tabs SET copied_at = NULL WHERE name = ?1`).bind(tab).all()]);
}
