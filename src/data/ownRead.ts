// Everything the app shows, read from your own database instead of the sheet.
//
// The first time, a device reads all rows of the tabs the app uses. After that
// it keeps them and only asks for the rows that were saved since, so a refresh
// is one short request (server/changes.ts). While the sheet leads, this is only
// held against it (ownCheck.ts). When the database does, ownSheet.ts uses it.

import { call, readDatabase, tidyRow, type Row } from './database';
import { SETTINGS_TAB, parseSettings } from './settings';
import { allRanges, sizeOf, snapshotOf, tabCopies, type Snapshot } from './snapshot';
import { TRACKING_TAB } from './tracking';
import { databaseLeads, heard } from './leads';
import type { InSheet, Leads } from '../../server/leads';

/** Where it's kept on this device. */
export const OWN_KEY = 'hd.own';

/** Tabs as this device has them from the database. */
export interface OwnCopy {
  /** The last change it has. '' for none yet. */
  mark: string;
  /** Every tab there is. */
  tabs: string[];
  /** The rows of the tabs that are here, row 1 first. A tab that changes gets a new list, so one that's in use stays as it was. */
  rows: Map<string, unknown[][]>;
  /** Which part of those tabs is here, such as 'Plan'!A1:Z120. */
  ranges: Map<string, string>;
  /** How far the sheet is, once the database leads. */
  inSheet?: InSheet | null;
}

/** A part of a tab, such as Plan and 'Plan'!A1:Z120. */
export interface TabPart { name: string; range: string }

interface Changes { leads?: Leads; inSheet?: InSheet | null; mark: string; more: boolean; over?: boolean; tabs: string[]; rows: Record<string, [row: number, cells: Row | null][]> }

/** A tab's rows with some of them changed. Only the part that's in `range` is kept. */
export function withRows(rows: unknown[][], changed: Iterable<[row: number, cells: Row | null]>, range: string): unknown[][] {
  const { columns, lastRow } = sizeOf(range);
  const out = [...rows];
  for (const [n, cells] of changed) {
    if (n > lastRow) continue;
    while (out.length < n) out.push([]);
    out[n - 1] = tidyRow(cells?.slice(0, columns));
  }
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

/** Brings the tabs that are here up to date, and says how many rows had changed. When this device was away for too long, they're gone. */
export async function follow(copy: OwnCopy): Promise<number> {
  let asked = 0;
  for (let more = true; more;) {
    const now = await call<Changes>('changes', { mark: copy.mark, tabs: [...copy.rows.keys()] });
    heard(now.leads);
    if (now.over) copy.rows.clear();
    for (const [name, changed] of Object.entries(now.rows)) {
      copy.rows.set(name, withRows(copy.rows.get(name)!, changed, copy.ranges.get(name)!));
      asked += changed.length;
    }
    ({ mark: copy.mark, tabs: copy.tabs, inSheet: copy.inSheet, more } = now);
  }
  return asked;
}

/** Tabs read at the same time. */
const AT_ONCE = 4;

/** Reads these parts of tabs whole, and says how many rows that took. `after` hears it each time a tab is in. */
export async function readTabs(copy: OwnCopy, parts: TabPart[], after: (rows: number) => Promise<void> = async () => {}): Promise<number> {
  const next = parts.values();
  let asked = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const { name, range } of next) {
      const all = await readDatabase(name, { everyday: databaseLeads() });
      copy.rows.set(name, withRows([], all, range));
      copy.ranges.set(name, range);
      asked += all.size;
      await after(all.size);
    }
  }));
  return asked;
}

/** Whether at least this part of a tab is here. */
export function isHere(copy: OwnCopy, { name, range }: TabPart): boolean {
  if (!copy.rows.has(name)) return false;
  const [have, want] = [sizeOf(copy.ranges.get(name)!), sizeOf(range)];
  return have.columns >= want.columns && have.lastRow >= want.lastRow;
}

/** That part's rows. When no more than that is here, it's the very list. */
function rowsOf(copy: OwnCopy, { name, range }: TabPart): unknown[][] {
  const rows = copy.rows.get(name)!;
  return copy.ranges.get(name) === range ? rows : withRows([], rows.map((r, i) => [i + 1, r as Row]), range);
}

/** The copy that a snapshot was made from. */
export const copyOf = (s: Snapshot | undefined): OwnCopy => {
  const ranges = new Map(Object.entries(s?.own?.ranges ?? {}));
  return { mark: s?.own?.mark ?? '', tabs: s?.tabs ?? [], ranges, rows: new Map(s ? [...tabCopies(s)].flatMap(([name, c]) => (ranges.has(name) ? [[name, c.rows]] : [])) : []) };
};

/** Rows with headings at the top of Tracking. */
const HEADINGS = 5;
/** The first time, what's there is kept after every so many rows, so closing the app half way isn't starting again. */
const KEEP_AFTER = 15_000;

/** The parts of tabs that the app shows, by the tab names in Settings. */
const partsShown = (copy: OwnCopy) => allRanges(parseSettings(copy.rows.get(SETTINGS_TAB) ?? []).tabs, copy.tabs);

/** A copy as the app shows it. `kind` and `started` say how the read that made it went. */
export function shownOf(copy: OwnCopy, kind: 'full' | 'quick', started: number): Snapshot {
  const parts = partsShown(copy).filter((p) => isHere(copy, p));
  const at = Date.now();
  return snapshotOf(new Map(parts.map((p) => [p.name, rowsOf(copy, p)])), {
    loadedAt: at,
    header: (copy.rows.get(TRACKING_TAB) ?? []).slice(0, HEADINGS),
    tabs: copy.tabs,
    lastRead: { kind, ms: at - started, bytes: 0, at },
    own: { mark: copy.mark, ranges: Object.fromEntries(parts.map((p) => [p.name, p.range])) },
  });
}

/** Brings a copy up to date, with everything in it that the app shows, and says how many rows had to be asked for. `keep` hears it now and then when that's a lot. */
export async function complete(copy: OwnCopy, keep: () => Promise<void>): Promise<number> {
  /** What isn't here yet, or not as much of it as the app reads now. */
  const missing = () => {
    const all = partsShown(copy).filter((p) => !isHere(copy, p));
    // Which tabs there are is in Settings, so that one goes first.
    return all.some((p) => p.name === SETTINGS_TAB) ? all.filter((p) => p.name === SETTINGS_TAB) : all;
  };
  let since = 0;
  const kept = async (rows: number) => {
    since += rows;
    if (since < KEEP_AFTER) return;
    since = 0;
    await keep();
  };
  let asked = await follow(copy);
  for (let parts = missing(); parts.length; parts = missing()) {
    asked += await readTabs(copy, parts, kept);
    // What was saved while they were being read.
    asked += await follow(copy);
  }
  return asked;
}

/**
 * What the database has now, and how many rows had to be asked for. `prev` is
 * what this device got from it last time, or what `keep` was given when it
 * didn't get to the end.
 */
export async function readOwn(prev: Snapshot | undefined, keep: (s: Snapshot) => Promise<void>): Promise<{ snapshot: Snapshot; asked: number }> {
  const started = Date.now();
  const copy = copyOf(prev);
  const shown = () => shownOf(copy, prev?.own ? 'quick' : 'full', started);
  const asked = await complete(copy, () => keep(shown()));
  const snapshot = shown();
  await keep(snapshot);
  return { snapshot, asked };
}
