import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Overview } from '../server/overview';
import type { Row } from '../src/data/database';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { Side, Tabs } from './twice';
import { ID, startSide } from './twice';

// What you put in the sheet yourself while the dashboard's own database leads:
// how it's found, what is taken over, and what you're asked about.
// All data is made up.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

let today: string;
const day = (back: number) => addDays(today, -back);
const serial = (back: number) => isoToSerial(day(back));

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
  Pantry: [['Food', 'Left', 'Bought'], ['Rice', 3, serial(9)], ['Oats', 1, serial(3)], ['Beans', 4, serial(1)]],
});
async function start(more: Tabs = {}) {
  const s = await startSide('database', { ...madeUp(), ...more }, idb);
  await s.model();
  return { ...s, ...(await import('../src/data/apart')) };
}
const set = (s: Side, ...cells: [range: string, v: unknown][]) => s.source.batchUpdateValues(ID, cells.map(([range, v]) => ({ range, values: [[v]] })));
const overview = async (s: Side) => (await (await s.door('overview', {})).json()) as Overview;

describe('what you typed in the sheet out of habit', () => {
  it('is taken over, and told', async () => {
    const s = await start();
    s.google.tabs.Tracking[3] = [serial(0), 69.5, 0.45];
    s.google.tabs.Pantry[4] = ['Peas', 2, serial(0)];
    s.google.tabs['Trips'] = [['Where'], ['Coast']];
    const found = await s.lookApart(ID);
    expect(s.tabs()).toEqual(s.inSheet());
    expect(found).toEqual({
      day: today, apart: [], taken: [
        { name: 'Tracking', rows: 1, more: 2, less: 0, other: 0, missing: false, cells: [{ cell: 'B4', day: today, column: 'Weight (Kg)', sheet: 69.5, database: '' }, { cell: 'C4', day: today, column: 'Water', sheet: 0.45, database: '' }] },
        expect.objectContaining({ name: 'Pantry', rows: 1, more: 3 }), expect.objectContaining({ name: 'Trips', rows: 2, more: 2 }),
      ],
    });
    // Next to nothing to do the next time, and nothing goes back to the sheet.
    const sent = s.google.sent.length;
    expect((await s.lookApart(ID)).taken).toEqual([]);
    expect(s.google.sent.length).toBe(sent);
    const o = await overview(s);
    expect([o.leads, o.tabs.map((t) => [t.name, t.differences, !!t.checkedAt]), o.inSheet!.waiting]).toEqual(['database', [['Tracking', 0, true], ['Settings', 0, true], ['Pantry', 0, true], ['Trips', 0, true]], null]);
  });

  it('shows up in the app after that', async () => {
    const s = await start();
    s.google.tabs.Tracking[3] = [serial(0), 69.5];
    expect((await s.model()).byDate.get(today)?.f.weight).toBeNull();
    expect(await s.lookApartIfDue(ID)).toBe(true);
    expect((await s.model()).byDate.get(today)?.f.weight).toBe(69.5);
  });

  it('is left for you when there is a lot of it', async () => {
    const s = await start();
    for (let i = 0; i < 501; i++) s.google.tabs.Pantry.push([`food ${i}`, i]);
    expect((await s.lookApart(ID)).apart).toEqual([expect.objectContaining({ name: 'Pantry', rows: 501, more: 1002, less: 0, other: 0 })]);
    expect(s.tabs().Pantry).toHaveLength(4);
  });
});

describe('what is something else in the sheet', () => {
  it('waits for you, with everything else in that tab', async () => {
    const s = await start({ _app: [['column', 'Pantry', 2, 'DATE']] });
    s.google.tabs.Pantry[1][1] = 8;
    s.google.tabs.Pantry[2][2] = '';
    s.google.tabs.Pantry[4] = ['Peas', 2];
    s.google.tabs.Tracking[3][1] = 69.5;
    const { taken, apart } = await s.lookApart(ID);
    expect([taken.map((t) => t.name), apart]).toEqual([['Tracking'], [{
      name: 'Pantry', rows: 3, more: 2, less: 1, other: 1, missing: false, cells: [
        { cell: 'B2', day: null, column: 'Left', sheet: 8, database: 3 }, { cell: 'C3', day: null, column: 'Bought', sheet: '', database: 'Mon 9 Mar 2026' },
        { cell: 'A5', day: null, column: 'Food', sheet: 'Peas', database: '' }, { cell: 'B5', day: null, column: 'Left', sheet: 2, database: '' },
      ],
    }]]);
    expect(s.tabs().Pantry).toEqual(madeUp().Pantry);
    expect((await overview(s)).tabs.map((t) => t.differences)).toEqual([0, 0, 3, 0]);
  });

  it('goes in the database when you say so', async () => {
    const s = await start();
    s.google.tabs.Pantry[1][1] = 8;
    s.google.tabs.Pantry[2] = [];
    s.google.tabs.Settings[1] = ['made_up', 'x'];
    s.google.tabs.Settings[0][1] = 'values';
    await s.lookApart(ID);
    expect((await s.settleApart(ID, 'Pantry', 'sheet')).apart.map((t) => t.name)).toEqual(['Settings']);
    expect([s.tabs().Pantry, s.inSheet().Pantry]).toEqual([s.inSheet().Pantry, [['Food', 'Left', 'Bought'], ['Rice', 8, serial(9)], [], ['Beans', 4, serial(1)]]]);
    expect((await overview(s)).tabs.map((t) => t.differences)).toEqual([0, 2, 0]);
  });

  it('is put right in the sheet when you say so, also after its rows were sorted', async () => {
    const s = await start();
    const { Pantry } = s.google.tabs;
    [Pantry[1], Pantry[3]] = [Pantry[3], Pantry[1]];
    Pantry.push(['Peas', 2]);
    expect((await s.lookApart(ID)).apart.map((t) => [t.name, t.rows])).toEqual([['Pantry', 3]]);
    expect(await s.settleApart(ID, 'Pantry', 'database')).toEqual({ day: today, taken: [], apart: [] });
    expect([s.inSheet().Pantry, s.tabs().Pantry]).toEqual([madeUp().Pantry, madeUp().Pantry]);
  });

  it('can be a tab that is gone from the sheet, which can be put back', async () => {
    // Also when it has nothing in its first cell.
    const Trips = [['', 'Summer'], ['Where', 'When'], ['Coast', serial(1)]];
    const s = await start({ Trips });
    delete s.google.tabs.Pantry;
    delete s.google.tabs.Trips;
    expect((await s.lookApart(ID)).apart).toEqual([
      expect.objectContaining({ name: 'Pantry', missing: true, rows: 4, more: 0, less: 12, other: 0 }), expect.objectContaining({ name: 'Trips', missing: true, rows: 3, less: 5 }),
    ]);
    expect((await s.settleApart(ID, 'Pantry', 'database')).apart.map((t) => t.name)).toEqual(['Trips']);
    expect((await s.settleApart(ID, 'Trips', 'database')).apart).toEqual([]);
    expect([s.inSheet().Pantry, s.inSheet().Trips]).toEqual([madeUp().Pantry, Trips]);
  });

  it('isn\'t taken over when the sheet had refused a change there', async () => {
    const s = await start();
    // You put something else there, and it was taken out in the app after that.
    s.google.tabs.Pantry[3][1] = 5;
    await set(s, ["'Pantry'!A4", ''], ["'Pantry'!B4", ''], ["'Pantry'!C4", '']);
    const { taken, apart } = await s.lookApart(ID);
    expect([taken, apart.map((t) => [t.name, t.more, t.less, t.other])]).toEqual([[], [['Pantry', 1, 0, 0]]]);
    // It stays that way the next day.
    expect((await s.lookApart(ID, day(-1))).apart).toHaveLength(1);
    // Until it's the same again, however that came about.
    s.google.tabs.Pantry[3] = [];
    await s.lookApart(ID);
    s.google.tabs.Pantry[3] = ['Corn', 1];
    expect((await s.lookApart(ID)).taken.map((t) => t.name)).toEqual(['Pantry']);
  });

  it('isn\'t taken over after a backup was put back, because what it hasn\'t got was taken out on purpose', async () => {
    const s = await start();
    const { putBack } = await import('../src/data/databaseBackup');
    const rows = new Map(madeUp().Pantry.slice(0, 3).map((r, i) => [i + 1, r as Row]));
    await putBack({ made: day(2), rows: 3, tabs: new Map([['Pantry', rows]]) }, { write: true });
    const { taken, apart } = await s.lookApart(ID);
    expect([s.tabs().Pantry.length, taken, apart.map((t) => [t.name, t.more, t.less, t.other])]).toEqual([3, [], [['Pantry', 3, 0, 0]]]);
    await s.settleApart(ID, 'Pantry', 'database');
    expect([s.inSheet().Pantry, s.tabs().Pantry]).toEqual([madeUp().Pantry.slice(0, 3), madeUp().Pantry.slice(0, 3)]);
  });

  it('is asked about everywhere when the log doesn\'t go back far enough', async () => {
    const s = await start();
    await set(s, ["'Pantry'!B2", '']);
    s.sql('DELETE FROM log WHERE no < (SELECT MAX(no) FROM log)');
    expect((await s.lookApart(ID)).apart.map((t) => [t.name, t.more])).toEqual([['Pantry', 1]]);
    expect((await overview(s)).inSheet!.left).toEqual(['Pantry']);
    await s.settleApart(ID, 'Pantry', 'database');
    expect([(await overview(s)).inSheet!.left, s.inSheet().Pantry[1]]).toEqual([[], ['Rice', '', serial(9)]]);
  });
});

describe('what isn\'t compared', () => {
  it('is what formulas work out, in the sheet or in the app', async () => {
    const s = await start({
      _app: [['column', 'Feed', 1, '', true], ['column', 'Feed', 2, '', 3]],
      Feed: [['Day', 'Sum', 'Each', 'Own'], [serial(2), 1, 1, 'a'], [serial(1), 2, 2, 'b'], [serial(0), 3, 3, 'c']],
      Tracking: [['Date', 'Weight (Kg)', 'Chg'], ...[6, 5, 4, 3, 2, 1, 0].map((back) => [serial(back), back ? 81 - (6 - back) : '', ''])],
      Settings: [['key', 'value'], ['journey_start', serial(5)]],
    });
    await s.model();
    // The whole column, and the rows from the third one on. In the row before that you typed it yourself, and in the last one now as well.
    s.google.tabs.Feed.slice(1).forEach((r, i) => { r[1] = 40; r[2] = i === 1 ? { v: 50, f: '=A3-A2' } : 50; });
    s.google.tabs.Pantry[1][1] = { v: 7, f: '=3+4' };
    s.google.tabs.Pantry[2][1] = { v: 9 };
    // The app has filled in the weekly change by now, and the sheet here has none.
    expect(s.tabs().Tracking.some((r, i) => i && r[2] !== '' && r[2] != null)).toBe(true);
    s.google.tabs.Tracking.slice(1).forEach((r) => { r[2] = 12; });
    const { apart } = await s.lookApart(ID);
    expect(apart.map((t) => [t.name, t.cells.map((c) => c.cell)])).toEqual([['Feed', ['C2', 'C4']]]);
  });

  it('but the days in Tracking always count, because a row is nothing without its day', async () => {
    const s = await start({ _app: [['column', 'Tracking', 0, 'DATE', 3]] });
    const { Tracking } = s.google.tabs;
    Tracking[2][0] = { v: serial(1), f: '=A2+1' };
    Tracking[3][0] = { v: serial(0), f: '=A3+1' };
    // You dragged the days down in the sheet, and entered something for tomorrow.
    Tracking.push([{ v: serial(-1), f: '=A4+1' }, 69], [{ v: serial(-2), f: '=A5+1' }]);
    expect((await s.lookApart(ID)).taken).toEqual([expect.objectContaining({ name: 'Tracking', rows: 2, more: 3 })]);
    expect(s.tabs().Tracking.slice(4)).toEqual([[serial(-1), 69], [serial(-2)]]);
    expect((await s.model()).byDate.get(day(-1))?.f.weight).toBe(69);
  });

  it('is what is saved while the two are being read', async () => {
    const s = await start();
    const real = globalThis.fetch;
    let saved = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      // Just before the tab is read, so the sheet hasn't got it yet. Both times.
      if (String(url).endsWith('/read') && String(init?.body).includes('Pantry')) await s.door('edit', { id: `in-between-${saved}`, edits: [{ do: 'set', tab: 'Pantry', row: 10 + saved++, first: 0, cells: ['Late'] }] });
      return real(url, init);
    });
    s.google.tabs.Tracking[3][1] = 69.5;
    const { taken, apart } = await s.lookApart(ID);
    expect([saved, taken.map((t) => t.name), apart]).toEqual([2, ['Tracking'], []]);
    await s.keep();
    expect(s.inSheet()).toEqual(s.tabs());
  });

  it('doesn\'t look at each cell of a tab that was turned upside down', async () => {
    const s = await start({ Long: [['Name', 'No'], ...Array.from({ length: 1_200 }, (_, i) => [`n${i}`, i])] });
    s.google.tabs.Long.splice(1, 0, ['new', 0]);
    const { apart } = await s.lookApart(ID);
    expect(apart).toEqual([expect.objectContaining({ name: 'Long', rows: 1_201, more: 2 })]);
    expect(s.google.asked.flat().some((r) => r.startsWith("'Long'!A2:B"))).toBe(false);
    await s.settleApart(ID, 'Long', 'database');
    expect(s.inSheet().Long).toEqual(s.tabs().Long);
  });
});

describe('when it looks', () => {
  it('is once a day, on one device', async () => {
    const s = await start();
    expect([await s.lookApartIfDue(ID), (await overview(s)).apart?.day]).toEqual([false, today]);
    s.google.tabs.Pantry[4] = ['Peas', 2];
    expect(await s.lookApartIfDue(ID)).toBe(false);
    // Another device sees that it has been done.
    localStorage.removeItem('hd.apart');
    const reads = s.google.asked.length;
    expect([await s.lookApartIfDue(ID), s.google.asked.length]).toEqual([false, reads]);
    expect(await s.lookApartIfDue(ID, day(-1))).toBe(true);
  });

  it('waits for Wi-Fi on mobile data, and says when Google wants you to sign in', async () => {
    const s = await start();
    await s.lookApartIfDue(ID);
    s.google.tabs.Pantry[4] = ['Peas', 2];
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'x', connection: { type: 'cellular' } });
    expect(await s.lookApartIfDue(ID, day(-1))).toBe(false);
    // Tried again after an hour, by then on Wi-Fi.
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'x', connection: { type: 'wifi' } });
    vi.setSystemTime(Date.now() + 30 * 60_000);
    expect(await s.lookApartIfDue(ID, day(-1))).toBe(false);
    localStorage.setItem('hd.apart', JSON.stringify({ triedAt: Date.now() - 61 * 60_000 }));
    (await import('../src/google/auth')).dropToken();
    await expect(s.lookApart(ID)).rejects.toThrow('Sign in to Google first');
    expect([await s.lookApartIfDue(ID, day(-1)), JSON.parse(localStorage.getItem('hd.apart')!)]).toEqual([false, { triedAt: Date.now() }]);
  });
});
