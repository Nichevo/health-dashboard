// Keeps your Google sheet up to date once your own database leads, so that you
// can go back to it at any time.
//
// Every save in the database says which cells it changed and what they held
// before (server/edit.ts). Those changes are passed on to the sheet, but only
// in cells that still hold what the database had there. Anything else was put
// there by you, in the sheet itself, and isn't written over: the daily
// comparison finds it (apart.ts). What the sheet works out with a formula is
// never touched either.
//
// One device does this at a time. How far the sheet is, is kept with the
// database (server/leads.ts), so any device can carry on from there.

import type { Was } from '../../server/database';
import type { Leads } from '../../server/leads';
import { quietSignIn } from '../google/auth';
import * as google from '../google/sheets';
import { SheetsError, tab as quoted, type Look, type OwnCell } from '../google/sheets';
import type { AppFacts, KnownColumns } from './appTab';
import { call, inPacks, type Cell, type Row } from './database';
import { MOST_PARTS, comparisons, stretches } from './databaseSync';
import { sameValue } from './entered';
import { columnLetter } from './headers';
import { databaseLeads, heard } from './leads';
import { ownFacts, sheetIsBehind } from './ownSheet';

/** What a cell held, and what it holds now. A blank is ''. */
export interface CellChange { was: Cell; now: Cell }
/** Cells that changed, by tab, row number and column (from 0). */
export type CellChanges = Map<string, Map<number, Map<number, CellChange>>>;

/** What the database says about the changes after a mark (server/changes.ts). */
interface Changes { leads?: Leads; mark: string; more: boolean; over?: boolean; rows: Record<string, [row: number, cells: Row | null][]>; was: Record<string, (Was | null)[]> }

/** Which cells these saves changed, with what each held before the first of them. */
export function changedCells({ rows, was }: Pick<Changes, 'rows' | 'was'>): CellChanges {
  const out: CellChanges = new Map();
  for (const [tab, saves] of Object.entries(was)) {
    const before = new Map<number, Map<number, Cell>>();
    /** Rows that weren't there at some point. From then on, a column that hasn't been told about was blank. */
    const blank = new Set<number>();
    // What a restored backup changed isn't known. The daily comparison finds that.
    for (const [n, cells] of saves.flatMap((save) => Object.entries(save ?? {}))) {
      const row = Number(n);
      const had = before.get(row) ?? new Map<number, Cell>();
      before.set(row, had);
      if (cells) for (const [column, v] of cells) { if (!had.has(column)) had.set(column, blank.has(row) ? '' : v); }
      else blank.add(row);
    }
    const now = new Map(rows[tab]);
    const mine = new Map<number, Map<number, CellChange>>();
    for (const [row, had] of before) {
      const cells = now.get(row) ?? [];
      if (blank.has(row)) cells.forEach((_, column) => { if (!had.has(column)) had.set(column, ''); });
      const changed = [...had].map(([column, v]): [number, CellChange] => [column, { was: v, now: cells[column] ?? '' }]).filter(([, c]) => c.was !== c.now);
      if (changed.length) mine.set(row, new Map(changed));
    }
    if (mine.size) out.set(tab, mine);
  }
  return out;
}

// ---------- in the sheet ----------

/** Cells asked for in one request. Each comes with its format and where it's from, which is a lot more than its value. */
const LOOK_CELLS = 20_000;
/** What goes in one request to the sheet. */
const PUT_ROWS = 500;
const PUT_CHARS = 500_000;

/** The first and last of these numbers. */
export function span(numbers: Iterable<number>): [first: number, last: number] {
  let [first, last] = [Infinity, -Infinity];
  for (const n of numbers) { first = Math.min(first, n); last = Math.max(last, n); }
  return [first, last];
}
export const columnsOf = function* (rows: Map<number, Map<number, unknown>>): Generator<number> { for (const cells of rows.values()) yield* cells.keys(); };

/** What the sheet has in these rows of a tab, by row number, from column `first` to `last`. */
export async function look(sheet: string, tab: string, rows: number[], first: number, last: number): Promise<Map<number, OwnCell[]>> {
  const wide = last - first + 1;
  const most = Math.max(1, Math.floor(LOOK_CELLS / wide));
  const parts = stretches(rows).flatMap(([from, to]) => Array.from({ length: Math.ceil((to - from + 1) / most) }, (_, i) => ({ from: from + i * most, to: Math.min(to, from + (i + 1) * most - 1) })));
  const out = new Map<number, OwnCell[]>();
  for (const some of inPacks(parts, (p) => (p.to - p.from + 1) * wide, LOOK_CELLS, MOST_PARTS)) {
    const got = await google.ownCells(sheet, some.map((p) => `${quoted(tab)}!${columnLetter(first)}${p.from}:${columnLetter(last)}${p.to}`));
    some.forEach((p, i) => got[i].forEach((cells, k) => out.set(p.from + k, cells)));
  }
  return out;
}

const plain = (v: Cell | null | undefined): Cell => (typeof v === 'boolean' ? String(v).toUpperCase() : v ?? '');
/** The sheet tells about its cells with TRUE for true. */
const same = (a: Cell | null | undefined, b: Cell) => sameValue(plain(a), plain(b));

/** The sheet won't have this, and trying again won't help. */
const refused = (e: unknown) => e instanceof SheetsError && e.status === 400;

const isPattern = (f: string | undefined): f is keyof typeof google.PATTERNS => !!f && f in google.PATTERNS;

/** Puts changes in one tab. True when all of them are in, or are up to the sheet itself. */
async function putInTab(sheet: string, size: { id: number; title: string; rows: number; columns: number }, rows: Map<number, Map<number, CellChange>>, facts: AppFacts): Promise<boolean> {
  const { id, title } = size;
  const known = facts.columns.get(title);
  const [first, last] = span(columnsOf(rows));
  const [, lowest] = span(rows.keys());
  if (size.columns <= last || size.rows < lowest) await google.ensureColumns(sheet, title, last + 1, lowest);
  // With the rows above them, which show how new ones should look.
  const there = await look(sheet, title, [...new Set([...rows.keys()].flatMap((n) => (n > 1 ? [n - 1, n] : [n])))], first, last);
  const cell = (row: number, column: number): OwnCell | undefined => there.get(row)?.[column - first];

  let all = true;
  const put = new Map<number, Map<number, Cell>>();
  for (const [row, cells] of [...rows].sort(([a], [b]) => a - b)) {
    const mine = new Map<number, Cell>();
    for (const [column, { was, now }] of cells) {
      const has = cell(row, column);
      if (has?.auto || known?.get(column)?.filled || same(has?.v, now)) continue;
      if (same(has?.v, was)) mine.set(column, now);
      else all = false;
    }
    if (mine.size) put.set(row, mine);
  }
  for (const some of inPacks(put, ([, cells]) => JSON.stringify([...cells.values()]).length + 50, PUT_CHARS, PUT_ROWS)) {
    await google.putValues(sheet, some.map(([row, cells]) => {
      const [from, to] = span(cells.keys());
      return { range: `${quoted(title)}!${columnLetter(from)}${row}:${columnLetter(to)}${row}`, values: [Array.from({ length: to - from + 1 }, (_, i) => cells.get(from + i) ?? null)] };
    }));
  }
  // They're in by now, so how they look can't hold up the rest.
  const isNew = (row: number) => put.get(row)!.has(0) && rows.get(row)!.get(0)!.was === '';
  await google.setLooks(sheet, looksOf(id, put, cell, isNew, known)).catch((e) => { if (!refused(e)) throw e; });
  return all;
}

/**
 * How cells with new numbers should look: a day has to show as a day. New rows
 * look like the one above them, as when you add rows in the sheet yourself. What
 * then still has no format gets the one the app knows for its column.
 */
function looksOf(tab: number, put: Map<number, Map<number, Cell>>, cell: (row: number, column: number) => OwnCell | undefined, isNew: (row: number) => boolean, known: KnownColumns | undefined): Look[] {
  const looks: Look[] = [];
  const numbers = (row: number) => [...put.get(row)!].flatMap(([column, v]) => (typeof v === 'number' ? [column] : []));
  /** The row that each new one looks like now. */
  const like = new Map<number, number>();
  for (const [from, to] of stretches([...put.keys()].filter(isNew), 1)) {
    const above = from - 1;
    const mine = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    if (!mine.some((row) => numbers(row).some((column) => !cell(row, column)?.format && cell(above, column)?.format && typeof cell(above, column)!.v === 'number'))) continue;
    looks.push({ tab, from, to });
    for (const row of mine) like.set(row, above);
  }
  const wanted = new Map<string, { column: number; format: keyof typeof google.PATTERNS; rows: number[] }>();
  for (const row of put.keys()) {
    for (const column of numbers(row)) {
      const format = known?.get(column)?.format ?? cell(row - 1, column)?.format;
      if (cell(like.get(row) ?? row, column)?.format || !isPattern(format)) continue;
      const key = `${column} ${format}`;
      const w = wanted.get(key) ?? { column, format, rows: [] };
      wanted.set(key, w);
      w.rows.push(row);
    }
  }
  for (const { rows, ...w } of wanted.values()) for (const [from, to] of stretches(rows, 1)) looks.push({ tab, from, to, ...w });
  return looks;
}

/** Puts changes in the sheet. Gives the tabs that didn't take all of them: something else had been put there, or the sheet said no. */
export async function putIn(sheet: string, changes: CellChanges): Promise<string[]> {
  // The app's own tab isn't in the sheet.
  const mine = [...changes].filter(([tab]) => !tab.startsWith('_'));
  if (!mine.length) return [];
  const { facts } = await ownFacts();
  const left: string[] = [];
  let sizes = await google.sheetSizes(sheet);
  for (const [tab, rows] of mine) {
    try {
      // Made just now, in the database. One that was there before has been taken out or renamed, in the sheet.
      if (!sizes.some((s) => s.title === tab) && rows.get(1)?.get(0)?.was === '') {
        await google.addTab(sheet, tab);
        sizes = await google.sheetSizes(sheet);
      }
      const size = sizes.find((s) => s.title === tab);
      if (!size || !(await putInTab(sheet, size, rows, facts))) left.push(tab);
    } catch (e) {
      // With anything else it's better to stop here, and carry on later.
      if (!refused(e)) throw e;
      left.push(tab);
    }
  }
  return left;
}

// ---------- one device at a time ----------

/** 'ok' when the sheet has everything. Otherwise why that can't be done from here now: Google wants you to sign in or can't be reached, another device is at it, or this one was set up with another sheet. */
export type Kept = Awaited<ReturnType<typeof quietSignIn>> | 'busy' | 'other';

/** This window. Two of them on one device take turns as well. */
const ME = crypto.randomUUID();
let running: Promise<Kept> | undefined;

async function pass(sheet: string): Promise<Kept> {
  const google = await quietSignIn();
  if (google !== 'ok') return google;
  let { mark, other } = await call<{ mark?: string; other?: true }>('insheet', { by: ME, sheet });
  if (other) return 'other';
  while (mark !== undefined) {
    const now: Changes = await call('changes', { mark });
    heard(now.leads);
    // Too long ago to tell what changed.
    const left = now.over ? ['*'] : await putIn(sheet, changedCells(now));
    mark = now.mark;
    await call('insheet', { by: ME, mark, done: !now.more, left });
    if (!now.more) return 'ok';
  }
  return 'busy';
}

/** Passes on what was saved since the last time. */
export const keepSheet = (sheet: string): Promise<Kept> => (running ??= pass(sheet).finally(() => { running = undefined; }));

/** The same after a refresh, when there's something to pass on. What fails is tried again with the next one. */
export async function keepSheetIfBehind(sheet: string): Promise<void> {
  if (!databaseLeads() || !sheetIsBehind()) return;
  if ((await keepSheet(sheet).catch(() => undefined)) === 'ok') comparisons.dispatchEvent(new Event('end'));
}
