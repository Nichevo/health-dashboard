// Handing over from your Google sheet to your own database, and going back.
//
// Before the database can lead it has to hold everything the sheet holds. It
// also has to know what only the sheet knew until then: how each column shows
// its numbers, which cells you changed by hand where a formula was, and the
// words tidied in meal notes. That's kept in a tab of the app's own (appTab.ts).
// Getting that ready changes nothing for you, so it can be tried at any time.

import { FEED_COLUMNS } from '../../server/feed';
import type { Leads } from '../../server/leads';
import { SUMS_VERSION } from '../calc/sheetSums';
import * as google from '../google/sheets';
import { SheetsError } from '../google/sheets';
import { NotNow, bringUpToDate, lookApart, noted, type Telling } from './apart';
import { APP_TAB, appTabRows, type AppFacts, type KnownColumn } from './appTab';
import { bringAcross, byNumber, call, diffRows, inTurn, readDatabase, readOverview, type Rows } from './database';
import { compare, heading } from './databaseSync';
import { todayIso } from './dates';
import { look } from './keepSheet';
import { goBy } from './leads';
import type { TabCopy } from './snapshot';
import { countOff, countSums, holdSums, type Held } from './sumsCheck';
import { factsOf, lately, rowsToLookAt } from './tableRows';
import { headingRow } from './tables';
import { TRACKING_TAB } from './tracking';

/** What getting ready came to. */
export interface Ready {
  /** Tabs that are the same on both sides, and the rows in them. */
  tabs: number;
  rows: number;
  /** Cells that the app works out itself, and those where what you put there by hand stays. */
  worked: number;
  byHand: number;
  /** Columns that only the sheet works out. They keep what's in them now. */
  only: { tab: string; columns: string[] }[];
}

/** What has to be known of a tab to look at its columns: some of its rows, and its headings. */
interface Shape { rows: number[]; headings: string[] }

function shapeOf(rows: Rows): Shape {
  const last = [...rows.keys()].reduce((a, b) => Math.max(a, b), 0);
  const all = Array.from({ length: last }, (_, i) => rows.get(i + 1) ?? []);
  const wide = all.reduce((n, r) => Math.max(n, r.length), 0);
  return { rows: rowsToLookAt(headingRow(all) + 1, all, lately(all)), headings: Array.from({ length: wide }, (_, i) => heading(rows, i)) };
}

/** What the sheet says about the columns of each tab: their formats, and which ones have formulas. */
async function columnsIn(sheet: string, shapes: Map<string, Shape>, { onStep, signal }: Telling): Promise<AppFacts['columns']> {
  const out: AppFacts['columns'] = new Map();
  for (const [name, { rows, headings }] of shapes) {
    signal?.throwIfAborted();
    onStep?.({ tab: name, index: out.size, of: shapes.size, doing: 'looking' });
    const cells = headings.length ? await look(sheet, name, rows, 0, headings.length - 1).catch((e) => {
      // A tab without room below its headings: nothing to tell.
      if (e instanceof SheetsError && e.status === 400) return new Map();
      throw e;
    }) : new Map();
    out.set(name, new Map(Object.entries(factsOf(cells)).map(([i, { format, filled, from }]): [number, KnownColumn] => [Number(i), { format, filled, from }])));
  }
  return out;
}

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '');

/** Writes down what the database has to know once it leads. */
async function keepFacts(sheet: string, facts: AppFacts, position: number): Promise<void> {
  const rows = byNumber(appTabRows(facts));
  await inTurn(async () => {
    const had = await readDatabase(APP_TAB);
    await bringAcross(APP_TAB, 5, rows, had, diffRows(rows, had), {});
    await call('note', { tab: APP_TAB, position, rows: rows.size, copied: true, differences: 0, sheet });
  });
}

/** How often it starts again when the sheet changes in the meantime. */
const TRIES = 3;

/**
 * Makes sure that the database has all it takes to lead, and says what that came
 * to. Throws NotNow, with the reason, when something has to be put right first.
 * `copies` is what this device has of the sheet.
 */
export async function getReady(sheet: string, copies: Map<string, TabCopy>, o: Telling = {}): Promise<Ready> {
  for (let tries = 1; tries <= TRIES; tries++) {
    const before = await google.sheetModified(sheet);
    const shapes = new Map<string, Shape>();
    const all = await compare(sheet, copies, { copy: true, onRead: (name, rows) => shapes.set(name, shapeOf(rows)), ...o });
    // A tab that you emptied or took out of the sheet is still in the database. The daily comparison asks what you want with it.
    const same = all.filter((t) => !t.missing && !t.empty);
    const off = same.filter((t) => t.differences);
    if (off.length) throw new NotNow(`Not everything is the same yet, in ${list(off.map((t) => t.name))}. Press Copy and check to see what differs.`);
    const held = await holdSums(sheet, copies);
    const other = held ? countOff(held.other) : 0;
    if (other) throw new NotNow(`The app works out something else than your sheet does in ${other} ${other === 1 ? 'cell' : 'cells'}. That has to be put right first.`);
    const columns = await columnsIn(sheet, shapes, o);
    // With something else in the sheet by now, all of this has to be done again.
    if ((await google.sheetModified(sheet)) !== before) continue;
    await keepFacts(sheet, { columns, byHand: byHandOf(held), words: held?.words, ...(held ? { sums: { version: SUMS_VERSION, row: 1 } } : {}) }, all.length);
    // What the app fills in itself. A new day in Tracking gets its date from it too.
    const mine = new Set([`0 ${TRACKING_TAB}`, ...(held?.sums ?? []).map((s) => `${s.column} ${s.tab}`)]);
    // And what healthsync does, once that comes here itself.
    const { healthsync } = await readOverview(o.signal);
    const theirs = (tab: string, column: number) => !!healthsync && column < (FEED_COLUMNS[tab] ?? 0);
    return {
      tabs: same.length,
      rows: same.reduce((n, t) => n + t.rows, 0),
      worked: held ? countSums(held.sums) - countOff(held.byHand) : 0,
      byHand: held ? countOff(held.byHand) : 0,
      only: [...columns].flatMap(([tab, of]) => {
        const names = [...of].filter(([i, f]) => (f.filled || f.from) && !mine.has(`${i} ${tab}`) && !theirs(tab, i)).map(([i]) => shapes.get(tab)!.headings[i]).filter(Boolean);
        return names.length ? [{ tab, columns: names }] : [];
      }),
    };
  }
  throw new NotNow('Your sheet kept changing while this was going on. Try again when nothing else is being saved.');
}

function byHandOf(held: Held | null): AppFacts['byHand'] {
  const out: AppFacts['byHand'] = new Map();
  for (const { sum: { tab, column }, cells } of held?.byHand ?? []) out.set(tab, (out.get(tab) ?? new Map<number, Set<number>>()).set(column, new Set(cells.map((c) => c.row))));
  return out;
}

/** Tells the database which of the two leads from now on. False when the sheet hasn't got everything yet. */
async function turnTo(leads: Leads): Promise<boolean> {
  const { done } = await call<{ done: boolean }>('lead', { to: leads });
  if (done) goBy(leads);
  return done;
}

/** Gets everything ready, and lets the database lead from then on. */
export async function letDatabaseLead(sheet: string, copies: Map<string, TabCopy>, o: Telling = {}): Promise<Ready> {
  const ready = await getReady(sheet, copies, o);
  await turnTo('database');
  // The two are the same now. So what you still type in the sheet is looked for from tomorrow on.
  await noted({ compared: [], apart: [], daily: { day: todayIso(), taken: [] } }).catch(() => {});
  return ready;
}

/** Goes back to the sheet: that leads again from then on. Throws NotNow when it can't yet. */
export async function letSheetLead(sheet: string, o: Telling = {}): Promise<void> {
  const { apart } = await lookApart(sheet, todayIso(), o);
  const choose = apart.filter((t) => !t.missing).map((t) => t.name);
  if (choose.length) throw new NotNow(`Your sheet has something else in ${list(choose)}. Choose which of the two is right first.`);
  for (let tries = 1; tries <= TRIES; tries++) {
    if (await turnTo('sheet')) return;
    // Something was saved in between.
    await bringUpToDate(sheet);
  }
  throw new NotNow('Something else is being saved at the moment. Try again in a minute.');
}
