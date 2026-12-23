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
  // What a row held before it was changed or removed. New rows aren't noted.
  `CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    source TEXT NOT NULL,
    tab TEXT NOT NULL,
    row_no INTEGER NOT NULL,
    was TEXT NOT NULL,
    became TEXT
  )`,
  // How much of the daily allowance this database has used, per UTC day.
  `CREATE TABLE IF NOT EXISTS usage (
    day TEXT PRIMARY KEY,
    rows_read INTEGER NOT NULL,
    rows_written INTEGER NOT NULL
  ) WITHOUT ROWID`,
];

let ready = false;

/** Makes the tables the first time this copy of the server is used. */
export async function ensureTables(db: D1): Promise<void> {
  if (ready) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready = true;
}

/** Today's use of the free allowance, by this database only. */
export interface Usage { read: number; written: number }

/** Adds what some statements used to today's count, and returns the day's total. */
async function count(db: D1, done: D1Result<unknown>[]): Promise<Usage> {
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
const countRead = (db: D1, done: D1Result<unknown>) => count(db, [done]).catch(() => undefined);

const utcDay = () => new Date().toISOString().slice(0, 10);

export interface TabState {
  name: string;
  rows: number;
  copiedAt: string | null;
  checkedAt: string | null;
  /** Rows that differed from the sheet at the last copy or check. */
  differences: number;
}

export async function overview(db: D1): Promise<{ tabs: TabState[]; usage: Usage; bytes: number }> {
  const [tabs, used] = await db.batch([
    db.prepare(`SELECT name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences FROM tabs ORDER BY position, name`),
    db.prepare(`SELECT rows_read AS read, rows_written AS written FROM usage WHERE day = ?1`).bind(utcDay()),
  ]);
  return {
    tabs: tabs.results as unknown as TabState[],
    usage: (used.results[0] as unknown as Usage | undefined) ?? { read: 0, written: 0 },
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
 * already the same isn't written again. What a changed or removed row held
 * before is kept in the changes table.
 *
 * CROSS JOIN makes SQLite look up each sent row by its key. Left to choose, it
 * goes through the whole tab once per sent row, which is slow and uses up the
 * day's free reads.
 */
export async function saveRows(db: D1, source: string, tab: string, rows: RowIn[], gone: number[]): Promise<Usage> {
  const at = new Date().toISOString();
  const work: D1Statement[] = [];
  if (rows.length) {
    const json = JSON.stringify(rows);
    work.push(
      db.prepare(
        `INSERT INTO changes (at, source, tab, row_no, was, became)
         SELECT ?1, ?2, r.tab, r.row_no, r.cells, n.value -> '$[2]'
         FROM json_each(?4) AS n CROSS JOIN sheet_rows AS r ON r.tab = ?3 AND r.row_no = n.value ->> '$[0]'
         WHERE r.cells <> n.value -> '$[2]'`,
      ).bind(at, source, tab, json),
      db.prepare(
        `INSERT INTO sheet_rows (tab, row_no, day, cells)
         SELECT ?1, n.value ->> '$[0]', n.value ->> '$[1]', n.value -> '$[2]' FROM json_each(?2) AS n WHERE true
         ON CONFLICT (tab, row_no) DO UPDATE SET day = excluded.day, cells = excluded.cells
         WHERE cells <> excluded.cells OR day IS NOT excluded.day`,
      ).bind(tab, json),
    );
  }
  if (gone.length) {
    const json = JSON.stringify(gone);
    work.push(
      db.prepare(
        `INSERT INTO changes (at, source, tab, row_no, was, became)
         SELECT ?1, ?2, r.tab, r.row_no, r.cells, NULL
         FROM json_each(?4) AS n CROSS JOIN sheet_rows AS r ON r.tab = ?3 AND r.row_no = n.value`,
      ).bind(at, source, tab, json),
      db.prepare(`DELETE FROM sheet_rows WHERE tab = ?1 AND row_no IN (SELECT value FROM json_each(?2))`).bind(tab, json),
    );
  }
  return count(db, await db.batch(work));
}

/** Notes that a tab was copied or checked just now, and how many of its rows still differ. */
export async function noteTab(db: D1, tab: string, position: number, copied: boolean, differences: number): Promise<TabState> {
  const at = new Date().toISOString();
  const got = await db.prepare(
    `INSERT INTO tabs (name, position, row_count, copied_at, checked_at, differences)
     VALUES (?1, ?2, (SELECT COUNT(*) FROM sheet_rows WHERE tab = ?1), ?3, ?4, ?5)
     ON CONFLICT (name) DO UPDATE SET position = excluded.position, row_count = excluded.row_count,
       copied_at = COALESCE(excluded.copied_at, copied_at), checked_at = excluded.checked_at, differences = excluded.differences
     RETURNING name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences`,
  ).bind(tab, position, copied ? at : null, at, differences).all<TabState>();
  await count(db, [got]);
  return got.results[0];
}
