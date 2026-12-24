import { vi } from 'vitest';
import type { Row } from '../src/data/database';
import { rowDate } from '../src/data/dates';
import type { Model } from '../src/data/store';
import { fakeGoogle, type Google } from './google';
import { keepStorage, world } from './world';

// The same thing done twice: once with a made-up Google sheet, and once with
// the dashboard's own database while that leads. What both hold after it has to
// be the same, cell by cell. So has the sheet that is kept up to date from the
// database.

export const ID = 'made-up-sheet';
export type Tabs = Record<string, unknown[][]>;

export interface Side {
  leads: 'sheet' | 'database';
  store: typeof import('../src/data/store');
  cells: typeof import('../src/data/cells');
  source: typeof import('../src/data/source');
  tableRows: typeof import('../src/data/tableRows');
  /** What the app shows now, freshly read. */
  model: () => Promise<Model>;
  /** Every tab as it is there. */
  tabs: () => Tabs;
  /** Every tab as it is in the sheet, or in the database, whichever leads. */
  inSheet: () => Tabs;
  inDatabase: () => Tabs;
  /** Passes on to the sheet what was saved in the database. */
  keep: () => Promise<string>;
  /** Requests to the dashboard's server so far. */
  calls: string[];
  google: Google;
  door: Awaited<ReturnType<typeof world>>['door'];
  sql: Awaited<ReturnType<typeof world>>['d1']['sql'];
  fail: Awaited<ReturnType<typeof world>>['d1']['fail'];
}

const worked = (x: unknown): x is { v: unknown } => !!x && typeof x === 'object';
/** Rows without blanks at the end, and numbers without what a computer loses in the last digits. */
const plain = (rows: unknown[][]) => {
  const out = Array.from(rows, (r) => {
    const row = Array.from(r ?? [], (x) => (worked(x) ? x.v : x) ?? '').map((v) => (typeof v === 'number' ? Number(v.toPrecision(12)) : v));
    while (row.length && row[row.length - 1] === '') row.pop();
    return row;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
};

/** The app on a device of its own, with these tabs in the sheet, or in the database while that leads. `idb` is what the device keeps. */
export async function startSide(leads: Side['leads'], tabs: Tabs, idb: Map<string, unknown>): Promise<Side> {
  vi.resetModules();
  idb.clear();
  const kept = keepStorage();
  if (leads === 'database') kept.set('hd.leads', 'database');
  const { door, d1, calls } = await world();
  const site = globalThis.fetch;
  const google = fakeGoogle(tabs);
  const toGoogle = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (/^\/api\/|\/cdn-cgi\//.test(String(url)) && !google.down ? site : toGoogle)(url, init));
  if (leads === 'database') {
    await fillDatabase(door, tabs);
    await door('lead', { to: 'database' });
    // The app's own tab is only in the database.
    delete tabs._app;
  }
  const store = await import('../src/data/store');
  const model = async () => {
    // From the sheet, a tab that was just made shows once the list of tabs is read again.
    const last = idb.get('hd.snapshot') as object | undefined;
    if (last && leads === 'sheet') idb.set('hd.snapshot', { ...last, tabsReadAt: 0 });
    return store.buildModel(await store.fetchSnapshot(ID));
  };
  const inSheet = () => Object.fromEntries(Object.entries(tabs).map(([name, rows]) => [name, plain(rows)]));
  const inDatabase = () => {
    const out: Tabs = Object.fromEntries((d1.sql('SELECT name FROM tabs ORDER BY position') as { name: string }[]).map((t) => [t.name, []]));
    for (const r of d1.sql('SELECT tab, row_no, cells FROM sheet_rows') as { tab: string; row_no: number; cells: string }[]) out[r.tab][r.row_no - 1] = JSON.parse(r.cells);
    return Object.fromEntries(Object.entries(out).map(([name, rows]) => [name, plain(rows)]));
  };
  return {
    leads, store, model, calls, google, door, sql: d1.sql, fail: d1.fail, inSheet, inDatabase, tabs: leads === 'sheet' ? inSheet : inDatabase,
    keep: async () => { await model(); return (await import('../src/data/keepSheet')).keepSheet(ID); },
    cells: await import('../src/data/cells'),
    source: await import('../src/data/source'),
    tableRows: await import('../src/data/tableRows'),
  };
}

/** Puts tabs in the database as a copy of the sheet would. */
export async function fillDatabase(door: Side['door'], tabs: Tabs): Promise<void> {
  let position = 0;
  for (const [tab, all] of Object.entries(tabs)) {
    const rows = plain(all).flatMap((cells, i) => (cells.length ? [[i + 1, rowDate(cells as Row), cells]] : []));
    for (let i = 0; i < rows.length; i += 1000) await door('save', { tab, rows: rows.slice(i, i + 1000) });
    await door('note', { tab, position: position++, rows: rows.length, copied: true, differences: 0 });
  }
}

/** What each side holds after the same was done to it, and the sheet that follows the database. `formats` is how the cells of the sheets show their numbers. */
export interface Twice { sheet: Tabs; database: Tabs; kept: Tabs; formats: { sheet: Google['formats']; kept: Google['formats'] } }

/** Does it on both sides. */
export async function twice(tabs: () => Tabs, idb: Map<string, unknown>, doIt: (s: Side) => Promise<unknown>): Promise<Twice> {
  const one = await startSide('sheet', tabs(), idb);
  await doIt(one);
  const sheet = one.tabs();
  const two = await startSide('database', tabs(), idb);
  await doIt(two);
  if (two.google.asked.length || two.google.sent.length) throw new Error('With the database in the lead, nothing should go to the sheet or come from it.');
  const database = two.tabs();
  if ((await two.keep()) !== 'ok') throw new Error('The sheet has not been brought up to date.');
  return { sheet, database, kept: two.inSheet(), formats: { sheet: one.google.formats, kept: two.google.formats } };
}
