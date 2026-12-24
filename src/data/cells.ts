// Changes to single cells and whole rows, as made on the Data page: typed over,
// moved to another day, swapped, cleared, pasted, added, removed or undone.
//
// Each change is kept on this device first, with what the cells held before.
// That one list is what's waiting to be sent, what can be undone, and what
// "See changes" shows. Before anything is written, the sheet itself is asked
// where the row is now and what the cells hold now, so:
// - a change never lands on another day or row,
// - a cell the sheet works out itself is never written over,
// - moving, swapping, clearing and undoing are left undone when the cells no
//   longer hold what you saw. What you typed for a day is saved all the same,
//   and the value it replaced is kept.
//
// Tracking has one row per day, so its cells are found by day. The rows of
// other tabs are found by their number, and only count as the same row when
// everything in it is still as you saw it.

import { get, update } from 'idb-keyval';
import { SheetsError, noteWritten, rowFromRange, tab, type OwnCell } from '../google/sheets';
import { append, batchGet, batchUpdateValues, ownCells } from './source';
import { isBlank, isFraction, type Raw } from './dailyNumbers';
import { stretches } from './databaseSync';
import { formatWithDay, serialToIso, type IsoDate } from './dates';
import { buildHeaderMap, columnLetter, columnNumber, type Column } from './headers';
import { show } from './tables';
import { TRACKING_TAB, readDate } from './tracking';

export const CELLS_KEY = 'hd.cells';

/** What a cell holds, which decides how it's sent. */
export type As = 'number' | 'percent' | 'text' | 'date' | 'datetime' | 'time';

export interface CellEdit {
  /** Tracking: the day whose row it's in. '' in other tabs. */
  day: IsoDate;
  /** The heading of the column, which finds it again if columns are added or moved. */
  column: Pick<Column, 'name' | 'group' | 'letter'>;
  /** For messages: "Body fat". */
  label: string;
  as: As;
  before: Raw;
  after: Raw;
  /** Goes along when it can (the BMI, worked out from the weight) and is never a reason to stop. */
  quiet?: boolean;
  /** Its row: in Tracking when it was saved, in other tabs also before that. */
  row?: number;
}

/** A row of another tab than Tracking. `row` is 0 while it still has to be put in. */
export interface SeenRow {
  row: number;
  /** All of its cells in this table, as they were before the change. For a row to put in: what goes in it. */
  was: Raw[];
  /** How many rows just like it there were already, to tell whether adding it got through when the answer was lost. */
  twins?: number;
}

/** The table that rows belong to, as you saw it. */
export interface SeenTable {
  /** The row with the headings, 0 when it has none. */
  head: number;
  /** Its first column, from 0. */
  first: number;
  names: string[];
  as: As[];
  /** Another table stands beside it on the same tab. */
  beside?: boolean;
}

export interface Change {
  id: string;
  /** When you made it (ms). */
  at: number;
  tab: string;
  kind: 'typed' | 'pasted' | 'moved' | 'swapped' | 'cleared' | 'added' | 'removed' | 'undone';
  /** "Thu 17 Dec: body fat changed". */
  what: string;
  cells: CellEdit[];
  /** Other tabs than Tracking: the rows it's about. */
  table?: SeenTable;
  rows?: SeenRow[];
  /** Whole rows are put in or taken out, instead of single cells changed. */
  whole?: 'in' | 'out';
  /** Sent at least once, without knowing how that went. */
  tried?: boolean;
  /** The change that puts its row in, while that row has no number yet, and which of that change's rows it is. */
  of?: string;
  nth?: number;
  /** The change this one puts back. */
  undoes?: string;
  state: 'waiting' | 'saved' | 'refused';
  savedAt?: number;
  /** Why it wasn't saved, or what was different in the sheet by then. */
  note?: string;
}

export type NewChange = Pick<Change, 'kind' | 'what' | 'cells' | 'undoes' | 'table' | 'rows' | 'whole' | 'of' | 'nth'> & { tab?: string };

/** Changes kept on this device to look back at. */
const KEEP = 300;

const trim = (list: Change[]) => {
  let extra = list.length - KEEP;
  return extra <= 0 ? list : list.filter((c) => c.state === 'waiting' || extra-- <= 0);
};

export const allChanges = async (): Promise<Change[]> => (await get<Change[]>(CELLS_KEY).catch(() => undefined)) ?? [];
export const waitingChanges = async (): Promise<Change[]> => (await allChanges()).filter((c) => c.state === 'waiting');

/** Keeps a change on this device, to be sent by the next `sendCells`. */
export async function addChange(c: NewChange, at = Date.now()): Promise<Change> {
  const made: Change = { ...c, id: `${at.toString(36)}${Math.random().toString(36).slice(2, 8)}`, at, tab: c.tab ?? TRACKING_TAB, state: 'waiting' };
  await update<Change[]>(CELLS_KEY, (list) => {
    const had = list ?? [];
    // About new rows that never left this device: they're taken back, or go to the sheet in one piece with this change in them.
    const host = had.find((x) => x.id === (made.of ?? made.undoes) && x.whole === 'in' && x.state === 'waiting' && !x.tried);
    const nth = made.nth ?? 0;
    if (host && made.whole === 'out') {
      const left = made.of ? host.rows!.filter((_, i) => i !== nth) : [];
      return left.length ? had.map((x) => (x === host ? { ...x, rows: left } : x)) : had.filter((x) => x !== host);
    }
    if (host && made.of) return had.map((x) => (x === host ? { ...x, rows: x.rows!.map((r, i) => (i === nth ? { ...r, was: changed(r, made) } : r)) } : x));
    return trim([...had, made]);
  });
  return made;
}

const indexOf = (e: CellEdit) => columnNumber(e.column.letter) - 1;

/** A row as it is once a change to its cells is in. */
const changed = (r: SeenRow, c: Pick<Change, 'cells' | 'table'>): Raw[] => {
  const out = [...r.was];
  for (const e of c.cells) if ((e.row ?? 0) === r.row) out[indexOf(e) - c.table!.first] = e.after;
  return out;
};

/** The change that puts everything back. */
export const undoOf = (c: Change): NewChange => ({
  kind: 'undone', what: c.what, undoes: c.id, tab: c.tab, cells: c.cells.map((e) => ({ ...e, before: e.after, after: e.before })),
  ...(c.table ? { table: c.table, rows: c.rows!.map((r) => ({ row: r.row, was: c.whole ? r.was : changed(r, c) })) } : {}),
  ...(c.whole ? { whole: c.whole === 'in' ? 'out' as const : 'in' as const } : {}),
  ...(c.of ? { of: c.of, ...(c.nth ? { nth: c.nth } : {}) } : {}),
});

/** Whether a change has been put back (and that wasn't put back in turn). */
export const isUndone = (list: Change[], id: string): boolean => list.some((c) => c.undoes === id && c.state !== 'refused' && !isUndone(list, c.id));

// ---------- showing changes the sheet copy doesn't have yet ----------

/** Changes that a copy of the sheet, read from `readFrom` on, can't have yet. */
const notIn = (list: Change[], readFrom: number) => list.filter((c) => c.state === 'waiting' || (c.state === 'saved' && c.savedAt! >= readFrom));

/** One key per cell: the day or the row, and the place of its column. */
export const cellKey = (at: IsoDate | number, index: number) => `${at}|${index}`;

/** What Tracking's cells hold after the changes its copy can't have yet. `columns` are the ones of that copy. */
export function overlayOf(list: Change[], readFrom: number, columns: Column[]): Map<string, Raw> {
  const out = new Map<string, Raw>();
  for (const c of notIn(list, readFrom)) {
    if (c.tab !== TRACKING_TAB) continue;
    for (const e of c.cells) {
      const index = columnFor(columns, e.column)?.index;
      if (index != null) out.set(cellKey(e.day, index), e.after);
    }
  }
  return out;
}

export interface NewRow {
  /** The change that puts it in, and which of its rows it is. */
  id: string;
  nth: number;
  /** Its row number, 0 while it isn't in the sheet yet. */
  row: number;
  was: Raw[];
}

/** The same for another tab: cells that changed, rows that are gone and rows that aren't in the copy. */
export function rowsOverlay(list: Change[], tabName: string, readFrom: number): { cells: Map<string, Raw>; gone: Set<number>; added: NewRow[] } {
  const cells = new Map<string, Raw>();
  const gone = new Set<number>();
  let added: NewRow[] = [];
  for (const c of notIn(list, readFrom)) {
    if (c.tab !== tabName || !c.table) continue;
    for (const e of c.cells) if (e.row) cells.set(cellKey(e.row, indexOf(e)), e.after);
    const mine = (x: NewRow) => x.id === c.of && x.nth === (c.nth ?? 0);
    if (c.of && c.cells.length && !c.cells[0].row) added = added.map((x) => (mine(x) ? { ...x, was: changed({ row: 0, was: x.was }, c) } : x));
    (c.whole ? c.rows! : []).forEach((r, nth) => {
      if (c.whole === 'out') {
        if (r.row) gone.add(r.row);
        added = added.filter((x) => (r.row ? x.row !== r.row : c.of ? !mine(x) : x.id !== c.undoes));
      } else {
        // Back where it was, or a row the copy hasn't got.
        if (r.row) r.was.forEach((v, i) => cells.set(cellKey(r.row, c.table!.first + i), v));
        if (!gone.delete(r.row)) added.push({ id: c.id, nth, row: r.row, was: r.was });
      }
    });
  }
  return { cells, gone, added };
}

/** Has the next refresh read again from the first row saved to since then, also after the app was closed in between. */
export async function noteSavedRows(since: number): Promise<void> {
  for (const c of await allChanges()) {
    if (c.state !== 'saved' || c.savedAt! < since) continue;
    for (const { row } of [...c.cells, ...(c.rows ?? [])]) if (row) noteWritten(`${tab(c.tab)}!A${row}`);
  }
}

// ---------- what a cell holds ----------

export function sameCell(a: Raw | undefined, b: Raw | undefined): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  const [x, y] = [Number(a), Number(b)];
  if (!Number.isNaN(x) && !Number.isNaN(y)) return Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x));
  return asText(a) === asText(b);
}

/** A checkbox in the sheet holds TRUE or FALSE. */
export const asText = (v: unknown): string => (typeof v === 'boolean' ? String(v).toUpperCase() : String(v));

const DATE_LIKE = /^(\d{1,2}[\s.-]*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.,-]*\d{0,4}([\s.,-]*\d{2,4})?$/i;
const two = (n: number) => String(n).padStart(2, '0');

/** A day, a time or both as you would type it. As a bare number when it isn't a whole second, which its cell shows the right way too. */
function whenValue(as: 'date' | 'datetime' | 'time', n: number): string | number {
  const s = Math.round((n - Math.floor(n)) * 86400);
  if (Math.abs((n - Math.floor(n)) * 86400 - s) > 1e-2 || s === 86400 || (as === 'time' ? n < 0 || n >= 1 : n < 1) || (as === 'date' && s)) return n;
  const at = `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}${s % 60 ? `:${two(s % 60)}` : ''}`;
  return as === 'time' ? at : as === 'date' ? serialToIso(n) : `${serialToIso(n)} ${at}`;
}

/**
 * What to send so that the cell ends up holding `v`. Sheets reads what it gets
 * as if you typed it. A percentage goes as "21.4%", a date as 2026-12-17, which
 * also gives the cell its format, and text that looks like a formula, date or
 * number is marked as text.
 */
export function sheetValue(as: As, v: Raw): string | number {
  if (isBlank(v)) return '';
  if (typeof v === 'number') {
    if (as === 'date' || as === 'datetime' || as === 'time') return whenValue(as, v);
    return as === 'percent' && isFraction(v) ? `${Number((v * 100).toPrecision(12))}%` : v;
  }
  const looksLikeMore = /^[=+\-@']/.test(v) || /^[\s\d.,:/%$€£()+-]+$/.test(v) || /^(true|false)$/i.test(v) || /^\d+(\.\d+)?e[+-]?\d+$/i.test(v) || DATE_LIKE.test(v);
  return looksLikeMore ? `'${v}` : v;
}

const said = (e: Pick<CellEdit, 'as'>, v: Raw) => (isBlank(v) ? 'empty' : typeof v === 'number' ? show({ kind: e.as, places: 2 }, v) : `“${v}”`);

// ---------- working out what to write in Tracking ----------

export interface SheetNow {
  columns: Column[];
  rowOf: Map<IsoDate, number>;
  cell: (row: number, index: number) => OwnCell | undefined;
  /** Columns that one formula at the top fills in. Writing even in an empty cell there breaks it. */
  filled: Set<number>;
}

export interface CellWrite { day: IsoDate; index: number; value: string | number }
type Ended = Pick<Change, 'state' | 'cells' | 'note'> & Partial<Pick<Change, 'rows'>>;

function columnFor(columns: Column[], want: CellEdit['column']): Column | undefined {
  const found = columns.filter((c) => c.name === want.name && c.group === want.group);
  return found.length > 1 ? found.find((c) => c.letter === want.letter) : found[0];
}

/** Changes that must find the cells as you saw them. */
const strict = (kind: Change['kind']) => kind !== 'typed' && kind !== 'pasted';

const isAre = (left: string[]) => `${left.join(' and ')} ${left.length > 1 ? 'are' : 'is'}`;
const stayed = (left: string[]) => `${isAre(left)} worked out by your sheet and stayed as ${left.length > 1 ? 'they were' : 'it was'}.`;

/**
 * Goes through the changes in the order they were made, each on top of the
 * ones before, and works out how each ends and which cells to write.
 */
export function planCells(changes: Change[], sheet: SheetNow): { done: Map<string, Ended>; writes: CellWrite[] } {
  const done = new Map<string, Ended>();
  const now = new Map<string, { day: IsoDate; index: number; as: As; v: Raw }>();
  const original = (day: IsoDate, index: number) => {
    const row = sheet.rowOf.get(day);
    return row == null ? undefined : sheet.cell(row, index);
  };
  const holds = (day: IsoDate, index: number): Raw => { const mine = now.get(cellKey(day, index)); return mine ? mine.v : original(day, index)?.v ?? null; };

  for (const c of changes) {
    const refuse = (note: string) => done.set(c.id, { state: 'refused', cells: c.cells, note });
    const cells = c.cells.map((e) => ({ e, index: columnFor(sheet.columns, e.column)?.index }));
    const lost = cells.find((x) => x.index == null && !x.e.quiet);
    if (lost) { refuse(`Your sheet has no column “${lost.e.column.name}” any more.`); continue; }
    // A column the sheet works out itself is left alone, on both days of a move.
    const worked = new Set(cells.filter((x) => x.index != null && (sheet.filled.has(x.index) || original(x.e.day, x.index)?.auto)).map((x) => x.index));
    const mine = cells.filter((x): x is { e: CellEdit; index: number } => x.index != null && !worked.has(x.index));
    const left = [...new Set(cells.filter((x) => worked.has(x.index) && !x.e.quiet).map((x) => x.e.label))];
    if (!mine.some((x) => !x.e.quiet)) { refuse(`${isAre(left)} worked out by your sheet, so nothing was changed.`); continue; }
    const had = mine.map((x) => holds(x.e.day, x.index));
    const notes = left.length ? [stayed(left)] : [];
    // Saved before, when the answer never came back: there's nothing left to write.
    const already = mine.every((x, i) => sameCell(had[i], x.e.after));
    const other = mine.findIndex((x, i) => !x.e.quiet && !sameCell(had[i], x.e.before));
    if (!already && other >= 0) {
      const { e } = mine[other];
      if (strict(c.kind)) { refuse(`${e.label} on ${formatWithDay(e.day)} has changed since: it's ${said(e, had[other])} now.`); continue; }
      if (mine.length === 1 || c.kind === 'typed') notes.push(`It was ${said(e, had[other])} in your sheet by then.`);
    }
    for (const x of mine) now.set(cellKey(x.e.day, x.index), { day: x.e.day, index: x.index, as: x.e.as, v: x.e.after });
    done.set(c.id, {
      state: 'saved',
      cells: mine.map((x, i) => ({ ...x.e, before: already ? x.e.before : had[i] })),
      ...(notes.length ? { note: notes.join(' ') } : {}),
    });
  }
  const writes = [...now.values()].filter((x) => !sameCell(x.v, original(x.day, x.index)?.v)).map((x) => ({ day: x.day, index: x.index, value: sheetValue(x.as, x.v) }));
  return { done, writes };
}

// ---------- and in the rows of other tabs ----------

export interface TableNow {
  heading: (row: number, index: number) => string;
  cell: (row: number, index: number) => OwnCell | undefined;
  filled: Set<number>;
  /** Where a row is that isn't where it was, when there's exactly one just like it. */
  find?: (was: Raw[], first: number) => number | undefined;
}

export interface RowWrite { row: number; first: number; values: (string | number | null)[] }

/** The same for changes to rows of one other tab. `lost` are the rows that weren't where they were: with `find` they may turn up. */
export function planRows(changes: Change[], sheet: TableNow): { done: Map<string, Ended>; writes: RowWrite[]; lost: { was: Raw[]; first: number }[] } {
  const done = new Map<string, Ended>();
  const now = new Map<string, { row: number; index: number; as: As; v: Raw }>();
  const lost: { was: Raw[]; first: number }[] = [];
  const auto = (row: number, index: number) => sheet.filled.has(index) || !!sheet.cell(row, index)?.auto;
  const holds = (row: number, index: number): Raw => { const mine = now.get(cellKey(row, index)); return mine ? mine.v : sheet.cell(row, index)?.v ?? null; };

  for (const c of changes) {
    const { first, as } = c.table!;
    const refuse = (note: string) => done.set(c.id, { state: 'refused', cells: c.cells, rows: c.rows, note });
    if (!sameHeadings(c.table!, sheet.heading)) { refuse(MOVED); continue; }
    // Also as it was before the changes that wait along with this one: a quick typist makes the next before the last one shows.
    const is = (row: number, want: Raw[]) => want.every((v, i) => auto(row, first + i) || sameCell(holds(row, first + i), v) || (now.has(cellKey(row, first + i)) && sameCell(sheet.cell(row, first + i)?.v, v)));
    const places = new Map<number, number>();
    let already = 0;
    for (const r of c.rows!) {
      const after = c.whole ? r.was.map(() => null) : changed(r, c);
      if (is(r.row, r.was)) places.set(r.row, r.row);
      else if (is(r.row, after)) { places.set(r.row, r.row); already++; }
      else {
        const found = sheet.find?.(r.was, first);
        if (found) places.set(r.row, found);
        else lost.push({ was: r.was, first });
      }
    }
    if (places.size < c.rows!.length) { refuse(`${c.rows!.length > 1 ? 'One of these rows' : 'This row'} has changed or moved in your sheet since, so nothing was changed.`); continue; }
    const rows = c.rows!.map((r) => ({ ...r, row: places.get(r.row)! }));
    if (c.whole) {
      let any = false;
      for (const { row, was } of rows) was.forEach((v, i) => { if (!isBlank(v) && !auto(row, first + i)) { any = true; now.set(cellKey(row, first + i), { row, index: first + i, as: as[i], v: null }); } });
      if (any) done.set(c.id, { state: 'saved', cells: [], rows });
      else refuse('This is worked out by your sheet, so nothing was changed.');
      continue;
    }
    const cells = c.cells.map((e) => ({ ...e, row: places.get(e.row!)! }));
    const mine = cells.filter((e) => !auto(e.row, indexOf(e)));
    const left = [...new Set(cells.filter((e) => !mine.includes(e)).map((e) => e.label))];
    if (!mine.length) { refuse(`${isAre(left)} worked out by your sheet, so nothing was changed.`); continue; }
    if (already < rows.length) for (const e of mine) now.set(cellKey(e.row, indexOf(e)), { row: e.row, index: indexOf(e), as: e.as, v: e.after });
    done.set(c.id, { state: 'saved', cells: mine, rows, ...(left.length ? { note: stayed(left) } : {}) });
  }
  // One stretch per row, with a gap (null) where a cell stays as it is.
  const byRow = new Map<number, { index: number; value: string | number }[]>();
  for (const x of now.values()) if (!sameCell(x.v, sheet.cell(x.row, x.index)?.v)) byRow.set(x.row, [...(byRow.get(x.row) ?? []), { index: x.index, value: sheetValue(x.as, x.v) }]);
  const writes = [...byRow].map(([row, list]): RowWrite => {
    const from = Math.min(...list.map((x) => x.index));
    const values: RowWrite['values'] = Array.from({ length: Math.max(...list.map((x) => x.index)) - from + 1 }, () => null);
    for (const x of list) values[x.index - from] = x.value;
    return { row, first: from, values };
  });
  return { done, writes, lost };
}

const sameHeadings = (t: SeenTable, heading: TableNow['heading']) => !t.head || t.names.every((name, i) => heading(t.head, t.first + i) === name);

// ---------- sending ----------

/** Rows with headings at the top of Tracking (the names are found by "Date" in the first column). */
const HEADINGS = 5;
/** Stretches of rows asked for in one request: each makes its address longer. */
const MOST_PARTS = 40;
/** Rows looked at below the headings to find columns that one formula fills in. */
const TOP = 12;

const headingAt = (rows: unknown[][] | undefined) => (row: number, index: number) => String(rows?.[row - 1]?.[index] ?? '').trim();

/** What some rows hold now, and the columns that one formula fills in, from the first rows under the headings (`head` of them). */
async function readNow(sheetId: string, t: string, first: number, last: number, rows: number[], head: number): Promise<Pick<SheetNow, 'cell' | 'filled'>> {
  const now = new Map<number, OwnCell[]>();
  const filled = new Set<number>();
  const [from, to] = [columnLetter(first), columnLetter(last)];
  const parts = stretches(rows);
  for (let i = 0; i === 0 || i < parts.length; i += MOST_PARTS) {
    const some = parts.slice(i, i + MOST_PARTS);
    const top = i === 0 ? [`${t}!${from}${head + 1}:${to}${head + TOP}`] : [];
    const got = await ownCells(sheetId, [...top, ...some.map(([a, b]) => `${t}!${from}${a}:${to}${b}`)]);
    if (top.length) for (const r of got.shift() ?? []) r.forEach((c, k) => { if (c.auto === 'filled') filled.add(first + k); });
    some.forEach(([a, b], k) => { for (let n = a; n <= b; n++) now.set(n, got[k]?.[n - a] ?? []); });
  }
  return { cell: (row, index) => now.get(row)?.[index - first], filled };
}

const finish = (done: Map<string, Ended>, rowsOf: (e: CellEdit) => number | undefined) => {
  const savedAt = Date.now();
  return update<Change[]>(CELLS_KEY, (list) => (list ?? []).map((c) => {
    const d = done.get(c.id);
    if (!d) return c;
    return { ...c, ...d, cells: d.cells.map((e) => ({ ...e, row: rowsOf(e) })), ...(d.state === 'saved' ? { savedAt } : {}) };
  }));
};

async function sendDays(sheetId: string, waiting: Change[]): Promise<void> {
  const t = tab(TRACKING_TAB);
  const [head, dates] = await batchGet(sheetId, [`${t}!1:${HEADINGS}`, `${t}!A1:A`]);
  const { columns, headerRowCount } = buildHeaderMap(head?.values ?? []);
  const rowOf = new Map<IsoDate, number>();
  (dates?.values ?? []).forEach((r, i) => {
    const d = readDate(r?.[0]);
    if (d) rowOf.set(d, i + 1);
  });
  const edits = waiting.flatMap((c) => c.cells);
  const indexes = edits.map((e) => columnFor(columns, e.column)?.index).filter((i): i is number => i != null);
  const rows = [...new Set(edits.map((e) => rowOf.get(e.day)).filter((r): r is number => r != null))];
  const now = indexes.length ? await readNow(sheetId, t, Math.min(...indexes), Math.max(...indexes), rows, headerRowCount) : { cell: () => undefined, filled: new Set<number>() };

  const { done, writes } = planCells(waiting, { columns, rowOf, ...now });
  // A day without a row gets one at the end, as the day log does.
  const missing = [...new Set(writes.filter((w) => !rowOf.has(w.day)).map((w) => w.day))].sort();
  if (missing.length) {
    const at = rowFromRange(await append(sheetId, `${t}!A:A`, missing.map((d) => [d])));
    if (!at) throw new Error('Could not add a row for this date.');
    missing.forEach((d, i) => rowOf.set(d, at + i));
  }
  // Cells side by side go as one stretch.
  const runs: { row: number; first: number; values: (string | number)[] }[] = [];
  for (const w of writes.map((x) => ({ ...x, row: rowOf.get(x.day)! })).sort((a, b) => a.row - b.row || a.index - b.index)) {
    const run = runs[runs.length - 1];
    if (run?.row === w.row && run.first + run.values.length === w.index) run.values.push(w.value);
    else runs.push({ row: w.row, first: w.index, values: [w.value] });
  }
  await batchUpdateValues(sheetId, runs.map((r) => ({ range: `${t}!${columnLetter(r.first)}${r.row}${r.values.length > 1 ? `:${columnLetter(r.first + r.values.length - 1)}${r.row}` : ''}`, values: [r.values] })));
  await finish(done, (e) => rowOf.get(e.day));
}

/** Everything on a tab, as plain values. */
const whole = async (sheetId: string, t: string, last: number): Promise<unknown[][]> => (await batchGet(sheetId, [`${t}!A1:${columnLetter(last)}`]))[0]?.values ?? [];
/** The rows (from 1) that hold just this, from a column on. `skip` are columns the sheet works out itself. */
const rowsLike = (rows: unknown[][], was: Raw[], first: number, skip: Set<number>) => rows.flatMap((r, i) => (was.every((v, k) => skip.has(first + k) || sameCell((r?.[first + k] ?? null) as Raw, v)) ? [i + 1] : []));

const pastTheEnd = (e: unknown) => e instanceof SheetsError && /exceeds grid limits/i.test(e.message);
const MOVED = 'The columns of this table have changed since. Open it again and do it once more.';

async function sendRows(sheetId: string, waiting: Change[]): Promise<void> {
  const t = tab(waiting[0].tab);
  const first = Math.min(...waiting.map((c) => c.table!.first));
  const last = Math.max(...waiting.map((c) => c.table!.first + c.table!.names.length - 1));
  const head = Math.max(...waiting.map((c) => c.table!.head));
  // A row that was added a moment ago has its number by now.
  const known = await allChanges();
  const changes = waiting.map((c): Change => {
    const put = c.rows!.some((r) => !r.row) && known.find((x) => x.id === (c.of ?? c.undoes))?.rows;
    const nth = c.nth ?? 0;
    return put ? { ...c, rows: c.rows!.map((r, i) => ({ ...r, row: put[nth + i]?.row ?? 0 })), cells: c.cells.map((e) => ({ ...e, row: put[nth]?.row ?? 0 })) } : c;
  });
  const rows = [...new Set(changes.flatMap((c) => c.rows!.map((r) => r.row)).filter(Boolean))];
  const heading = headingAt(head ? (await batchGet(sheetId, [`${t}!A1:${columnLetter(last)}${head}`]))[0]?.values : []);
  // A row past the end: some were deleted, so this one has another number now.
  const nowAt = (list: number[]) => readNow(sheetId, t, first, last, list, head).catch((e) => { if (pastTheEnd(e)) return undefined; throw e; });
  const now = (await nowAt(rows)) ?? (await nowAt([]));
  let plan = planRows(changes, { heading, cell: () => undefined, filled: new Set(), ...now });
  if (plan.lost.length) {
    // Perhaps it only moved: rows were put in or taken out above it.
    const all = await whole(sheetId, t, last);
    const moved = new Map<string, number>();
    for (const { was, first: from } of plan.lost) {
      const at = rowsLike(all, was, from, now?.filled ?? new Set());
      if (at.length === 1) moved.set(JSON.stringify(was), at[0]);
    }
    if (moved.size) {
      const there = await nowAt([...new Set([...rows.filter((r) => r <= all.length), ...moved.values()])]);
      if (there) plan = planRows(changes, { heading, ...there, find: (was) => moved.get(JSON.stringify(was)) });
    }
  }
  await batchUpdateValues(sheetId, plan.writes.map((w) => ({ range: `${t}!${columnLetter(w.first)}${w.row}:${columnLetter(w.first + w.values.length - 1)}${w.row}`, values: [w.values] })));
  await finish(plan.done, (e) => e.row);
}

/** Puts rows in: back where they were when that's still empty, else below the last one. */
async function sendNewRows(sheetId: string, c: Change): Promise<void> {
  const t = tab(c.tab);
  const { head, first, names, as, beside } = c.table!;
  const last = first + names.length - 1;
  const [from, to] = [columnLetter(first), columnLetter(last)];
  const end = (state: 'saved' | 'refused', more: Partial<Ended>) => finish(new Map([[c.id, { state, cells: [], ...more }]]), () => undefined);
  if (!sameHeadings(c.table!, headingAt(head ? (await batchGet(sheetId, [`${t}!A1:${to}${head}`]))[0]?.values : []))) { await end('refused', { note: MOVED }); return; }
  const back = c.rows!.every((r) => r.row);
  const now = (await readNow(sheetId, t, first, last, back ? c.rows!.map((r) => r.row) : [], head).catch((e) => { if (pastTheEnd(e)) return undefined; throw e; })) ?? { cell: () => undefined, filled: new Set<number>() };
  // What you changed in them while this was asking goes along. From here on a change waits until they have their numbers.
  await update<Change[]>(CELLS_KEY, (list) => (list ?? []).map((x) => (x.id === c.id ? { ...x, tried: true } : x)));
  const rows = (await allChanges()).find((x) => x.id === c.id)?.rows;
  // Taken back in the meantime.
  if (!rows) return;
  const auto = (r: SeenRow, i: number) => now.filled.has(first + i) || !!now.cell(r.row, first + i)?.auto;
  const values = (r: SeenRow) => r.was.map((v, i) => (auto(r, i) || isBlank(v) ? null : sheetValue(as[i], v)));
  if (rows.every((r) => values(r).every((v) => v == null))) { await end('refused', { rows, note: 'Nothing was added: it was empty, or your sheet works it out itself.' }); return; }
  const holds = (r: SeenRow, want: (i: number) => Raw) => r.was.every((_, i) => auto(r, i) || sameCell(now.cell(r.row, first + i)?.v, want(i)));
  const there = (r: SeenRow) => holds(r, (i) => r.was[i]);
  if (back && rows.every((r) => there(r) || holds(r, () => null))) {
    await batchUpdateValues(sheetId, rows.filter((r) => !there(r)).map((r) => ({ range: `${t}!${from}${r.row}:${to}${r.row}`, values: [values(r)] })));
    await end('saved', { rows });
    return;
  }
  if (c.tried) {
    // It may have got through the last time, when no answer came back.
    const like = rowsLike(await whole(sheetId, t, last), rows[0].was, first, now.filled);
    if (like.length > (rows[0].twins ?? 0)) { await end('saved', { rows: rows.map((r, i) => ({ ...r, row: like[like.length - 1] + i })) }); return; }
  }
  const at = rowFromRange(await append(sheetId, `${t}!${from}:${to}`, rows.map((r) => r.was.map((v, i) => (now.filled.has(first + i) || isBlank(v) ? null : sheetValue(as[i], v)))), !beside));
  if (!at) throw new Error('Could not add a row.');
  noteWritten(`${t}!A${at}`);
  await end('saved', { rows: rows.map((r, i) => ({ ...r, row: at + i })) });
}

/** Changes that can go together: those of one tab, one after the other. Rows to put in go by themselves. */
function lots(waiting: Change[]): Change[][] {
  const out: Change[][] = [];
  for (const c of waiting) {
    const last = out[out.length - 1];
    if (last && last[0].tab === c.tab && c.whole !== 'in' && last[0].whole !== 'in') last.push(c);
    else out.push([c]);
  }
  return out;
}

/** Sends waiting changes, one lot at a time. When Google won't take a lot, each is tried on its own, so one bad change can't hold up the rest. */
async function sendAll(sheetId: string): Promise<Change[]> {
  const waiting = await waitingChanges();
  const send = (lot: Change[]) => (lot[0].whole === 'in' ? sendNewRows(sheetId, lot[0]) : lot[0].table ? sendRows(sheetId, lot) : sendDays(sheetId, lot));
  const wontTake = (e: unknown) => e instanceof SheetsError && e.status === 400;
  for (const lot of lots(waiting)) {
    try {
      await send(lot);
    } catch (e) {
      if (!wontTake(e)) throw e;
      for (const c of lot) {
        try { await send([c]); } catch (e1) {
          if (!wontTake(e1)) throw e1;
          await update<Change[]>(CELLS_KEY, (list) => (list ?? []).map((x) => (x.id === c.id ? { ...x, state: 'refused', note: `Google wouldn't take it: ${(e1 as Error).message}` } : x)));
        }
      }
    }
  }
  const sent = new Set(waiting.map((c) => c.id));
  return (await allChanges()).filter((c) => sent.has(c.id));
}

let turn: Promise<unknown> = Promise.resolve();

/** Sends what's waiting to the sheet and says how each change ended. What can't be sent now stays on this device. */
export function sendCells(sheetId: string): Promise<Change[]> {
  const p = turn.then(() => sendAll(sheetId));
  turn = p.catch(() => {});
  return p;
}
