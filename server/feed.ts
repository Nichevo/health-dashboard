// What healthsync may do with the dashboard's own database. That's the program
// that fetches Oura and FatSecret. It has a key instead of a login, so it only
// gets at the tabs that it fills in. Tracking isn't one of them: it can put a
// day's food in there, but not read what else you keep in it.
//
// While your sheet still leads, healthsync writes there first and then the same
// here. Before each run it looks whether what it sent the last time is still
// what's here, and it notes how the run went. Both show in the app.

import { TRACKING_TAB } from '../src/data/tracking';
import { buildHeaderMap, findColumn } from '../src/data/headers';
import { addUse, type D1, type MissedCell } from './database';
import { CannotEdit, edit, type Edit } from './edit';
import type { Leads } from './leads';

export const FEED_TABS = [
  'Oura Daily', 'Oura Sleep Sessions', 'Oura Workouts',
  'FatSecret Entries', 'FatSecret Daily', 'Food Score Entries', 'Food scores',
  'Dashboard feed', 'Portion feed', 'My Water',
];
/** The columns of these that are formulas in the sheet, counted from the left. healthsync works them out itself. */
export const FEED_COLUMNS: Record<string, number> = { 'Dashboard feed': 16, 'Portion feed': 4 };

// ---------- a day's food in Tracking ----------

/** What was eaten on a day: Calories, Carbs, Fat and Protein. null is a blank. */
export type FoodDay = [day: string, ...cells: (number | null)[]];
const FOOD = { group: 'Food (Cal)', headers: ['Calories', 'Carbs', 'Fat', 'Protein'] };
export const FOOD_CELLS = FOOD.headers.length;

/** How many days were the same already, how many weren't, how many were left as they are, and the ones that have no row. */
export interface FoodPut { same: number; changed: number; kept: number; without: string[] }

type Row = { row: number; day: string | null; cells: (string | number | boolean)[] };
/** The headings of Tracking are in its first rows. */
const HEAD_ROWS = 10;

/** Where those columns are. */
function foodColumns(top: Row[]): number[] {
  const rows = Array.from({ length: HEAD_ROWS }, (_, i) => top.find((r) => r.row === i + 1)?.cells ?? []);
  const map = rows.some((r) => String(r[0]).trim().toLowerCase() === 'date') ? buildHeaderMap(rows) : { headerRowCount: 0, columns: [] };
  return FOOD.headers.map((header) => {
    const { column } = findColumn(map, { group: FOOD.group, header });
    if (!column) throw new CannotEdit(`${TRACKING_TAB} has no column “${header}” under “${FOOD.group}”.`);
    return column.index;
  });
}

/** Puts it in the rows of those days, in the columns with these headings. With `onlyEmpty` a day that has some of it keeps that. */
export async function putFood(db: D1, id: string, by: Leads, days: FoodDay[], onlyEmpty: boolean): Promise<FoodPut> {
  const got = await db.batch<{ row_no: number; day: string | null; cells: string }>([
    db.prepare(`SELECT row_no, day, cells FROM sheet_rows WHERE tab = ?1 AND row_no <= ${HEAD_ROWS}`).bind(TRACKING_TAB),
    db.prepare(`SELECT row_no, day, cells FROM sheet_rows WHERE tab = ?1 AND day IN (SELECT value FROM json_each(?2)) ORDER BY row_no`).bind(TRACKING_TAB, JSON.stringify(days.map(([day]) => day))),
  ]);
  await addUse(db, got);
  const [top, dated] = got.map((r) => r.results.map((x): Row => ({ row: x.row_no, day: x.day, cells: JSON.parse(x.cells) as Row['cells'] })));
  const columns = foodColumns(top);
  const put: FoodPut = { same: 0, changed: 0, kept: 0, without: [] };
  const edits: Edit[] = [];
  for (const [day, ...cells] of days) {
    // The first row of a day counts.
    const there = dated.find((r) => r.day === day);
    if (!there) { put.without.push(day); continue; }
    const now = cells.map((v) => v ?? '');
    const had = columns.map((c) => there.cells[c] ?? '');
    if (now.every((v, i) => v === had[i])) put.same++;
    else if (onlyEmpty && had.some((v) => v !== '')) put.kept++;
    else {
      put.changed++;
      columns.forEach((first, i) => edits.push({ do: 'set', tab: TRACKING_TAB, row: there.row, first, cells: [now[i]] }));
    }
  }
  if (edits.length) await edit(db, id, edits, by);
  return put;
}

// ---------- how a run went ----------

export interface FeedRun {
  /** The day where healthsync runs. */
  day: string;
  how: 'ok' | 'warning' | 'failed';
  /** What it has to say about it. */
  notes: string[];
  /** Before it fetched anything: rows it had sent before, how many of them aren't what's here, and a few of their cells. Null when it didn't get to that. */
  before: FeedLook | null;
  /** Days that it still has to get from FatSecret. */
  waiting: number;
}
interface FeedLook { rows: number; other: number; examples: FeedCell[] }
/** Its own value, and the one here. */
export type FeedCell = Omit<MissedCell, 'sheet'> & { tab: string; sent: string | number | boolean };

/** The last run and when that ended, the last look with its day, and the first day since when everything was as it had sent it. `key` is the id of the key it came in with. */
export interface FeedNote extends Omit<FeedRun, 'before'> { before: (FeedLook & { day: string }) | null; at: string; since: string | null; key?: string }

export const FEED = 'healthsync';

/** Notes how a run went. */
export async function noteRun(db: D1, run: FeedRun, key: string): Promise<FeedNote> {
  const had = await db.prepare(`SELECT value FROM facts WHERE name = ?1`).bind(FEED).all<{ value: string }>();
  const last = JSON.parse(had.results[0]?.value ?? 'null') as FeedNote | null;
  // A run that couldn't look says nothing about it.
  const before = run.before ? { ...run.before, day: run.day } : last?.before ?? null;
  const now: FeedNote = { ...run, before, key, at: new Date().toISOString(), since: !before || before.other ? null : last?.since ?? run.day };
  const done = await db.prepare(`INSERT INTO facts (name, value) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(FEED, JSON.stringify(now)).all();
  await addUse(db, [had, done]);
  return now;
}
