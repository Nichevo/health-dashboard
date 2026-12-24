import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { Side, Tabs } from './twice';
import { ID, startSide } from './twice';

// The sheet that follows the dashboard's own database while that leads: what is
// passed on to it, and what is left alone. That it comes out as the sheet would
// have by itself, after every way of saving, is in ownSheet.test.ts.
// All data is made up.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

let today: string;
const serial = (back: number) => isoToSerial(addDays(today, -back));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 12, 10, 0) });
  today = todayIso();
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile', maxTouchPoints: 5 });
  vi.stubGlobal('__BUILD_TIME__', '2026-01-01T00:00:00.000Z');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const madeUp = (): Tabs => ({
  Tracking: [['Date', 'Weight (Kg)', 'Water'], [serial(2), 70, 0.5], [serial(1), 71, 0.5], [serial(0)]],
  Settings: [['key', 'value']],
  Pantry: [['Food', 'Left', 'Bought'], ['Rice', 3, serial(9)], ['Oats', 1, serial(3)]],
});
const start = (more: Tabs = {}) => startSide('database', { ...madeUp(), ...more }, idb);
const set = (s: Side, ...cells: [range: string, v: unknown][]) => s.source.batchUpdateValues(ID, cells.map(([range, v]) => ({ range, values: [[v]] })));
/** What the server keeps about the sheet. */
const inSheet = async (s: Side) => (await (await s.door('changes', { mark: '0', tabs: [] })).json()).inSheet as { mark: string; at: string | null; left: string[] };

describe('which cells changed', () => {
  const changed = async (rows: Record<string, [number, unknown[] | null][]>, was: Record<string, unknown[]>) => {
    const out = (await import('../src/data/keepSheet')).changedCells({ rows, was } as never);
    return Object.fromEntries([...out].map(([tab, r]) => [tab, Object.fromEntries([...r].map(([n, cells]) => [n, [...cells].map(([c, { was: a, now }]) => [c, a, now])]))]));
  };

  it('goes by what they held before the first save', async () => {
    // Changed twice, changed and changed back, and emptied.
    expect(await changed({ A: [[4, ['x', 3, 8]]] }, { A: [{ 4: [[1, 1], [2, 8]] }, { 4: [[1, 2], [2, 9], [3, 'gone']] }] })).toEqual({ A: { 4: [[1, 1, 3], [3, 'gone', '']] } });
    expect(await changed({ A: [[4, ['x']]] }, { A: [{ 4: [[0, 'y']] }, { 4: [[0, 'x']] }, { 4: [[0, 'y']] }] })).toEqual({ A: { 4: [[0, 'y', 'x']] } });
    expect(await changed({ A: [[4, ['x']]] }, { A: [{ 4: [[0, 'x']] }, { 4: [[0, 'y']] }] })).toEqual({});
  });

  it('knows that a new row was blank, also when it was changed after that', async () => {
    expect(await changed({ A: [[4, ['x', '', 5]]] }, { A: [{ 4: null }, { 4: [[2, 3]] }] })).toEqual({ A: { 4: [[2, '', 5], [0, '', 'x']] } });
    // Taken out, and something else put in its place.
    expect(await changed({ A: [[4, ['new', 1]]] }, { A: [{ 4: [[0, 'old'], [2, 7]] }, { 4: null }] })).toEqual({ A: { 4: [[0, 'old', 'new'], [2, 7, ''], [1, '', 1]] } });
    expect(await changed({ A: [[4, null]] }, { A: [{ 4: null }, { 4: [[0, 'x']] }] })).toEqual({});
  });

  it('leaves out saves that didn\'t say', async () => {
    expect(await changed({ A: [[4, ['x']], [5, ['y', 2]]] }, { A: [null, { 5: [[1, 1]] }] })).toEqual({ A: { 5: [[1, 1, 2]] } });
  });
});

describe('keeping the sheet up to date', () => {
  it('passes on what was saved, once', async () => {
    const s = await start();
    await s.model();
    await set(s, ["'Tracking'!B4", '69.5'], ["'Pantry'!B3", 2]);
    await s.source.append(ID, "'Pantry'!A:C", [['Beans', 4, today]]);
    expect(await s.keep()).toBe('ok');
    expect(s.inSheet()).toEqual(s.tabs());
    expect(await inSheet(s)).toEqual({ mark: s.sql('SELECT no, at FROM log ORDER BY no DESC LIMIT 1').map((l) => `${l.no} ${l.at}`)[0], at: expect.any(String), left: [] });
    // Nothing since, so Google isn't even asked.
    const requests = s.google.asked.length + s.google.sent.length;
    const { keepSheetIfBehind } = await import('../src/data/keepSheet');
    await s.model();
    await keepSheetIfBehind(ID);
    expect(s.google.asked.length + s.google.sent.length).toBe(requests);
    await set(s, ["'Pantry'!B2", 5]);
    await s.model();
    await keepSheetIfBehind(ID);
    expect(s.inSheet().Pantry[1]).toEqual(['Rice', 5, serial(9)]);
  });

  it('never writes over what you put in the sheet yourself', async () => {
    const s = await start();
    await s.model();
    // You typed a weight there, and one that the database has another idea about.
    s.google.tabs.Tracking[3][1] = 68.8;
    s.google.tabs.Pantry[1][1] = 9;
    await set(s, ["'Tracking'!B4", 69.5], ["'Tracking'!C4", 0.4], ["'Pantry'!B2", 2], ["'Pantry'!C2", today]);
    expect(await s.keep()).toBe('ok');
    expect([s.inSheet().Tracking[3], s.inSheet().Pantry[1]]).toEqual([[serial(0), 68.8, 0.4], ['Rice', 9, serial(0)]]);
    // So the daily comparison doesn't take one side by itself.
    expect((await inSheet(s)).left).toEqual(['Tracking', 'Pantry']);
    // Something that's the same already is fine.
    s.google.tabs.Pantry[2][1] = 7;
    await set(s, ["'Pantry'!B3", 7]);
    await s.keep();
    expect((await inSheet(s)).left).toEqual(['Tracking', 'Pantry']);
  });

  it('leaves formulas alone', async () => {
    const s = await start({ _app: [['column', 'Feed', 1, '', true]], Feed: [['Day', 'Sum', 'Own'], [serial(1), 3], [serial(0), 4]] });
    await s.model();
    s.google.tabs.Pantry[1][1] = { v: 3, f: '=1+2' };
    s.google.tabs.Pantry[2][1] = { v: 1 };
    // Filled in by a formula that gives nothing here, which only the app's own tab tells.
    s.google.tabs.Feed[2][1] = '';
    await set(s, ["'Pantry'!B2", 5], ["'Pantry'!B3", 6], ["'Feed'!B3", 8], ["'Feed'!C3", 'mine']);
    await s.keep();
    expect([s.google.tabs.Pantry[1][1], s.google.tabs.Pantry[2][1], s.google.tabs.Feed[2]]).toEqual([{ v: 3, f: '=1+2' }, { v: 1 }, [serial(0), '', 'mine']]);
    expect((await inSheet(s)).left).toEqual([]);
  });

  it('stores text as text, and true as true', async () => {
    const s = await start();
    await s.model();
    await set(s, ["'Pantry'!A2", "'10/12"], ["'Pantry'!A3", "'=1+1"], ["'Pantry'!D2", true], ["'Pantry'!D3", "'2026-01-02"]);
    await s.keep();
    expect(s.inSheet().Pantry.slice(1)).toEqual([['10/12', 3, serial(9), true], ['=1+1', 1, serial(3), '2026-01-02']]);
    // And back: the sheet tells about it as TRUE.
    await set(s, ["'Pantry'!D2", false]);
    await s.keep();
    expect([s.inSheet().Pantry[1][3], (await inSheet(s)).left]).toEqual([false, []]);
  });

  it('makes a tab that is new, but not one that you took out of the sheet', async () => {
    const s = await start();
    await s.model();
    await s.source.addTab(ID, 'Trips');
    await s.source.batchUpdateValues(ID, [{ range: "'Trips'!A1:B1", values: [['Where', 'When']] }]);
    await s.source.append(ID, "'Trips'!A:B", [['Coast', today]]);
    delete s.google.tabs.Pantry;
    await set(s, ["'Pantry'!B2", 5], ["'Pantry'!D1", 'Shelf']);
    await s.keep();
    expect([s.inSheet().Trips, Object.keys(s.google.tabs)]).toEqual([[['Where', 'When'], ['Coast', serial(0)]], ['Tracking', 'Settings', 'Trips']]);
    expect((await inSheet(s)).left).toEqual(['Pantry']);
  });

  it('makes room at the edges of a tab', async () => {
    const s = await start();
    s.google.wide.Pantry = 3;
    await s.model();
    await set(s, ["'Pantry'!F2", 'far'], ["'Pantry'!A60", 'low']);
    await s.keep();
    expect([s.inSheet().Pantry[1][5], s.inSheet().Pantry[59]]).toEqual(['far', ['low']]);
    expect(s.google.changed.map((c) => Object.values(c)[0])).toEqual([expect.objectContaining({ dimension: 'COLUMNS', length: 3 }), expect.objectContaining({ dimension: 'ROWS' })]);
  });
});

describe('how new numbers look in the sheet', () => {
  const format = (s: Side, cell: string) => s.google.formats[cell];

  it('gives new rows the look of the one above', async () => {
    const s = await start();
    Object.assign(s.google.formats, { 'Pantry!B3': 'NUMBER', 'Pantry!C3': 'DATE' });
    await s.model();
    await s.source.append(ID, "'Pantry'!A:C", [['Beans', 4, today], ['Peas', 2, today]]);
    await s.keep();
    expect(['B4', 'C4', 'B5', 'C5'].map((c) => format(s, `Pantry!${c}`))).toEqual(['NUMBER', 'DATE', 'NUMBER', 'DATE']);
    expect(s.google.changed).toHaveLength(1);
    // Cells that have one already keep it.
    Object.assign(s.google.formats, { 'Pantry!B6': 'NUMBER', 'Pantry!C6': 'NUMBER' });
    await s.source.append(ID, "'Pantry'!A:C", [['Corn', 1, today]]);
    await s.keep();
    expect([format(s, 'Pantry!C6'), s.google.changed.length]).toEqual(['NUMBER', 1]);
  });

  it('shows days and times as such where there is nothing to go by in the sheet', async () => {
    const s = await start();
    await s.model();
    await s.source.addTab(ID, 'Trips');
    await s.source.batchUpdateValues(ID, [{ range: "'Trips'!A1:C1", values: [['Where', 'When', 'Share']] }]);
    await s.source.append(ID, "'Trips'!A:C", [['Coast', '2026-03-01 08:00', '25%'], ['Hills', '2026-03-02 09:30', '50%']]);
    await s.keep();
    expect(['A2', 'B2', 'C2', 'B3', 'C3'].map((c) => format(s, `Trips!${c}`))).toEqual([undefined, 'DATE_TIME', 'PERCENT', 'DATE_TIME', 'PERCENT']);
    // In one go per column.
    expect(s.google.changed.filter((c) => c.repeatCell)).toHaveLength(2);
  });

  it('does not hold up the numbers themselves', async () => {
    const s = await start();
    s.google.formats['Pantry!C3'] = 'DATE';
    await s.model();
    await s.source.append(ID, "'Pantry'!A:C", [['Beans', 4, today]]);
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (/:batchUpdate$/.test(url) && !/values:batchUpdate$/.test(url) ? Response.json({ error: { message: 'No' } }, { status: 400 }) : real(url, init)));
    expect(await s.keep()).toBe('ok');
    expect(s.inSheet().Pantry[3]).toEqual(['Beans', 4, serial(0)]);
  });
});

describe('one device at a time', () => {
  it('leaves it to another device that is at it, but not for ever', async () => {
    const s = await start();
    await s.model();
    await set(s, ["'Pantry'!B2", 5]);
    expect(await (await s.door('insheet', { by: 'another-device', sheet: ID })).json()).toEqual({ mark: expect.any(String) });
    expect([await s.keep(), s.inSheet().Pantry[1][1]]).toEqual(['busy', 3]);
    vi.setSystemTime(Date.now() + 4 * 60_000);
    expect([await s.keep(), s.inSheet().Pantry[1][1]]).toEqual(['ok', 5]);
    // Too late now: this doesn't count any more.
    const { mark } = await inSheet(s);
    await s.door('insheet', { by: 'another-device', mark: '1 long ago', done: true });
    expect((await inSheet(s)).mark).toBe(mark);
  });

  it('carries on from where it was when Google can\'t be reached half way', async () => {
    const s = await start();
    await s.model();
    await set(s, ["'Pantry'!B2", 5]);
    const before = await inSheet(s);
    s.google.down = true;
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { s.google.down = url.includes('google'); return real(url, init); });
    await expect(s.keep()).rejects.toThrow('Failed to fetch');
    expect(await inSheet(s)).toEqual(before);
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { s.google.down = false; return real(url, init); });
    expect([await s.keep(), s.inSheet().Pantry[1][1]]).toEqual(['ok', 5]);
  });

  it('waits while Google wants you to sign in, and says nothing', async () => {
    const s = await start();
    await s.model();
    await set(s, ["'Pantry'!B2", 5]);
    (await import('../src/google/auth')).dropToken();
    expect([await s.keep(), s.google.asked.length, s.inSheet().Pantry[1][1]]).toEqual(['needed', 0, 3]);
  });

  it('never writes in another sheet than the one the database came from', async () => {
    const s = await start();
    s.sql(`INSERT INTO facts (name, value) VALUES ('sheet', 'some-other-sheet')`);
    await s.model();
    await set(s, ["'Pantry'!B2", 5]);
    expect([await s.keep(), s.google.asked.length, s.inSheet().Pantry[1][1]]).toEqual(['other', 0, 3]);
    await expect((await import('../src/data/apart')).lookApart(ID)).rejects.toThrow('This device was set up with another sheet.');
  });

  it('goes in parts after a busy time, and all of it arrives', async () => {
    const s = await start();
    await s.model();
    for (let i = 0; i < 230; i++) await s.door('edit', { id: `save-number-${i}`, edits: [{ do: 'set', tab: 'Pantry', row: 10 + (i % 40), first: 0, cells: [`food ${i}`, i] }] });
    expect(await s.keep()).toBe('ok');
    expect(s.inSheet()).toEqual(s.tabs());
    expect((await inSheet(s)).left).toEqual([]);
  });

  it('says that it lost count when the log doesn\'t go back that far', async () => {
    const s = await start();
    await s.model();
    await set(s, ["'Pantry'!B2", 5]);
    s.sql('DELETE FROM log WHERE no < (SELECT MAX(no) FROM log)');
    expect(await s.keep()).toBe('ok');
    expect([(await inSheet(s)).left, s.inSheet().Pantry[1][1]]).toEqual([['*'], 3]);
  });

  it('starts anew each time the database takes over', async () => {
    const s = await start();
    await s.model();
    s.google.tabs.Pantry[1][1] = 9;
    await set(s, ["'Pantry'!B2", 5]);
    await s.keep();
    await s.door('lead', { to: 'sheet' });
    expect(await inSheet(s)).toBeNull();
    await s.door('lead', { to: 'database' });
    expect(await inSheet(s)).toEqual({ mark: expect.any(String), at: expect.any(String), left: [] });
  });
});
