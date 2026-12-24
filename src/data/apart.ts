// What your Google sheet has differently, once your own database leads.
//
// The sheet gets every change from the database (keepSheet.ts). So when it has
// them all and something still differs, you put that in the sheet yourself, or
// took it out there. The first device that opens the app each day looks for it:
// - What's in cells that are blank in the database is taken over. So numbers
//   you type in the sheet out of habit aren't lost.
// - With any other difference in a tab the choice is yours, for that whole tab.
//   Its rows may have been sorted, and then one cell doesn't say anything.
//
// What the app or a formula works out isn't compared: each has its own.

import type { MissedCell } from '../../server/database';
import type { Apart, ApartNote, TabApart } from '../../server/leads';
import * as google from '../google/sheets';
import { call, inGroups, readDatabase, readOverview, readSheet, tabsToCopy, yourTabs, type Cell, type Rows, type Step } from './database';
import { MOST_CELLS, comparisons, heading } from './databaseSync';
import { onceADay, waitsForWifi } from './daily';
import type { KnownColumns } from './appTab';
import { rowDate, todayIso, type IsoDate } from './dates';
import { sameValue } from './entered';
import { columnLetter } from './headers';
import { columnsOf, keepSheet, look, putIn, span, type CellChange, type Kept } from './keepSheet';
import { ownFacts, save } from './ownSheet';
import { kindOf, show } from './tables';
import { TRACKING_TAB } from './tracking';

/** A cell that isn't the same on both sides. A blank is ''. */
interface Both { sheet: Cell; database: Cell }
/** By row number and column (from 0). */
type Cells = Map<number, Map<number, Both>>;

/** The cells that aren't the same. */
export function cellsApart(sheet: Rows, database: Rows): Cells {
  const out: Cells = new Map();
  for (const row of new Set([...sheet.keys(), ...database.keys()])) {
    const [a, b] = [sheet.get(row) ?? [], database.get(row) ?? []];
    const mine = new Map<number, Both>();
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const both = { sheet: a[i] ?? '', database: b[i] ?? '' };
      if (!sameValue(both.sheet, both.database)) mine.set(i, both);
    }
    if (mine.size) out.set(row, mine);
  }
  return out;
}

/** A tab with cells that aren't the same. */
interface TabFound {
  cells: Cells;
  /** It's only in the sheet, or only in the database. */
  only?: 'sheet' | 'database';
  /** What's kept about it (server/leads.ts). */
  note: () => TabApart;
}

/** Cells of a column looked at to tell what kind it is. */
const SAMPLE = 60;

function noteOf(name: string, cells: Cells, sheet: Rows, database: Rows, only: TabFound['only'], known: KnownColumns | undefined): TabApart {
  const all = [...cells].flatMap(([row, mine]) => [...mine].map(([column, both]) => ({ row, column, ...both })));
  const count = (is: (c: Both) => boolean) => all.filter(is).length;
  const [more, less] = [count((c) => c.database === ''), count((c) => c.sheet === '')];
  const rows = database.size ? database : sheet;
  const example = ({ row, column, ...both }: (typeof all)[number]): MissedCell => {
    const label = heading(rows, column).slice(0, 100);
    const kind = kindOf([...rows.values()].slice(1).map((r) => r[column] ?? '').filter((v) => v !== '').slice(-SAMPLE), label, known?.get(column)?.format);
    // A day is a day, and a time is a time. To the sheet they're all numbers.
    const readable = (v: Cell): Cell => (typeof v === 'string' ? v.slice(0, 100) : typeof v === 'number' && kind !== 'number' && kind !== 'text' ? show({ kind, places: 3 }, v) : v);
    return { cell: `${columnLetter(column)}${row}`, day: rowDate(database.get(row) ?? sheet.get(row)!), column: label, sheet: readable(both.sheet), database: readable(both.database) };
  };
  // The last ones: new rows are at the bottom.
  return { name, rows: cells.size, more, less, other: all.length - more - less, missing: only === 'database', cells: all.sort((a, b) => a.row - b.row || a.column - b.column).slice(-MOST_CELLS).map(example) };
}

/** From this many rows on, a tab has been turned upside down. Then it isn't looked at which cells have a formula, but only which columns had them before, and nothing is taken over by itself. */
const MANY = 1_000;

export interface Telling { onStep?: (s: Step) => void; signal?: AbortSignal }

/** Reads tabs on both sides, and compares them. Without `only` that's every tab. */
async function compareTabs(sheet: string, only: string[] | undefined, { onStep, signal }: Telling): Promise<{ compared: string[]; found: Map<string, TabFound> }> {
  const asked = (name: string) => !only || only.includes(name);
  const inSheet = tabsToCopy(await google.sheetSizes(sheet)).filter((t) => asked(t.title));
  const inDatabase = yourTabs((await readOverview(signal)).tabs).map((t) => t.name).filter(asked);
  const lost = inDatabase.filter((name) => !inSheet.some((t) => t.title === name));
  const compared = [...inSheet.map((t) => t.title), ...lost];
  const { facts, has } = await ownFacts();
  const found = new Map<string, TabFound>();

  const readOurs = (name: string, columns?: number) => {
    onStep?.({ tab: name, index: compared.indexOf(name), of: compared.length, doing: 'checking' });
    return inDatabase.includes(name) ? readDatabase(name, { columns, signal }) : new Map() as Rows;
  };
  const add = async (name: string, theirs: Rows, ours: Rows, one?: TabFound['only']) => {
    const cells = cellsApart(theirs, ours);
    /** Takes out what isn't entered but worked out. The days in Tracking count all the same: they say what a row is about. */
    const drop = (worked: (row: number, column: number) => boolean) => {
      for (const [row, mine] of cells) {
        for (const column of mine.keys()) if (!(name === TRACKING_TAB && column === 0) && worked(row, column)) mine.delete(column);
        if (!mine.size) cells.delete(row);
      }
    };
    const known = facts.columns.get(name);
    drop((row, column) => !!known?.get(column)?.filled || has(name, row, column));
    if (cells.size > MANY) drop((row, column) => row >= (known?.get(column)?.from ?? Infinity));
    else if (cells.size && one !== 'database') {
      const [first, last] = span(columnsOf(cells));
      const there = await look(sheet, name, [...cells.keys()], first, last);
      drop((row, column) => !!there.get(row)?.[column - first]?.auto);
    }
    if (cells.size) found.set(name, { cells, only: one, note: () => noteOf(name, cells, theirs, ours, one, known) });
  };

  for (const group of inGroups(inSheet)) {
    // The database first, as when the sheet leads: what is saved in between shows as something that only the sheet has.
    const ours = new Map<string, Rows>();
    for (const t of group) ours.set(t.title, await readOurs(t.title, t.columns));
    const theirs = await readSheet(sheet, group, signal);
    for (const { title } of group) await add(title, theirs.get(title)!, ours.get(title)!, inDatabase.includes(title) ? undefined : 'sheet');
  }
  for (const name of lost) await add(name, new Map(), await readOurs(name), 'database');
  return { compared, found };
}

/** It can't be done from here at the moment. The message says why. */
export class NotNow extends Error {}
const WHY: Record<Exclude<Kept, 'ok'>, string> = {
  needed: 'Sign in to Google first, so the app can get at your sheet.',
  unreachable: 'Can\'t reach Google. Check your connection and try again.',
  busy: 'Another device is bringing your sheet up to date. Try again in a few minutes.',
  other: 'This device was set up with another sheet. Sign out in Settings and log in again, and it gets the right one.',
};

/** Gives the sheet everything that was saved in the database. Without that, there's no telling where a difference comes from. */
export async function bringUpToDate(sheet: string): Promise<void> {
  const now = await keepSheet(sheet);
  if (now !== 'ok') throw new NotNow(WHY[now]);
}

/** Looks for what differs. When there's something it looks once more, because what is saved while it's reading isn't on both sides yet. */
async function findApart(sheet: string, only: string[] | undefined, o: Telling): ReturnType<typeof compareTabs> {
  await bringUpToDate(sheet);
  const { compared, found: first } = await compareTabs(sheet, only, o);
  if (!first.size) return { compared, found: first };
  await bringUpToDate(sheet);
  const { found } = await compareTabs(sheet, [...first.keys()], o);
  for (const [name, { cells }] of found) {
    for (const [row, mine] of cells) {
      for (const [column, now] of mine) {
        const had = first.get(name)?.cells.get(row)?.get(column);
        if (had?.sheet !== now.sheet || had.database !== now.database) mine.delete(column);
      }
      if (!mine.size) cells.delete(row);
    }
    if (!cells.size) found.delete(name);
  }
  return { compared, found };
}

/** Puts what the sheet has in the database. */
const takeOver = (name: string, { cells, only }: TabFound) => save([
  ...(only === 'sheet' ? [{ do: 'tab' as const, tab: name }] : []),
  ...[...cells].map(([row, mine]) => {
    const [first, last] = span(mine.keys());
    return { do: 'set' as const, tab: name, row, first, cells: Array.from({ length: last - first + 1 }, (_, i) => mine.get(first + i)?.sheet ?? null) };
  }),
]);

/** Notes how it went, and tells an open page. */
export async function noted(n: ApartNote): Promise<Apart> {
  const { apart } = await call<{ apart: Apart | null }>('apart', n);
  comparisons.dispatchEvent(new Event('end'));
  return apart ?? { day: '', taken: [], apart: [] };
}

/** With more new rows than this in a tab, it's better to ask. */
const MOST_TAKEN = 500;

/** Compares every tab, and takes over what is only in the sheet. */
export async function lookApart(sheet: string, day: IsoDate = todayIso(), o: Telling = {}): Promise<Apart> {
  const { compared, found } = await findApart(sheet, undefined, o);
  // Where the sheet didn't take a change, something can be in it that was taken out of the database.
  const left = found.size ? (await readOverview(o.signal)).inSheet?.left ?? ['*'] : [];
  const [taken, apart]: TabApart[][] = [[], []];
  for (const [name, tab] of found) {
    const note = tab.note();
    if (note.less || note.other || note.rows > MOST_TAKEN || left.includes(name) || left.includes('*')) apart.push(note);
    else { await takeOver(name, tab); taken.push(note); }
  }
  // The sheet has those already. This only notes that.
  if (taken.length) await bringUpToDate(sheet);
  return noted({ compared, apart, daily: { day, taken } });
}

/** Makes a tab the same on both sides, by what you chose. */
export async function settleApart(sheet: string, name: string, use: 'sheet' | 'database', o: Telling = {}): Promise<Apart> {
  const tab = (await findApart(sheet, [name], o)).found.get(name);
  if (tab && use === 'sheet') await takeOver(name, tab);
  if (tab && use === 'database') {
    if (tab.only === 'database') await google.addTab(sheet, name);
    await putIn(sheet, new Map([[name, new Map([...tab.cells].map(([row, mine]) => [row, new Map([...mine].map(([column, both]): [number, CellChange] => [column, { was: both.sheet, now: both.database }]))]))]]));
  }
  const after = tab && (await findApart(sheet, [name], o)).found.get(name);
  return noted({ compared: [name], apart: after ? [after.note()] : [], daily: null });
}

const KEY = 'hd.apart';

/** Once a day, on whichever device comes first. True when it has taken something over from the sheet. */
export async function lookApartIfDue(sheet: string, day: IsoDate = todayIso()): Promise<boolean> {
  let took = false;
  await onceADay(KEY, day, async () => {
    const { apart } = await readOverview();
    if (apart?.day === day) return 'done';
    if (waitsForWifi(apart?.day, day)) return 'later';
    took = (await lookApart(sheet, day)).taken.length > 0;
    return 'done';
  });
  return took;
}
