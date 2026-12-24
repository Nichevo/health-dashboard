// What changed in the database since a device last looked, so that it only has
// to ask for those rows instead of reading everything again.
//
// Each save adds a line to a log: the tab and the numbers of its rows (see
// saveRows). A device keeps a mark, the last line it has seen, and gets the rows
// of the lines after that as they are now. A mark that isn't in the log (any
// more) means that the device has to read everything again.

import { addUse, type D1 } from './database';
import { askLeads, inSheetFrom, leadsFrom } from './leads';

/** Rows aimed at for one answer, and lines looked at: a few ms of computing. The app saves 500 rows at a time. */
const ROWS = 500;
const LINES = 200;
/** Tabs in one answer: each is a question to the database, and the free plan allows 50 per request. */
export const MAX_TABS = 45;

interface Line { no: number; at: string; tab: string; rows: string; was: string | null }
/** The time is in it too: after a database is set back, the same number can be another line. */
const markOf = (l: Pick<Line, 'no' | 'at'> | undefined) => (l ? `${l.no} ${l.at}` : BEFORE_ALL);
/** The mark while nothing has been logged yet. It holds until the first line is taken off. */
const BEFORE_ALL = '0';

/**
 * The rows of some tabs that were saved after a mark, as JSON text:
 * {"leads":"sheet","inSheet":…,"mark":"…","more":…,"tabs":[every tab],"rows":{"tab":[[row,[cells]],[row,null]]}}
 * `leads` is which of the two is the real one, and `inSheet` how far the sheet
 * is when that's the database (server/leads.ts). A row without cells is gone.
 * `more` asks to come back with the new mark. With "over":true everything has
 * to be read again, and the mark is the one to go on from after that.
 *
 * Without `wanted` it's about every tab, and says what the rows held before as
 * well: "was":{"tab":[a Was per save, oldest first, or null when it isn't known]}.
 */
export async function changesSince(db: D1, mark: string, wanted: string[] | null): Promise<string> {
  const no = Number(mark.split(' ')[0]) || 0;
  const [seen, newest, all, after, lead] = (await db.batch([
    db.prepare(`SELECT no, at FROM log WHERE no = ?1`).bind(no),
    db.prepare(`SELECT no, at FROM log ORDER BY no DESC LIMIT 1`),
    db.prepare(`SELECT name FROM tabs ORDER BY position, name`),
    db.prepare(`SELECT no, at, tab, rows, was FROM log WHERE no > ?1 ORDER BY no LIMIT ?2`).bind(no, LINES),
    askLeads(db),
  ])).map((r) => r.results as unknown as (Line & { name: string; value: string })[]);
  const tabs = all.map((t) => t.name);
  const [leads, inSheet] = [leadsFrom, inSheetFrom].map((from) => from(lead as unknown as Record<string, unknown>[]));
  const answer = (a: { mark: string; more: boolean; over?: true }, rows = '', was = '') => `${JSON.stringify({ leads, inSheet, ...a, tabs }).slice(0, -1)},"rows":{${rows}}${wanted ? '' : `,"was":{${was}}`}}`;
  const known = mark === BEFORE_ALL ? !newest.length || after[0]?.no === 1 : !!seen.length && markOf(seen[0]) === mark;
  if (!known) return answer({ mark: markOf(newest[0]), more: false, over: true });

  const numbers = new Map<string, Set<number>>();
  const were = new Map<string, string[]>();
  let count = 0;
  let upTo = 0;
  for (const l of after) {
    if (count >= ROWS || (numbers.size >= MAX_TABS && !numbers.has(l.tab))) break;
    upTo++;
    // A line can also be about no rows at all, such as a new tab.
    if (l.rows === '[]' || (wanted && !wanted.includes(l.tab))) continue;
    const mine = numbers.get(l.tab) ?? new Set<number>();
    numbers.set(l.tab, mine);
    // It's JSON already, as the cells are.
    were.set(l.tab, [...(were.get(l.tab) ?? []), l.was ?? 'null']);
    count -= mine.size;
    for (const n of JSON.parse(l.rows) as number[]) mine.add(n);
    count += mine.size;
  }
  const next = { mark: upTo ? markOf(after[upTo - 1]) : mark, more: upTo < after.length || after.length === LINES };
  if (!numbers.size) return answer(next);

  // The numbers go first, so that each row is looked up by its own place in the table.
  const got = await db.batch<{ row_no: number; cells: string | null }>([...numbers].map(([tab, mine]) => db.prepare(
    `SELECT n.value AS row_no, s.cells AS cells FROM json_each(?2) AS n LEFT JOIN sheet_rows AS s ON s.tab = ?1 AND s.row_no = n.value`,
  ).bind(tab, JSON.stringify([...mine]))));
  // Counting is a write, so it fails once the day's writes are used up. That mustn't stop a read.
  await addUse(db, got).catch(() => undefined);
  // The cells are JSON already, so they are passed on without being read.
  const perTab = (list: (tab: string, i: number) => string[]) => [...numbers.keys()].map((tab, i) => `${JSON.stringify(tab)}:[${list(tab, i).join(',')}]`).join(',');
  return answer(next, perTab((_, i) => got[i].results.map((r) => `[${r.row_no},${r.cells}]`)), perTab((tab) => were.get(tab)!));
}

/** The mark of the last change there is, and whether one of these tabs has changed since the mark given. */
export async function hasChanged(db: D1, mark: string, tabs: string[]): Promise<{ mark: string; changed: boolean }> {
  const no = Number(mark.split(' ')[0]) || 0;
  const [seen, newest, after] = (await db.batch([
    db.prepare(`SELECT no, at FROM log WHERE no = ?1`).bind(no),
    db.prepare(`SELECT no, at FROM log ORDER BY no DESC LIMIT 1`),
    db.prepare(`SELECT no FROM log WHERE no > ?1 AND rows <> '[]' AND tab IN (SELECT value FROM json_each(?2)) LIMIT 1`).bind(no, JSON.stringify(tabs)),
  ])).map((r) => r.results as unknown as Line[]);
  // A mark that isn't in the log (any more) says nothing about what came after it.
  return { mark: markOf(newest[0]), changed: !seen.length || markOf(seen[0]) !== mark || after.length > 0 };
}
