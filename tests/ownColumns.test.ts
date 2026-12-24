import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isoToSerial } from '../src/data/dates';
import type { Snapshot } from '../src/data/snapshot';
import { fakeGoogle, type Google } from './google';

// Made-up rows only. A column of your own goes to the far right of a tab, and
// what's in it stays with its row whatever the app does with that tab.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(structuredClone(idb.get(k)))),
}));
vi.mock('../src/google/auth', () => ({ getToken: async () => 'tok', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));

const ID = 'sheet-id-00000000000000000000';
const D = isoToSerial('2026-03-02');
const NAME = 'My Water';
let g: Google;
let drinks: unknown[][];
beforeEach(() => {
  vi.resetModules();
  idb.clear();
  drinks = [
    ['Date', 'Time', 'Drink', 'Volume (ml)', 'Balance (ml)', 'Caffeine (mg)', 'Alcohol (std)', 'Source', 'With'],
    [D, 8 / 24, 'Tea', 200, 200, 40, 0, 'App', 'breakfast'],
    [D, 12 / 24, 'Water', 300, 300, 0, 0, 'App', ''],
  ];
  g = fakeGoogle({ [NAME]: drinks, Tracking: [['', 'Measures', ''], ['', '', ''], ['Date', 'Weight (Kg)', 'Water'], [D, 80.2, 0.54]] });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('putting a column in', () => {
  const add = async (tab: string, c: Partial<import('../src/google/sheets').NewColumn> & { index: number }) => (await import('../src/google/sheets')).addColumn(ID, tab, { head: 1, name: 'Mood', ...c });

  it('writes its heading and its band at the far right, in one go', async () => {
    g.wide.Tracking = 3;
    expect(await add('Tracking', { index: 3, head: 3, band: 'Other Habits' })).toBe(true);
    expect(g.tabs.Tracking).toEqual([['', 'Measures', '', 'Other Habits'], ['', '', ''], ['Date', 'Weight (Kg)', 'Water', 'Mood'], [D, 80.2, 0.54]]);
    expect(g.wide.Tracking).toBe(4);
    // The heading looks like the one beside it.
    expect(g.changed[1]).toMatchObject({ copyPaste: { source: { startRowIndex: 2, startColumnIndex: 2 }, destination: { startRowIndex: 2, startColumnIndex: 3 }, pasteType: 'PASTE_FORMAT' } });
  });

  it('makes no room when there is some, and says how its cells show dates', async () => {
    expect(await add(NAME, { index: 9, format: { type: 'DATE', pattern: 'yyyy-mm-dd' } })).toBe(true);
    expect([drinks[0][9], g.wide[NAME]]).toEqual(['Mood', undefined]);
    expect(g.changed[g.changed.length - 1]).toMatchObject({ repeatCell: { range: { startRowIndex: 1, startColumnIndex: 9, endColumnIndex: 10 }, cell: { userEnteredFormat: { numberFormat: { type: 'DATE' } } } } });
  });

  it("doesn't touch what someone else put there in the meantime", async () => {
    drinks[2][10] = 'a note';
    expect(await add(NAME, { index: 9 })).toBe(false);
    expect(g.changed).toEqual([]);
    await expect(add('Gone', { index: 1 })).rejects.toThrow('no tab “Gone”');
  });
});

describe('a column of yours beside the drinks', () => {
  const open = async () => {
    const store = await import('../src/data/store');
    const snap = { loadedAt: 1, header: [['Date', 'Weight (Kg)']], tracking: [[D, 80]], trackingFirstRow: 2, settingsRows: [['key', 'value']], testsRows: [], tabs: Object.keys(g.tabs), drinkRows: structuredClone(drinks) } as unknown as Snapshot;
    return { store, model: store.buildModel(snap) };
  };

  it('is emptied along with a drink you take out', async () => {
    const { store, model } = await open();
    await store.saveDrinkOp({ kind: 'remove', drink: { date: '2026-03-02', time: '08:00', name: 'Tea', ml: 200 } });
    await store.flushDrinkOps(ID, async () => model);
    expect(drinks[1]).toEqual(Array(9).fill(''));
    expect(drinks[2][2]).toBe('Water');
  });

  it('keeps its row when drinks are imported: the new ones go below', async () => {
    const { store, model } = await open();
    const got = await store.importDrinks(ID, model, [{ date: '2026-03-01', time: '09:00', name: 'Juice', ml: 150, balance: 150 }, { date: '2026-03-02', time: '12:00', name: 'Water', ml: 300, balance: 300 }]);
    expect([got.added.length, got.already]).toEqual([1, 1]);
    expect(drinks.map((r) => [r[2], r[8] ?? ''])).toEqual([['Drink', 'With'], ['Tea', 'breakfast'], ['Water', ''], ['Juice', '']]);
  });
});
