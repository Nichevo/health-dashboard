// Saves what you enter straight into the database, for when that leads: cells
// of a row, new rows below the last one, and new tabs. Everything in one save
// goes in, or nothing does.
//
// Two devices can save at the same moment, and an answer can get lost on its way
// back. So:
// - A save looks at its rows first, then writes them together with the next line
//   of the log, by number. When another save took that number in between,
//   nothing is written and it looks again.
// - Each save has an id, which is kept for a while. The same save once more
//   isn't written twice: it gets the answer of the first time.
//
// healthsync saves this way as well, also while the sheet still leads
// (server/feed.ts). A save says which of the two it goes by.

import { rowDate } from '../src/data/dates';
import { addUse, isTaken, logLine, rowStatements, trimLog, type D1, type D1Result, type D1Statement, type RowIn, type Was } from './database';
import { OtherLeads, askLeads, leadsFrom, type Leads } from './leads';

type Cell = string | number | boolean;
/** What goes in some cells next to each other. null leaves a cell as it is. */
export type CellsIn = (Cell | null)[];

export type Edit =
  /** Cells of one row, from a column on (0 is the first). */
  | { do: 'set'; tab: string; row: number; first: number; cells: CellsIn }
  /** Rows below the last one that has something in it. With `last` only the columns from `first` to that one count: another table stands beside these. */
  | { do: 'add'; tab: string; first: number; last?: number; rows: CellsIn[] }
  | { do: 'tab'; tab: string };

/** The number of the first new row, for each time rows were added. */
export interface Edited { added: number[] }

/** The save can't be done as it was asked, such as in a tab that isn't there. */
export class CannotEdit extends Error {}

/** How often a save looks again when others keep getting in between. */
const TRIES = 5;
/** Ids are kept this long: a lost answer is asked for again within seconds. */
const KEEP_IDS_MS = 2 * 86_400_000;

/** A row as it's stored: no blank cells at the end. */
const tidy = (cells: Cell[]) => { while (cells.length && cells[cells.length - 1] === '') cells.pop(); return cells; };

function put(row: Cell[], first: number, cells: CellsIn): Cell[] {
  const out = [...row];
  cells.forEach((v, i) => {
    if (v === null) return;
    while (out.length <= first + i) out.push('');
    out[first + i] = v;
  });
  return tidy(out);
}

/** The cells that aren't the same any more, with what they held. */
const changes = (before: Cell[], after: Cell[]) => Array.from({ length: Math.max(before.length, after.length) }, (_, i): [number, Cell] => [i, before[i] ?? '']).filter(([i, v]) => v !== (after[i] ?? ''));

/** The last row of a tab with something in it, or in some of its columns: that takes looking through the whole tab. */
const lastRow = (db: D1, e: Extract<Edit, { do: 'add' }>): D1Statement => (e.last == null
  ? db.prepare(`SELECT row_no FROM sheet_rows WHERE tab = ?1 ORDER BY row_no DESC LIMIT 1`).bind(e.tab)
  : db.prepare(`SELECT MAX(row_no) AS row_no FROM sheet_rows AS s WHERE tab = ?1 AND EXISTS (SELECT 1 FROM json_each(s.cells) WHERE key BETWEEN ?2 AND ?3 AND value <> '')`).bind(e.tab, e.first, e.last));

async function tryOnce(db: D1, id: string, edits: Edit[], by: Leads): Promise<Edited> {
  const adds = edits.filter((e): e is Extract<Edit, { do: 'add' }> => e.do === 'add');
  const [lead, before, newest, tabs, ...lasts] = await db.batch([
    askLeads(db),
    db.prepare(`SELECT answer FROM edits WHERE id = ?1`).bind(id),
    db.prepare(`SELECT no FROM log ORDER BY no DESC LIMIT 1`),
    db.prepare(`SELECT name FROM tabs`),
    ...adds.map((e) => lastRow(db, e)),
  ]);
  const leads = leadsFrom(lead.results);
  if (leads !== by) throw new OtherLeads(leads);
  if (before.results[0]) return JSON.parse(String(before.results[0].answer)) as Edited;

  const known = new Set(tabs.results.map((t) => String(t.name)));
  const made: string[] = [];
  const last = new Map(adds.map((e, i) => [e, Number(lasts[i].results[0]?.row_no ?? 0)]));
  // Rows by tab: the ones to look at first, then what they hold and what they get.
  const wanted = new Map<string, Set<number>>();
  for (const e of edits) {
    if (e.do === 'tab') { if (!known.has(e.tab)) { known.add(e.tab); made.push(e.tab); } continue; }
    if (!known.has(e.tab)) throw new CannotEdit(`There is no tab “${e.tab}”.`);
    const mine = wanted.get(e.tab) ?? new Set<number>();
    wanted.set(e.tab, mine);
    if (e.do === 'set') mine.add(e.row);
    // Beside another table the new rows can have something in them already.
    else if (e.last != null) e.rows.forEach((_, i) => mine.add(last.get(e)! + 1 + i));
  }
  const got: D1Result[] = wanted.size ? await db.batch([...wanted].map(([tab, rows]) => db.prepare(
    `SELECT row_no, cells FROM sheet_rows WHERE tab = ?1 AND row_no IN (SELECT value FROM json_each(?2))`,
  ).bind(tab, JSON.stringify([...rows])))) : [];
  const had = new Map([...wanted.keys()].map((tab, i) => [tab, new Map(got[i].results.map((r) => [Number(r.row_no), JSON.parse(String(r.cells)) as Cell[]]))]));

  const now = new Map([...wanted.keys()].map((tab) => [tab, new Map<number, Cell[]>()]));
  const holds = (tab: string, row: number): Cell[] => now.get(tab)!.get(row) ?? had.get(tab)!.get(row) ?? [];
  const added: number[] = [];
  for (const e of edits) {
    if (e.do === 'set') now.get(e.tab)!.set(e.row, put(holds(e.tab, e.row), e.first, e.cells));
    if (e.do !== 'add') continue;
    // Also below the rows that this same save has put something in.
    const from = Math.max(last.get(e)!, ...[...now.get(e.tab)!].filter(([, cells]) => (e.last == null ? cells.length : cells.slice(e.first, e.last + 1).some((v) => v !== ''))).map(([row]) => row)) + 1;
    added.push(from);
    e.rows.forEach((cells, i) => now.get(e.tab)!.set(from + i, put(holds(e.tab, from + i), e.first, cells)));
  }

  const at = new Date();
  const work: D1Statement[] = [];
  let no = Number(newest.results[0]?.no ?? 0);
  for (const tab of made) work.push(db.prepare(`INSERT INTO tabs (name, position, row_count, differences) VALUES (?1, (SELECT COALESCE(MAX(position), -1) + 1 FROM tabs), 0, 0)`).bind(tab), logLine(db, tab, [], ++no));
  for (const [tab, rows] of now) {
    const stored = had.get(tab)!;
    const changed: RowIn[] = [];
    const gone: number[] = [];
    const was: Was = {};
    let more = 0;
    for (const [row, cells] of rows) {
      const before = stored.get(row);
      const others = changes(before ?? [], cells);
      if (!others.length) continue;
      if (cells.length) changed.push([row, rowDate(cells), cells]);
      else gone.push(row);
      was[row] = before ? others : null;
      more += cells.length ? (before ? 0 : 1) : -1;
    }
    if (!changed.length && !gone.length) continue;
    work.push(...rowStatements(db, tab, changed, gone), logLine(db, tab, [...changed.map((r) => r[0]), ...gone], ++no, was));
    if (more) work.push(db.prepare(`UPDATE tabs SET row_count = row_count + ?2 WHERE name = ?1`).bind(tab, more));
  }
  const answer: Edited = { added };
  if (!work.length) return answer;
  const done = await db.batch([
    ...work,
    trimLog(db),
    db.prepare(`INSERT INTO edits (id, at, answer) VALUES (?1, ?2, ?3)`).bind(id, at.toISOString(), JSON.stringify(answer)),
    db.prepare(`DELETE FROM edits WHERE at < ?1`).bind(new Date(at.getTime() - KEEP_IDS_MS).toISOString()),
  ]);
  // It's saved by now, so a count that fails can't make it look as if it wasn't.
  await addUse(db, [...got, ...done]).catch(() => undefined);
  return answer;
}

/** Does all of it, or nothing. Refused when another one leads than the save goes by. */
export async function edit(db: D1, id: string, edits: Edit[], by: Leads = 'database'): Promise<Edited> {
  for (let tries = 1; ; tries++) {
    try {
      return await tryOnce(db, id, edits, by);
    } catch (e) {
      if (tries >= TRIES || !isTaken(e)) throw e;
    }
  }
}
