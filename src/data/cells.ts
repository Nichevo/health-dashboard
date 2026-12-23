// Changes to single cells of Tracking, as made on the Data page: typed over,
// moved to another day, swapped, cleared, pasted or undone.
//
// Each change is kept on this device first, with what the cells held before.
// That one list is what's waiting to be sent, what can be undone, and what
// "See changes" shows. Before anything is written, the sheet itself is asked
// where the day's row is now and what the cells hold now, so:
// - a change never lands on another day,
// - a cell with a formula is never written over,
// - moving, swapping, clearing and undoing are left undone when the cells no
//   longer hold what you saw. What you typed is saved all the same, and the
//   value it replaced is kept.

import { get, update } from 'idb-keyval';
import { SheetsError, append, batchGet, batchUpdateValues, noteWritten, rowFromRange, tab } from '../google/sheets';
import { isBlank, isFraction, type Raw } from './dailyNumbers';
import { stretches } from './databaseSync';
import { formatWithDay, type IsoDate } from './dates';
import { buildHeaderMap, columnLetter, type Column } from './headers';
import { TRACKING_TAB, readDate } from './tracking';

export const CELLS_KEY = 'hd.cells';

export interface CellEdit {
  day: IsoDate;
  /** The heading of the column, which finds it again if columns are added or moved. */
  column: Pick<Column, 'name' | 'group' | 'letter'>;
  /** For messages: "Body fat". */
  label: string;
  as: 'number' | 'percent' | 'text';
  before: Raw;
  after: Raw;
  /** Goes along when it can (the BMI, worked out from the weight) and is never a reason to stop. */
  quiet?: boolean;
  /** Its row when it was saved. */
  row?: number;
}

export interface Change {
  id: string;
  /** When you made it (ms). */
  at: number;
  tab: string;
  kind: 'typed' | 'pasted' | 'moved' | 'swapped' | 'cleared' | 'undone';
  /** "Thu 17 Dec: body fat changed". */
  what: string;
  cells: CellEdit[];
  /** The change this one puts back. */
  undoes?: string;
  state: 'waiting' | 'saved' | 'refused';
  savedAt?: number;
  /** Why it wasn't saved, or what was different in the sheet by then. */
  note?: string;
}

/** Changes kept on this device to look back at. */
const KEEP = 300;

const trim = (list: Change[]) => {
  let extra = list.length - KEEP;
  return extra <= 0 ? list : list.filter((c) => c.state === 'waiting' || extra-- <= 0);
};

export const allChanges = async (): Promise<Change[]> => (await get<Change[]>(CELLS_KEY).catch(() => undefined)) ?? [];
export const waitingChanges = async (): Promise<Change[]> => (await allChanges()).filter((c) => c.state === 'waiting');

/** Keeps a change on this device, to be sent by the next `sendCells`. */
export async function addChange(c: Pick<Change, 'kind' | 'what' | 'cells' | 'undoes'>, at = Date.now()): Promise<Change> {
  const made: Change = { ...c, id: `${at.toString(36)}${Math.random().toString(36).slice(2, 8)}`, at, tab: TRACKING_TAB, state: 'waiting' };
  await update<Change[]>(CELLS_KEY, (list) => trim([...(list ?? []), made]));
  return made;
}

/** The change that puts everything back. */
export const undoOf = (c: Change): Pick<Change, 'kind' | 'what' | 'cells' | 'undoes'> => ({
  kind: 'undone', what: c.what, undoes: c.id, cells: c.cells.map((e) => ({ ...e, before: e.after, after: e.before })),
});

/** Whether a change has been put back (and that wasn't put back in turn). */
export const isUndone = (list: Change[], id: string): boolean => list.some((c) => c.undoes === id && c.state !== 'refused' && !isUndone(list, c.id));

// ---------- showing changes the sheet copy doesn't have yet ----------

/** One key per cell: the day and its column's heading. */
export const cellKey = (day: IsoDate, column: Pick<Column, 'name' | 'group'>) => `${day}|${column.group}|${column.name}`;

/** What cells hold after the changes that a copy of the sheet, read from `readFrom` on, can't have yet. */
export function overlayOf(list: Change[], readFrom: number): Map<string, Raw> {
  const out = new Map<string, Raw>();
  for (const c of list) {
    if (c.state === 'refused' || (c.state === 'saved' && c.savedAt! < readFrom)) continue;
    for (const e of c.cells) out.set(cellKey(e.day, e.column), e.after);
  }
  return out;
}

/** The first row saved to since then, so a refresh that only reads recent rows goes back that far. */
export async function firstSavedRow(since: number): Promise<number | undefined> {
  const rows = (await allChanges()).filter((c) => c.state === 'saved' && c.savedAt! >= since).flatMap((c) => c.cells.map((e) => e.row ?? Infinity));
  const first = Math.min(...rows);
  return Number.isFinite(first) ? first : undefined;
}

// ---------- what a cell holds ----------

const isFormula = (v: unknown) => typeof v === 'string' && v.startsWith('=');
const raw = (v: unknown): Raw => (isBlank(v) ? null : typeof v === 'number' ? v : typeof v === 'boolean' ? String(v).toUpperCase() : String(v));

export function sameCell(a: Raw, b: Raw): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  const [x, y] = [Number(a), Number(b)];
  if (!Number.isNaN(x) && !Number.isNaN(y)) return Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x));
  return String(a) === String(b);
}

const DATE_LIKE = /^(\d{1,2}[\s.-]*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.,-]*\d{0,4}([\s.,-]*\d{2,4})?$/i;

/**
 * What to send so that the cell ends up holding `v`. Sheets reads what it gets
 * as if you typed it. A percentage goes as "21.4%", which also gives the cell
 * its format, and text that looks like a formula, date or number is marked as text.
 */
export function sheetValue(as: CellEdit['as'], v: Raw): string | number {
  if (isBlank(v)) return '';
  if (typeof v === 'number') return as === 'percent' && isFraction(v) ? `${Number((v * 100).toPrecision(12))}%` : v;
  const looksLikeMore = /^[=+\-@']/.test(v) || /^[\s\d.,:/%$€£()+-]+$/.test(v) || /^(true|false)$/i.test(v) || /^\d+(\.\d+)?e[+-]?\d+$/i.test(v) || DATE_LIKE.test(v);
  return looksLikeMore ? `'${v}` : v;
}

const said = (e: Pick<CellEdit, 'as'>, v: Raw) => (isBlank(v) ? 'empty' : typeof v === 'number' ? (e.as === 'percent' && isFraction(v) ? `${Number((v * 100).toFixed(2))}%` : String(Number(v.toFixed(2)))) : `“${v}”`);

// ---------- working out what to write ----------

export interface SheetNow {
  columns: Column[];
  rowOf: Map<IsoDate, number>;
  /** What a cell holds, formulas as text. */
  cell: (row: number, index: number) => unknown;
}

export interface CellWrite { day: IsoDate; index: number; value: string | number }

function columnFor(columns: Column[], want: CellEdit['column']): Column | undefined {
  const found = columns.filter((c) => c.name === want.name && c.group === want.group);
  return found.length > 1 ? found.find((c) => c.letter === want.letter) : found[0];
}

/** Changes that must find the cells as you saw them. */
const strict = (kind: Change['kind']) => kind !== 'typed' && kind !== 'pasted';

/**
 * Goes through the changes in the order they were made, each on top of the
 * ones before, and works out how each ends and which cells to write.
 */
export function planCells(changes: Change[], sheet: SheetNow): { done: Map<string, Pick<Change, 'state' | 'cells' | 'note'>>; writes: CellWrite[] } {
  const done = new Map<string, Pick<Change, 'state' | 'cells' | 'note'>>();
  const now = new Map<string, { day: IsoDate; index: number; as: CellEdit['as']; v: Raw }>();
  const original = (day: IsoDate, index: number): unknown => {
    const row = sheet.rowOf.get(day);
    return row == null ? null : sheet.cell(row, index);
  };
  const holds = (day: IsoDate, index: number): Raw => now.get(`${day}|${index}`)?.v ?? (now.has(`${day}|${index}`) ? null : raw(original(day, index)));

  for (const c of changes) {
    const refuse = (note: string) => done.set(c.id, { state: 'refused', cells: c.cells, note });
    const cells = c.cells.map((e) => ({ e, index: columnFor(sheet.columns, e.column)?.index }));
    const lost = cells.find((x) => x.index == null && !x.e.quiet);
    if (lost) { refuse(`Your sheet has no column “${lost.e.column.name}” any more.`); continue; }
    // A column the sheet works out itself is left alone, on both days of a move.
    const worked = new Set(cells.filter((x) => x.index != null && isFormula(original(x.e.day, x.index))).map((x) => x.index));
    const mine = cells.filter((x): x is { e: CellEdit; index: number } => x.index != null && !worked.has(x.index));
    const left = [...new Set(cells.filter((x) => worked.has(x.index) && !x.e.quiet).map((x) => x.e.label))];
    if (!mine.some((x) => !x.e.quiet)) { refuse(`${left.join(' and ')} ${left.length > 1 ? 'are' : 'is'} worked out by your sheet, so nothing was changed.`); continue; }
    const had = mine.map((x) => holds(x.e.day, x.index));
    const notes = left.length ? [`${left.join(' and ')} ${left.length > 1 ? 'are' : 'is'} worked out by your sheet and stayed as ${left.length > 1 ? 'they were' : 'it was'}.`] : [];
    // Saved before, when the answer never came back: there's nothing left to write.
    const already = mine.every((x, i) => sameCell(had[i], x.e.after));
    const other = mine.findIndex((x, i) => !x.e.quiet && !sameCell(had[i], x.e.before));
    if (!already && other >= 0) {
      const { e } = mine[other];
      if (strict(c.kind)) { refuse(`${e.label} on ${formatWithDay(e.day)} has changed since: it's ${said(e, had[other])} now.`); continue; }
      if (mine.length === 1 || c.kind === 'typed') notes.push(`It was ${said(e, had[other])} in your sheet by then.`);
    }
    for (const x of mine) now.set(`${x.e.day}|${x.index}`, { day: x.e.day, index: x.index, as: x.e.as, v: x.e.after });
    done.set(c.id, {
      state: 'saved',
      cells: mine.map((x, i) => ({ ...x.e, before: already ? x.e.before : had[i] })),
      ...(notes.length ? { note: notes.join(' ') } : {}),
    });
  }
  const writes = [...now.values()].filter((x) => !sameCell(x.v, raw(original(x.day, x.index)))).map((x) => ({ day: x.day, index: x.index, value: sheetValue(x.as, x.v) }));
  return { done, writes };
}

// ---------- sending ----------

/** Rows with headings at the top of Tracking (the names are found by "Date" in the first column). */
const HEADINGS = 5;
/** Stretches of rows asked for in one request: each makes its address longer. */
const MOST_PARTS = 40;

async function send(sheetId: string, waiting: Change[]): Promise<void> {
  const t = tab(TRACKING_TAB);
  const [head, dates] = await batchGet(sheetId, [`${t}!1:${HEADINGS}`, `${t}!A1:A`]);
  const { columns } = buildHeaderMap(head?.values ?? []);
  const rowOf = new Map<IsoDate, number>();
  (dates?.values ?? []).forEach((r, i) => {
    const d = readDate(r?.[0]);
    if (d) rowOf.set(d, i + 1);
  });

  // What the cells hold now, formulas as formulas.
  const edits = waiting.flatMap((c) => c.cells);
  const indexes = edits.map((e) => columnFor(columns, e.column)?.index).filter((i): i is number => i != null);
  const first = Math.min(...indexes);
  const rows = [...new Set(edits.map((e) => rowOf.get(e.day)).filter((r): r is number => r != null))];
  const now = new Map<number, unknown[]>();
  if (indexes.length) {
    const parts = stretches(rows);
    const [from, to] = [columnLetter(first), columnLetter(Math.max(...indexes))];
    for (let i = 0; i < parts.length; i += MOST_PARTS) {
      const some = parts.slice(i, i + MOST_PARTS);
      const got = await batchGet(sheetId, some.map(([a, b]) => `${t}!${from}${a}:${to}${b}`), 'FORMULA');
      some.forEach(([a, b], k) => { for (let n = a; n <= b; n++) now.set(n, got[k]?.values?.[n - a] ?? []); });
    }
  }

  const { done, writes } = planCells(waiting, { columns, rowOf, cell: (row, index) => now.get(row)?.[index - first] });
  // A day without a row gets one at the end, as the day log does.
  const missing = [...new Set(writes.filter((w) => !rowOf.has(w.day)).map((w) => w.day))].sort();
  if (missing.length) {
    const at = rowFromRange(await append(sheetId, `${t}!A:A`, missing.map((d) => [d])));
    if (!at) throw new Error('Could not add a row for this date.');
    missing.forEach((d, i) => rowOf.set(d, at + i));
  }
  await batchUpdateValues(sheetId, writes.map((w) => ({ range: `${t}!${columnLetter(w.index)}${rowOf.get(w.day)}`, values: [[w.value]] })));

  const savedAt = Date.now();
  await update<Change[]>(CELLS_KEY, (list) => (list ?? []).map((c) => {
    const d = done.get(c.id);
    if (!d) return c;
    return { ...c, ...d, cells: d.cells.map((e) => ({ ...e, row: rowOf.get(e.day) })), ...(d.state === 'saved' ? { savedAt } : {}) };
  }));
}

/** Sends waiting changes, one lot at a time. When Google won't take a lot, each is tried on its own, so one bad change can't hold up the rest. */
async function sendAll(sheetId: string): Promise<Change[]> {
  const waiting = await waitingChanges();
  if (!waiting.length) return [];
  const wontTake = (e: unknown) => e instanceof SheetsError && e.status === 400;
  try {
    await send(sheetId, waiting);
  } catch (e) {
    if (!wontTake(e)) throw e;
    for (const c of waiting) {
      try { await send(sheetId, [c]); } catch (e1) {
        if (!wontTake(e1)) throw e1;
        await update<Change[]>(CELLS_KEY, (list) => (list ?? []).map((x) => (x.id === c.id ? { ...x, state: 'refused', note: `Google wouldn't take it: ${(e1 as Error).message}` } : x)));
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

/** Has the next refresh read again from the first row saved to since then, also after the app was closed in between. */
export async function noteSavedRows(since: number): Promise<void> {
  const row = await firstSavedRow(since);
  if (row) noteWritten(`${tab(TRACKING_TAB)}!A${row}`);
}
