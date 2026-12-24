// What google/sheets.ts does with your Google sheet, done with your own
// database: the same functions, for when that leads. source.ts picks one of the
// two, so every way of reading and saving in the app stays as it is.
//
// This device keeps a copy of the tabs it uses (ownRead.ts). Before anything is
// read, one short request brings that copy up to date, and the cells come from
// it. What you enter is turned into what the sheet would have stored
// (entered.ts), and the server puts it in the right place (server/edit.ts).

import { del, get, set } from 'idb-keyval';
import type { Edit, Edited } from '../../server/edit';
import { SheetsError, tab as quoted, type NewColumn, type OwnCell, type Render, type ValueRange } from '../google/sheets';
import { APP_TAB, parseAppTab, type AppFacts } from './appTab';
import { Refused, call, inPacks, tidyRow, type Cell } from './database';
import { todayIso } from './dates';
import { asStored, formatOf } from './entered';
import { columnLetter, columnNumber } from './headers';
import { LeadChanged } from './leads';
import { OWN_KEY, complete, copyOf, follow, isHere, readTabs, shownOf, type OwnCopy } from './ownRead';
import { workOut, type WorkedOut } from './ownSums';
import { SNAPSHOT_KEY, type Snapshot } from './snapshot';
import type { Format } from './tables';
import { TRACKING_TAB } from './tracking';

// ---------- this device's copy ----------

let own: OwnCopy | undefined;

const read = (key: string) => get<Snapshot>(key).catch(() => undefined);
/** The copy kept here: of the last refresh, or else of the daily check from before the database led. */
async function kept(): Promise<OwnCopy> {
  const last = await read(SNAPSHOT_KEY);
  return copyOf(last?.own ? last : await read(OWN_KEY));
}

/** Forgets the copy, for signing out. */
export const forgetOwn = () => { own = undefined; };

let turn: Promise<unknown> = Promise.resolve();
/** One at a time, so that what's being read isn't brought up to date half way. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work);
  turn = mine.catch(() => {});
  return mine;
}

/** A range such as 'Tracking'!A3:F9 as rows and columns from 0, the last ones not included. Without an end it goes on to column ZZ, or to the last row. */
interface Place { name: string; left: number; right: number; top: number; bottom: number }

const WIDEST = columnNumber('ZZ');
const allOf = (name: string) => `${quoted(name)}!A1:ZZ`;

export function placeOf(range: string): Place {
  const [, name, c0, r0, colon, c1, r1] = range.match(/^'((?:[^']|'')*)'!([A-Z]*)(\d*)(:?)([A-Z]*)(\d*)$/) ?? [];
  if (name == null) throw new SheetsError(`Unable to parse range: ${range}`, 400);
  const left = c0 ? columnNumber(c0) - 1 : 0;
  const top = r0 ? Number(r0) - 1 : 0;
  return { name: name.replace(/''/g, "'"), left, top, right: !colon ? left + 1 : c1 ? columnNumber(c1) : WIDEST, bottom: !colon ? top + 1 : r1 ? Number(r1) : Infinity };
}

/** Uses the copy once it's up to date and has these ranges in it. */
const withCopy = <T>(ranges: string[], use: (copy: OwnCopy, places: Place[]) => T): Promise<T> => inTurn(async () => {
  const copy = (own ??= await kept());
  await follow(copy);
  const places = ranges.map(placeOf);
  const lost = places.findIndex((p) => !copy.tabs.includes(p.name));
  if (lost >= 0) throw new SheetsError(`Unable to parse range: ${ranges[lost]}`, 400);
  const part = (p: Place) => ({ name: p.name, range: `${quoted(p.name)}!A1:${columnLetter(p.right - 1)}${p.bottom === Infinity ? '' : p.bottom}` });
  for (;;) {
    const missing = new Set(places.filter((p) => !isHere(copy, part(p))).map((p) => p.name));
    if (!missing.size) return use(copy, places);
    // All of the tab, so that it isn't read again for the next range.
    await readTabs(copy, [...missing].map((name) => ({ name, range: allOf(name) })));
    // What was saved while it was being read.
    await follow(copy);
  }
});

// ---------- reading ----------

/** Stands for a formula in a cell that the app works out: whoever asks for formulas only wants to know that there is one. */
const FORMULA = '=';

export async function batchGet(_id: string, ranges: string[], render: Render = 'UNFORMATTED_VALUE'): Promise<ValueRange[]> {
  if (!ranges.length) return [];
  return withCopy(ranges, (copy, places) => {
    const worked = render === 'FORMULA' ? workOut(copy.rows) : undefined;
    return places.map(({ name, left, right, top, bottom }, i) => {
      const values = copy.rows.get(name)!.slice(top, bottom).map((r, k) => {
        const cells = r.slice(left, right);
        return tidyRow(worked ? cells.map((v, c) => (worked.has(name, top + k + 1, left + c) ? FORMULA : v)) : cells);
      });
      while (values.length && !values[values.length - 1].length) values.pop();
      return { range: ranges[i], values };
    });
  });
}

const plain = (v: unknown) => (typeof v === 'boolean' ? String(v).toUpperCase() : v == null || v === '' ? null : (v as string | number));

/** The same cells with what's known about them: whether something else fills them in, and how they're shown. */
export async function ownCells(_id: string, ranges: string[]): Promise<OwnCell[][][]> {
  if (!ranges.length) return [];
  return withCopy(ranges, (copy, places) => {
    const worked = workOut(copy.rows);
    const facts = parseAppTab(copy.rows.get(APP_TAB) ?? []).columns;
    return places.map(({ name, left, right, top, bottom }) => {
      const rows = copy.rows.get(name)!;
      const end = right < WIDEST ? right : Math.max(left, ...rows.slice(top, bottom).map((r) => r.length));
      const count = (bottom < Infinity ? bottom : rows.length) - top;
      return Array.from({ length: Math.max(0, count) }, (_, k) => Array.from({ length: end - left }, (_, c): OwnCell => {
        const [row, column] = [top + k + 1, left + c];
        const v = plain(rows[row - 1]?.[column]);
        const { format, filled } = facts.get(name)?.get(column) ?? {};
        // A day in Tracking keeps its date: with another one, everything on that row would move.
        const auto = filled ? 'filled' : worked.has(name, row, column) || (name === TRACKING_TAB && column === 0 && typeof v === 'number') ? 'formula' : undefined;
        return { v, ...(auto ? { auto } : {}), ...(format ? { format } : {}) };
      }));
    });
  });
}

export const sheetTitles = (_id: string): Promise<string[]> => withCopy([], (copy) => [...copy.tabs]);

/** What the app keeps for itself in the database, and which cells it works out. Only right after a refresh: that reads all it takes. */
export const ownFacts = (): Promise<{ facts: AppFacts; has: WorkedOut['has'] }> => withCopy([], ({ rows }) => ({ facts: parseAppTab(rows.get(APP_TAB) ?? []), has: workOut(rows).has }));

/** Whether there's something that the sheet hasn't got yet, as far as this device knows. */
export const sheetIsBehind = (): boolean => !!own?.inSheet && own.inSheet.mark !== own.mark;

/** The last change there is. Undefined when that can't be told now. */
export const sheetModified = (_id: string): Promise<string | undefined> => withCopy([], (copy): string | undefined => copy.mark).catch(() => undefined);

// ---------- saving ----------

/** What goes in one request: that much is all saved, or nothing of it. */
const PART_ROWS = 500;
const PART_CHARS = 200_000;

const inParts = (edits: Edit[]): Edit[][] => inPacks(
  edits.flatMap((e): Edit[] => (e.do === 'add' ? Array.from({ length: Math.ceil(e.rows.length / PART_ROWS) }, (_, i) => ({ ...e, rows: e.rows.slice(i * PART_ROWS, (i + 1) * PART_ROWS) })) : [e])),
  (e) => Math.max((e.do === 'add' ? e.rows.length : 1) / PART_ROWS, JSON.stringify(e).length / PART_CHARS), 1,
);

/** Saves it in the database. Gives the number of the first new row for each time rows are added. */
export async function save(edits: Edit[]): Promise<number[]> {
  const added: number[] = [];
  for (const part of inParts(edits)) {
    try {
      added.push(...(await call<Edited>('edit', { id: crypto.randomUUID(), edits: part })).added);
    } catch (e) {
      // As when the sheet won't take something.
      throw e instanceof Refused ? new SheetsError(e.message, 400) : e;
    }
  }
  return added;
}

/** null leaves a cell as it is, as in the sheet. */
const stored = (line: unknown[]): (Cell | null)[] => line.map((v) => (v == null ? null : asStored(v)));

/** Notes how columns of a tab show what's in them. */
const withFormats = (formats: [tab: string, column: number, format: Format][]): Edit[] =>
  (formats.length ? [{ do: 'tab', tab: APP_TAB }, { do: 'add', tab: APP_TAB, first: 0, rows: formats.map((f) => ['column', ...f]) }] : []);

/**
 * The same for columns that get their first date, time or share of 100 with
 * this: the sheet gives such a cell its format by itself. Once there's
 * something in a column, it isn't up to what is entered next.
 */
function newFormats(entered: { name: string; left: number; values: unknown[][] }[]): Edit[] {
  if (!own) return [];
  const copy = own;
  const known = parseAppTab(copy.rows.get(APP_TAB) ?? []).columns;
  const found = new Map<string, [string, number, Format]>();
  for (const { name, left, values } of entered) {
    const there = copy.rows.get(name);
    // Not looked at yet, so there's no telling. A tab that isn't there at all has just been made.
    if (!there && copy.tabs.includes(name)) continue;
    for (const line of values) {
      line.forEach((v, i) => {
        const [column, format] = [left + i, formatOf(v)];
        const key = `${column} ${name}`;
        if (!format || found.has(key) || known.get(name)?.get(column)?.format) return;
        if (!there?.slice(1).some((r) => (r[column] ?? '') !== '')) found.set(key, [name, column, format]);
      });
    }
  }
  return withFormats([...found.values()]);
}

/** From this many rows on it's worth looking first which of them would change. */
const MANY = 200;

export async function batchUpdateValues(_id: string, data: { range: string; values: unknown[][] }[]): Promise<void> {
  const entered = data.map(({ range, values }) => ({ ...placeOf(range), values }));
  let edits = entered.flatMap(({ name, left, top, values }) =>
    values.map((line, i) => ({ do: 'set' as const, tab: name, row: top + 1 + i, first: left, cells: stored(line) }))).filter((e) => e.cells.some((v) => v !== null));
  if (edits.length > MANY) {
    edits = await withCopy([...new Set(edits.map((e) => allOf(e.tab)))], ({ rows }) =>
      edits.filter((e) => e.cells.some((v, i) => v !== null && v !== (rows.get(e.tab)![e.row - 1]?.[e.first + i] ?? ''))));
  }
  await save([...edits, ...newFormats(entered)]);
}

export async function append(_id: string, range: string, values: unknown[][], insert = true): Promise<string> {
  const { name, left, right } = placeOf(range);
  // The new rows go below everything on the tab. For one column, or beside another table, only these columns say where that is.
  const last = insert && right - left > 1 ? undefined : right - 1;
  const [row] = await save([{ do: 'add', tab: name, first: left, last, rows: values.map(stored) }, ...newFormats([{ name, left, values }])]);
  return `${quoted(name)}!${columnLetter(left)}${row}:${columnLetter(left + Math.max(1, ...values.map((v) => v.length)) - 1)}${row + values.length - 1}`;
}

export async function addTab(_id: string, title: string): Promise<void> {
  await save([{ do: 'tab', tab: title }]);
}

/** There's always room. */
export async function ensureColumns(_id: string, _title: string, _columns: number, _rows = 0): Promise<void> {}

export async function addColumn(_id: string, title: string, { index, head, name, band, format }: NewColumn): Promise<boolean> {
  const rows = await withCopy([allOf(title)], (copy) => copy.rows.get(title)!).catch((e) => {
    if (e instanceof SheetsError) throw new Error(`There is no tab “${title}” any more.`);
    throw e;
  });
  if (rows.some((r) => r.slice(index).some((v) => v != null && v !== ''))) return false;
  const put = (row: number, v: string) => ({ do: 'set' as const, tab: title, row, first: index, cells: [v] });
  await save([
    put(head, name),
    ...(band ? [put(1, band)] : []),
    ...withFormats(format ? [[title, index, format.type]] : []),
  ]);
  return true;
}

// ---------- everything the app shows ----------

/** Works out what follows from what was saved, and saves that too. Gives the copy as it should be shown. */
async function settle(copy: OwnCopy, keep: () => Promise<void>): Promise<OwnCopy> {
  let found;
  // A rule that trips over something odd must never stop the app from opening.
  try { found = workOut(copy.rows); } catch (e) { console.error('sums', e); return copy; }
  if (!found.edits.length) return copy;
  try {
    await save(found.edits);
    await complete(copy, keep);
    return copy;
  } catch (e) {
    if (e instanceof LeadChanged) throw e;
    // Shown all the same. It's saved with the next refresh.
    return { ...copy, rows: new Map([...copy.rows, ...found.rows]) };
  }
}

/** Reads what the app shows. With `full`, every row again instead of only what changed. */
export const fetchOwn = (full = false): Promise<Snapshot> => inTurn(async () => {
  const started = Date.now();
  const before = await read(SNAPSHOT_KEY);
  const copy = (own = full ? copyOf(undefined) : own ?? await kept());
  const kind = copy.rows.size ? 'quick' : 'full';
  const asIs = (c: OwnCopy): Snapshot => ({ ...shownOf(c, kind, started), fullReadAt: Date.now(), modifiedTime: c.mark });
  const keep = () => set(OWN_KEY, asIs(copy)).catch(() => {});
  const asked = await complete(copy, keep);
  const shown = await settle(copy, keep);
  const snapshot = asIs(shown);
  const again = !before?.own || before.own.mark !== copy.mark || todayIso(new Date(before.fullReadAt ?? 0)) !== todayIso();
  if (asked || again) await set(SNAPSHOT_KEY, shown === copy ? snapshot : asIs(copy)).catch(() => {});
  // What was kept in between, or for the daily check, has done its work.
  if (full || !before?.own) await del(OWN_KEY).catch(() => {});
  return snapshot;
});
