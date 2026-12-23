// The dashboard's own database (Cloudflare D1, which is SQLite). Used by the
// front door in functions/api/data.
//
// For now it holds a faithful copy of the sheet: one record per sheet row,
// with the row's cells as a JSON list in column order, exactly as Google gives
// them (dates are day numbers). Blank rows aren't stored. Keeping the sheet's
// own shape means a copy can be compared cell by cell, and the app can later
// read either one with the same code.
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

export interface Overview {
  tabs: TabState[];
  /** Used so far today. */
  usage: Usage;
  /** The last 30 days with any use, newest first. */
  days: DayUsage[];
  bytes: number;
}

export async function overview(db: D1): Promise<Overview> {
  const [tabs, used] = await db.batch([
    db.prepare(`SELECT name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences FROM tabs ORDER BY position, name`),
    db.prepare(`SELECT day, rows_read AS read, rows_written AS written FROM usage ORDER BY day DESC LIMIT 30`),
  ]);
  const days = used.results as unknown as DayUsage[];
  const today = days.find((d) => d.day === utcDay());
  return {
    tabs: tabs.results as unknown as TabState[],
    usage: { read: today?.read ?? 0, written: today?.written ?? 0 },
    days,
    bytes: tabs.meta.size_after ?? 0,
  };
}

/**
 * A page of a tab's rows as JSON text: {"rows":[[row, [cells]], …],"more":…}.
 * The cells are already JSON, so they are passed on without being read, which
 * keeps the request inside the free plan's computing time.
 */
export async function readRows(db: D1, tab: string, after: number, limit: number): Promise<string> {
  const got = await db.prepare(`SELECT row_no, cells FROM sheet_rows WHERE tab = ?1 AND row_no > ?2 ORDER BY row_no LIMIT ?3`)
    .bind(tab, after, limit).all<{ row_no: number; cells: string }>();
  await countRead(db, got);
  return `{"rows":[${got.results.map((r) => `[${r.row_no},${r.cells}]`).join(',')}],"more":${got.results.length === limit}}`;
}

/** A row to save: its number, the date it is about, and its cells. */
export type RowIn = [row: number, day: string | null, cells: (string | number | boolean)[]];

/**
 * Saves rows and removes the ones in `gone`, all or nothing. A row that is
 * already the same isn't written again.
 *
 * What a row held before isn't kept: these are copies of the sheet, which has
 * its own history. Formulas there change a few hundred rows a day, so keeping
 * every old version here would fill the free plan's storage in a few years.
 */
export async function saveRows(db: D1, tab: string, rows: RowIn[], gone: number[]): Promise<Usage> {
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
  return addUse(db, await db.batch(work));
}

/**
 * Notes that a tab was copied or checked just now: how many rows it has and how
 * many of them still differ. The app has just read them all, so they aren't
 * counted here again, which would double the reads of every check. Only an app
 * that hasn't updated yet leaves the number out.
 */
export async function noteTab(db: D1, tab: string, position: number, rows: number | null, copied: boolean, differences: number): Promise<TabState> {
  const at = new Date().toISOString();
  const got = await db.prepare(
    `INSERT INTO tabs (name, position, row_count, copied_at, checked_at, differences)
     VALUES (?1, ?2, COALESCE(?3, (SELECT COUNT(*) FROM sheet_rows WHERE tab = ?1)), ?4, ?5, ?6)
     ON CONFLICT (name) DO UPDATE SET position = excluded.position, row_count = excluded.row_count,
       copied_at = COALESCE(excluded.copied_at, copied_at), checked_at = excluded.checked_at, differences = excluded.differences
     RETURNING name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences`,
  ).bind(tab, position, rows, copied ? at : null, at, differences).all<TabState>();
  await addUse(db, [got]);
  return got.results[0];
}
