import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { DeviceCheck } from '../server/database';
import type { Snapshot } from '../src/data/snapshot';
import { keepStorage, world, type Sheet } from './world';

// Reading everything the app shows from the dashboard's own database: a device
// asks only for what changed since last time, and has to end up with the same
// as from the sheet. Google is faked, D1 is Node's SQLite, all data is made up.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

const ID = 'made-up-sheet';
const today = todayIso();
const serial = (back: number) => isoToSerial(addDays(today, -back));
const madeUp = (): Sheet => ({
  Tracking: [['Body'], [], ['Date', 'Weight (Kg)', 'Water', 'Comments'], ...Array.from({ length: 300 }, (_, i) => [serial(299 - i), 80 + (i % 7), 50, i % 9 ? '' : 'late'])],
  Settings: [['key', 'value', 'note'], ['goal_weight', '75']],
  Tests: [['id']],
  // The app reads the first 7 columns of this one, and the first 120 rows of the next.
  'Dashboard feed': [[], ['Date', 'Group', 'Score', '', '', '', '', '', 'Date', 'Other'], ...Array.from({ length: 700 }, (_, i) => [serial(i % 90), 'Hist', i % 10, '', '', '', '', '', serial(i % 90), 'more'])],
  Plan: Array.from({ length: 140 }, (_, i) => (i % 5 ? [`thing ${i}`, 'Daily'] : [])),
  'My Water': [['Date', 'Time', 'Drink', 'ml'], ...Array.from({ length: 30 }, (_, i) => [serial(29 - i), 0.5, 'Tea', 250])],
  // The app doesn't read this one.
  Pantry: [['Food', 'Left'], ['Rice', 3]],
});

let kept: Map<string, string>;
beforeEach(() => {
  vi.resetModules();
  idb.clear();
  kept = keepStorage();
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile', maxTouchPoints: 5 });
  vi.stubGlobal('__BUILD_TIME__', '2026-01-01T00:00:00.000Z');
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** The app on one device, with the sheet copied into the database. */
async function start(sheet: Sheet = madeUp()) {
  const w = await world(sheet);
  const store = await import('../src/data/store');
  const { tabCopies } = await import('../src/data/snapshot');
  const sync = await import('../src/data/databaseSync');
  const db = await import('../src/data/database');
  const { readOwn } = await import('../src/data/ownRead');
  const { checkOwnRead, checkOwnReadIfDue } = await import('../src/data/ownCheck');
  await store.fetchSnapshot(ID);
  await db.run(ID, { copy: true });
  /** What changed in the sheet, brought into the database by this device. */
  const change = async () => { const s = await store.fetchSnapshot(ID, { full: true }); await sync.sendChanges(ID); return s; };
  const read = async (prev?: Snapshot) => {
    w.calls.length = 0;
    const { snapshot, asked } = await readOwn(prev, async () => {});
    return { snapshot, asked, calls: [...w.calls] };
  };
  /** Every tab's rows as the app has them, without blanks at the end. */
  const plain = (s: Snapshot) => Object.fromEntries([...tabCopies(s)].map(([name, c]) => {
    const rows = c.rows.map((r) => db.tidyRow(r));
    while (rows.length && !rows[rows.length - 1].length) rows.pop();
    return [name, rows];
  }));
  return { ...w, sheet, store, tabCopies, sync, db, change, read, plain, checkOwnRead, checkOwnReadIfDue };
}

describe('asking what changed', () => {
  const ask = async (w: { door: (a: string, b: unknown) => Promise<Response> }, mark: string, tabs = ['Log']) => (await (await w.door('changes', { mark, tabs })).json()) as { mark: string; more: boolean; over?: boolean; tabs: string[]; rows: Record<string, unknown[]> };

  it('gives the rows saved since then as they are now, of the tabs that are asked for', async () => {
    const w = await world();
    const first = await ask(w, '');
    expect(first).toEqual({ leads: 'sheet', inSheet: null, mark: '0', more: false, over: true, tabs: [], rows: {} });
    await w.door('save', { tab: 'Log', rows: [[1, null, ['Date', 'Kg']], [2, '2026-01-05', [46027, 80.1]]] });
    await w.door('save', { tab: 'Other', rows: [[1, null, ['x']]] });
    const second = await ask(w, first.mark);
    expect(second).toMatchObject({ more: false, rows: { Log: [[1, ['Date', 'Kg']], [2, [46027, 80.1]]] } });
    expect([second.over, second.rows.Other]).toEqual([undefined, undefined]);
    // Nothing since.
    expect(await ask(w, second.mark)).toEqual({ leads: 'sheet', inSheet: null, mark: second.mark, more: false, tabs: [], rows: {} });
    // Changed twice and removed: once each, as they are now.
    await w.door('save', { tab: 'Log', rows: [[2, '2026-01-05', [46027, 79.9]]] });
    await w.door('save', { tab: 'Log', rows: [[2, '2026-01-05', [46027, 79.8]]], gone: [1] });
    expect((await ask(w, second.mark)).rows).toEqual({ Log: [[2, [46027, 79.8]], [1, null]] });
  });

  it('gives a lot in parts', async () => {
    const w = await world();
    const { mark } = await ask(w, '');
    for (let i = 0; i < 4; i++) await w.door('save', { tab: 'Log', rows: Array.from({ length: 300 }, (_, k) => [i * 300 + k + 1, null, [`row ${i * 300 + k + 1}`]]) });
    const seen = new Set<number>();
    let at = mark;
    let parts = 0;
    for (let more = true; more; parts++) {
      const now = await ask(w, at);
      for (const [n] of now.rows.Log as [number][]) seen.add(n);
      ({ mark: at, more } = now);
    }
    expect([seen.size, parts]).toEqual([1200, 2]);
  });

  it('has a device read everything again when it was away for too long, or the database was set back', async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await w.door('save', { tab: 'Log', rows: [[1, null, [i]]] });
    const now = (await ask(w, '')).mark;
    expect((await ask(w, now)).over).toBeUndefined();
    expect((await ask(w, '0')).over).toBeUndefined();
    // The same number, but another line than the one it saw.
    w.d1.sql(`UPDATE log SET at = '2026-01-01T00:00:00.000Z' WHERE no = 3`);
    expect(await ask(w, now)).toMatchObject({ over: true, rows: {}, mark: '3 2026-01-01T00:00:00.000Z' });
    // The oldest lines are taken off.
    w.d1.sql(`WITH RECURSIVE n(i) AS (SELECT 4 UNION ALL SELECT i + 1 FROM n WHERE i < 5003) INSERT INTO log (no, at, tab, rows) SELECT i, 'then', 'Other', '[1]' FROM n`);
    await w.door('save', { tab: 'Log', rows: [[1, null, ['last']]] });
    expect(w.d1.sql('SELECT MIN(no) AS a, MAX(no) AS b FROM log')).toEqual([{ a: 5, b: 5004 }]);
    expect((await ask(w, '0')).over).toBe(true);
    expect((await ask(w, '4 then')).over).toBe(true);
    expect((await ask(w, '5 then')).over).toBeUndefined();
  });

  it('looks each row up by its place, and refuses what makes no sense', async () => {
    const w = await world();
    await w.door('save', { tab: 'Log', rows: [[1, null, ['a']]] });
    await ask(w, '0');
    expect([...w.d1.plans].filter((p) => /\bs\b/.test(p))).toEqual(['SEARCH s USING PRIMARY KEY (tab=? AND row_no=?) LEFT-JOIN']);
    for (const bad of [{}, { mark: 1, tabs: [] }, { mark: '', tabs: 'Log' }, { mark: '', tabs: [1] }, { mark: '', tabs: Array.from({ length: 50 }, String) }]) expect((await w.door('changes', bad)).status).toBe(400);
  });
});

describe('what the app reads from it', () => {
  it('is the same as from the sheet, the first time and after changes', async () => {
    const { sheet, store, change, read, plain, d1 } = await start();
    const first = await read();
    expect(plain(first.snapshot)).toEqual(plain((await store.cachedSnapshot())!));
    // Only the part of each tab that the app reads.
    expect(plain(first.snapshot)['Dashboard feed'][2]).toHaveLength(3);
    expect(plain(first.snapshot).Plan).toHaveLength(120);
    expect(first.snapshot.tabs).toEqual(Object.keys(sheet));

    sheet.Tracking[302][1] = 79.2;
    sheet.Tracking[40][3] = 'found later';
    sheet['My Water'].push([serial(0), 0.7, 'Coffee', 200]);
    sheet['My Water'][3] = [];
    sheet.Plan[130] = ['past what the app reads'];
    sheet.Pantry[1][1] = 2;
    const now = await change();
    d1.sql('DELETE FROM usage');
    const second = await read(first.snapshot);
    expect(plain(second.snapshot)).toEqual(plain(now));
    // One question, for the rows of the tabs the app reads.
    expect([second.asked, second.calls]).toEqual([4, ['changes']]);
    // Nothing new: nothing asked for, and not even counted.
    d1.sql('DELETE FROM usage');
    const third = await read(second.snapshot);
    expect([third.asked, third.calls, d1.sql('SELECT * FROM usage')]).toEqual([0, ['changes'], []]);
    expect(plain(third.snapshot)).toEqual(plain(now));
  });

  it('builds the same dashboard', async () => {
    const { store, read } = await start();
    const { snapshot } = await read();
    const [own, sheets] = [store.buildModel(snapshot), store.buildModel((await store.cachedSnapshot())!)].map(({ snapshot: _, ...m }) => m);
    expect(own).toEqual(sheets);
  });

  it('follows rows that were taken out, a new tab, and another name in Settings', async () => {
    const { sheet, change, read, plain } = await start();
    const first = (await read()).snapshot;
    sheet.Tracking.splice(250, 3);
    sheet['My Water'].length = 12;
    sheet['Drinks 2027'] = [['Date', 'Time', 'Drink', 'ml'], [serial(0), 0.4, 'Water', 300]];
    sheet.Settings.push(['tab.drinks', 'Drinks 2027']);
    idb.set('hd.snapshot', { ...(idb.get('hd.snapshot') as object), tabsReadAt: 0 });
    const now = await change();
    // A new tab is known here once the day's comparison has been there.
    const { run } = await import('../src/data/database');
    await run(ID, { copy: true });
    const second = await read(first);
    expect(second.snapshot.drinkRows).toEqual(sheet['Drinks 2027']);
    expect(plain(second.snapshot)).toEqual(plain(now));
  });

  it('reads a tab again when the app needs more of it than before', async () => {
    const { read, plain } = await start();
    const first = (await read()).snapshot;
    const before = plain(first);
    // As an older version of the app left it, which read fewer columns.
    first.own!.ranges.Tracking = "'Tracking'!A1:B";
    first.tracking = first.tracking.map((r) => r.slice(0, 2));
    const second = await read(first);
    expect(plain(second.snapshot)).toEqual(before);
    expect(second.calls.filter((c) => c === 'read').length).toBe(2);
    expect(second.asked).toBe(sheetRows(before.Tracking));
  });

  it('carries on after it was cut short', async () => {
    const long: Sheet = { ...madeUp(), 'Portion feed': [['Date', 'Food'], ...Array.from({ length: 16_000 }, (_, i) => [serial(i % 900), `food ${i % 40}`])] };
    const { calls, plain, store } = await start(long);
    const { readOwn } = await import('../src/data/ownRead');
    let half: Snapshot | undefined;
    // The app is closed as soon as something was kept.
    await expect(readOwn(undefined, async (s) => { half = structuredClone(s); throw new Error('closed'); })).rejects.toThrow('closed');
    expect(Object.keys(half!.own!.ranges)).toContain('Portion feed');
    calls.length = 0;
    const { snapshot, asked } = await readOwn(half, async () => {});
    expect(plain(snapshot)).toEqual(plain((await store.cachedSnapshot())!));
    expect(asked).toBeLessThan(1_500);
  });
});

const sheetRows = (rows: unknown[][]) => rows.filter((r) => r.length).length;

describe('the daily check on each device', () => {
  const devices = async (w: { door: (a: string, b: unknown) => Promise<Response> }) => ((await (await w.door('overview', {})).json()) as { devices: DeviceCheck[] }).devices;

  it('says that it got the same, and since when', async () => {
    const w = await start();
    await w.checkOwnRead(ID, w.tabCopies((await w.store.cachedSnapshot())!), addDays(today, -1));
    w.sheet.Tracking[302][1] = 79.2;
    const now = await w.change();
    const found = await w.checkOwnRead(ID, w.tabCopies(now));
    expect(found).toMatchObject({ name: 'Android phone, in the browser', built: '2026-01-01T00:00:00.000Z', day: today, since: addDays(today, -1), asked: 1, other: 0, examples: [] });
    expect(found.rows).toBeGreaterThan(1_000);
    expect(await devices(w)).toEqual([found]);
  });

  it('says which rows are different, and where', async () => {
    const w = await start();
    const copies = w.tabCopies((await w.store.cachedSnapshot())!);
    await w.checkOwnRead(ID, copies);
    // Goes wrong in this device's copy: a row that never came along.
    (idb.get('hd.own') as Snapshot).tracking[302] = [serial(0), 70, 50];
    const found = await w.checkOwnRead(ID, copies);
    expect(found).toMatchObject({ other: 1, since: null, examples: [{ tab: 'Tracking', cell: 'B303', day: today, column: 'Weight (Kg)', sheet: 80 + (299 % 7), database: 70 }] });
  });

  it('does not count what changed in the sheet since this device read it', async () => {
    const w = await start();
    const copies = w.tabCopies((await w.store.cachedSnapshot())!);
    // Typed in the sheet a moment ago: no device has seen it yet.
    w.sheet.Tracking[302][1] = 79.2;
    expect((await w.checkOwnRead(ID, copies)).other).toBe(0);
    // Another device saw it and sent it: the database is ahead of this device.
    await w.door('save', { tab: 'Tracking', rows: [[303, today, [serial(0), 79.2, 50]]] });
    expect(await w.checkOwnRead(ID, copies)).toMatchObject({ other: 0, asked: 1 });
  });

  it('happens once a day, after the comparison with the sheet', async () => {
    const w = await start();
    const copies = w.tabCopies((await w.store.cachedSnapshot())!);
    await w.checkOwnReadIfDue(ID, copies);
    expect(await devices(w)).toEqual([]);
    await w.sync.compareIfDue(ID, copies);
    await w.checkOwnReadIfDue(ID, copies);
    expect((await devices(w)).map((d) => d.day)).toEqual([today]);
    w.calls.length = 0;
    await w.checkOwnReadIfDue(ID, copies);
    expect(w.calls).toEqual([]);
  });

  it('is tried again an hour after it failed', async () => {
    const w = await start();
    const copies = w.tabCopies((await w.store.cachedSnapshot())!);
    await w.sync.compareIfDue(ID, copies);
    const { ACCESS_AUD } = w.env;
    w.env.ACCESS_AUD = 'something-else'; // every request is turned away
    await w.checkOwnReadIfDue(ID, copies);
    w.env.ACCESS_AUD = ACCESS_AUD;
    w.calls.length = 0;
    await w.checkOwnReadIfDue(ID, copies);
    expect(w.calls).toEqual([]);
    kept.set('hd.ownCheck', JSON.stringify({ triedAt: Date.now() - 61 * 60_000 }));
    await w.checkOwnReadIfDue(ID, copies);
    expect(await devices(w)).toHaveLength(1);
  });

  it('keeps each device apart, and forgets one that is not used any more', async () => {
    const { door } = await world();
    const report = (id: string, day: string, other = 0) => door('device', { id, name: 'iPad', built: 'then', day, rows: 10, asked: 10, other, examples: [], entered: { cells: 0, other: 0, examples: [] } });
    expect((await report('device-a', today)).status).toBe(200);
    expect((await report('device-b', addDays(today, 1), 2)).status).toBe(200);
    expect((await devices({ door })).map((d) => [d.id, d.since])).toEqual([['device-b', null], ['device-a', today]]);
    expect((await report('device-a', addDays(today, -30))).status).toBe(400);
    const { noteDevice } = await import('../server/database');
    const { fakeD1 } = await import('./d1');
    const { makeTables } = await import('../server/database');
    const d1 = fakeD1();
    await makeTables(d1.db);
    const on = (id: string, day: string) => noteDevice(d1.db, { id, name: 'iPad', built: '', day, rows: 1, asked: 1, other: 0, examples: [], entered: { cells: 0, other: 0, examples: [] } });
    await on('old', '2026-01-01');
    await on('new', '2026-02-20');
    await on('new', '2026-03-05');
    expect(d1.sql('SELECT name FROM facts')).toEqual([{ name: 'device new' }]);
  });
});
