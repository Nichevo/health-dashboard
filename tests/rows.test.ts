import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, NewChange } from '../src/data/cells';
import type { Raw } from '../src/data/dailyNumbers';
import { isoToSerial } from '../src/data/dates';
import { columnLetter } from '../src/data/headers';
import { findTables, seenTable } from '../src/data/tables';
import { fakeGoogle, type Google } from './google';

// Made-up rows only. What happens to rows changed on the Data page in other
// tabs than Tracking: they have no day of their own to be found by, so a change
// may only land on the row you saw.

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
const at = (h: number, m = 0) => (h * 3600 + m * 60) / 86400;
let g: Google;
let drinks: unknown[][];
beforeEach(() => {
  vi.resetModules();
  idb.clear();
  drinks = [
    ['Date', 'Time', 'Drink', 'Volume (ml)', 'Source'],
    [D, at(8), 'Tea', 200, 'App'],
    [D, at(9, 30), 'Water', 300, 'App'],
    [D, at(12), 'Water', 300, 'App'],
    [D + 1, at(8), 'Juice', 150, ''],
  ];
  g = fakeGoogle({
    Drinks: drinks,
    // Two tables beside each other. In the first, the third column is filled in by one formula at the top.
    Pairs: [
      ['Day', 'Amount', 'Double', '', 'Name', 'Colour'],
      [D, 5, { f: '=ARRAYFORMULA(B2:B*2)', v: 10 }, '', 'A', 'red'],
      [D + 1, 6, { v: 12 }, '', 'B', 'blue'],
      [D + 2, '', { v: '' }, '', '', ''],
    ],
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

const open = () => import('../src/data/cells');
const table = (tab: string, n = 0) => seenTable(findTables(tab, g.tabs[tab].map((r) => r.map((x) => (x && typeof x === 'object' ? (x as { v: unknown }).v : x))))[n]);
/** A row as the page shows it. */
const seen = (tab: string, row: number, n = 0) => { const t = table(tab, n); return { row, was: t.names.map((_, i): Raw => { const x = g.tabs[tab][row - 1]?.[t.first + i]; return ((x && typeof x === 'object' ? (x as { v: unknown }).v : x) || null) as Raw; }) }; };
/** Changes to cells of one row: heading to new value. */
const edit = (tab: string, row: number, to: Record<string, Raw>, kind: Change['kind'] = 'typed', n = 0): NewChange => {
  const t = table(tab, n);
  const r = seen(tab, row, n);
  return { kind, what: 'a', tab, table: t, rows: [r], cells: Object.entries(to).map(([name, after]) => { const i = t.names.indexOf(name); return { day: '', row, label: name, as: t.as[i], column: { name, group: '', letter: columnLetter(t.first + i) }, before: r.was[i], after }; }) };
};
const remove = (tab: string, rows: number[], n = 0): NewChange => ({ kind: 'removed', what: 'a', tab, table: table(tab, n), rows: rows.map((r) => seen(tab, r, n)), whole: 'out', cells: [] });
const add = (tab: string, was: Raw[], n = 0, twins = 0): NewChange => ({ kind: 'added', what: 'a', tab, table: table(tab, n), rows: [{ row: 0, was, twins }], whole: 'in', cells: [] });
const last = <T>(list: T[]) => list[list.length - 1];

describe('changing a cell', () => {
  it('writes that cell only, dates and times as you would type them', async () => {
    const c = await open();
    await c.addChange(edit('Drinks', 3, { Time: at(10, 15), 'Volume (ml)': 250 }));
    const [done] = await c.sendCells(ID);
    expect(done.state).toBe('saved');
    expect(g.sent).toEqual([[{ range: "'Drinks'!B3:D3", values: [['10:15', null, 250]] }]]);
    expect(drinks[2]).toEqual([D, at(10, 15), 'Water', 250, 'App']);
    await c.addChange(edit('Drinks', 3, { Date: D - 1 }));
    await c.sendCells(ID);
    expect([last(g.sent)[0], drinks[2][0]]).toEqual([{ range: "'Drinks'!A3:A3", values: [['2026-03-01']] }, D - 1]);
  });

  it('follows the row when it has moved, and takes no other for it', async () => {
    const c = await open();
    const change = edit('Drinks', 3, { 'Volume (ml)': 250 });
    drinks.splice(1, 0, [D - 1, at(7), 'Water', 300, 'App']);
    await c.addChange(change);
    const [done] = await c.sendCells(ID);
    expect([done.state, done.cells[0].row, done.rows![0].row]).toEqual(['saved', 4, 4]);
    expect(drinks.map((r) => r[3])).toEqual(['Volume (ml)', 300, 200, 250, 300, 150]);
  });

  it('does nothing when the row is not as you saw it, or there are two like it and it moved', async () => {
    const c = await open();
    const change = edit('Drinks', 3, { 'Volume (ml)': 250 });
    drinks[2][2] = 'Milk';
    await c.addChange(change);
    expect((await c.sendCells(ID))[0]).toMatchObject({ state: 'refused', note: 'This row has changed or moved in your sheet since, so nothing was changed.' });
    drinks[2][2] = 'Water';
    drinks.splice(1, 0, [D - 1, at(7), 'Water', 300, 'App'], [D - 1, at(8), 'Water', 300, 'App'], [...drinks[2]]);
    await c.addChange(change);
    expect(last(await c.sendCells(ID)).state).toBe('refused');
    expect(g.sent).toEqual([]);
  });

  it('is undone in the same row', async () => {
    const c = await open();
    await c.addChange(edit('Drinks', 3, { Drink: 'Milk' }));
    const [done] = await c.sendCells(ID);
    drinks.splice(1, 1);
    await c.addChange(c.undoOf(done));
    expect(last(await c.sendCells(ID))).toMatchObject({ state: 'saved', rows: [{ row: 2 }] });
    expect(drinks[1]).toEqual([D, at(9, 30), 'Water', 300, 'App']);
    expect(c.isUndone(await c.allChanges(), done.id)).toBe(true);
  });

  it('takes two quick changes of one row, also when the second did not see the first yet', async () => {
    const c = await open();
    const [a, b] = [edit('Drinks', 3, { Drink: 'Milk' }), edit('Drinks', 3, { 'Volume (ml)': 250 })];
    await c.addChange(a);
    await c.addChange(b);
    expect((await c.sendCells(ID)).map((x) => x.state)).toEqual(['saved', 'saved']);
    expect([g.sent.length, drinks[2]]).toEqual([1, [D, at(9, 30), 'Milk', 250, 'App']]);
  });

  it('writes nothing twice when the answer got lost', async () => {
    const c = await open();
    await c.addChange(edit('Drinks', 3, { Drink: 'Milk' }));
    g.loseAnswer = true;
    await expect(c.sendCells(ID)).rejects.toThrow();
    expect([(await c.waitingChanges()).length, drinks[2][2]]).toEqual([1, 'Milk']);
    expect((await c.sendCells(ID))[0].state).toBe('saved');
    expect(g.sent.length).toBe(1);
  });

  it('leaves what a formula works out or fills in alone, also where that is empty', async () => {
    const c = await open();
    await c.addChange(edit('Pairs', 3, { Double: 99 }));
    await c.addChange(edit('Pairs', 4, { Double: 99 }));
    await c.addChange(edit('Pairs', 3, { Amount: null, Double: null }, 'cleared'));
    const done = await c.sendCells(ID);
    expect(done.map((x) => [x.state, x.note])).toEqual([
      ['refused', 'Double is worked out by your sheet, so nothing was changed.'],
      ['refused', 'Double is worked out by your sheet, so nothing was changed.'],
      ['saved', 'Double is worked out by your sheet and stayed as it was.'],
    ]);
    expect(g.sent).toEqual([[{ range: "'Pairs'!B3:B3", values: [['']] }]]);
  });

  it('takes a row with a checkbox in it for the same row', async () => {
    const c = await open();
    g.tabs.Pills = [['Name', 'With food'], ['A', true], ['B', false]];
    await c.addChange({ ...edit('Pills', 3, { Name: 'C' }), rows: [{ row: 3, was: ['B', 'FALSE'] }] });
    expect((await c.sendCells(ID))[0].state).toBe('saved');
    expect(g.tabs.Pills[2]).toEqual(['C', false]);
  });

  it('says so when the columns are not the same any more, or the tab is gone', async () => {
    const c = await open();
    const [a, b] = [edit('Drinks', 3, { Drink: 'Milk' }), edit('Drinks', 3, { Drink: 'Milk' })];
    drinks.forEach((r, i) => r.splice(1, 0, i ? '' : 'New'));
    await c.addChange(a);
    expect((await c.sendCells(ID))[0].note).toMatch(/^The columns of this table have changed since/);
    delete g.tabs.Drinks;
    await c.addChange(b);
    expect(last(await c.sendCells(ID)).note).toMatch(/^Google wouldn't take it/);
  });

  it('finds a row again after so many were deleted that its number is past the end', async () => {
    drinks.splice(1, 0, ...Array.from({ length: 60 }, (_, i) => [D - 90 + i, at(7), 'Water', 300, 'App']));
    const c = await open();
    await c.addChange(edit('Drinks', 65, { Drink: 'Cider' }));
    drinks.splice(1, 60);
    expect((await c.sendCells(ID))[0].state).toBe('saved');
    expect(drinks[4][2]).toBe('Cider');
  });
});

describe('taking rows out', () => {
  it('empties them where they are, and puts them back', async () => {
    const c = await open();
    await c.addChange(remove('Drinks', [2, 4]));
    const [done] = await c.sendCells(ID);
    expect(drinks.map((r) => r.join(''))).toEqual(['DateTimeDrinkVolume (ml)Source', '', drinks[2].join(''), '', drinks[4].join('')]);
    await c.addChange(c.undoOf(done));
    expect(last(await c.sendCells(ID)).state).toBe('saved');
    expect([drinks[1], drinks[3], drinks.length]).toEqual([[D, at(8), 'Tea', 200, 'App'], [D, at(12), 'Water', 300, 'App'], 5]);
  });

  it('puts them at the end when something else is there by then', async () => {
    const c = await open();
    await c.addChange(remove('Drinks', [2]));
    const [done] = await c.sendCells(ID);
    drinks[1] = [D, at(10), 'Milk', 100, ''];
    await c.addChange(c.undoOf(done));
    expect(last(await c.sendCells(ID))).toMatchObject({ state: 'saved', rows: [{ row: 6 }] });
    expect([drinks[1][2], drinks[5]]).toEqual(['Milk', [D, at(8), 'Tea', 200, 'App']]);
  });

  it('leaves the table beside it and worked-out cells alone', async () => {
    const c = await open();
    await c.addChange(remove('Pairs', [2]));
    await c.sendCells(ID);
    expect(g.tabs.Pairs[1]).toEqual(['', '', { f: '=ARRAYFORMULA(B2:B*2)', v: 10 }, '', 'A', 'red']);
    await c.addChange(remove('Pairs', [3], 1));
    await c.sendCells(ID);
    expect(g.tabs.Pairs[2]).toEqual([D + 1, 6, { v: 12 }, '', '', '']);
  });

  it('takes out nothing when one of them has changed', async () => {
    const c = await open();
    const change = remove('Drinks', [2, 4]);
    drinks[3][3] = 500;
    await c.addChange(change);
    expect((await c.sendCells(ID))[0]).toMatchObject({ state: 'refused', note: 'One of these rows has changed or moved in your sheet since, so nothing was changed.' });
    expect(g.sent).toEqual([]);
  });
});

describe('adding a row', () => {
  const row: Raw[] = [D + 1, at(9), 'Tea', 200, null];

  it('goes at the end, and knows its number for the next change', async () => {
    const c = await open();
    const made = await c.addChange(add('Drinks', row));
    expect(c.rowsOverlay(await c.allChanges(), 'Drinks', 0).added).toEqual([{ id: made.id, nth: 0, row: 0, was: row }]);
    const [done] = await c.sendCells(ID);
    expect(done).toMatchObject({ state: 'saved', rows: [{ row: 6 }] });
    expect(g.sent[0]).toEqual([{ range: "'Drinks'!A:E +", values: [['2026-03-03', '09:00', 'Tea', 200, null]] }]);
    await c.addChange(c.undoOf(done));
    await c.sendCells(ID);
    expect(drinks[5].join('')).toBe('');
  });

  it('is added once when the answer got lost, also when there was one just like it', async () => {
    const c = await open();
    drinks.push([...row]);
    await c.addChange(add('Drinks', row, 0, 1));
    g.loseAnswer = true;
    await expect(c.sendCells(ID)).rejects.toThrow();
    expect((await c.sendCells(ID))[0]).toMatchObject({ state: 'saved', rows: [{ row: 7 }] });
    expect(drinks.length).toBe(7);
    // This time it never got there.
    await c.addChange(add('Drinks', row, 0, 2));
    g.down = true;
    await expect(c.sendCells(ID)).rejects.toThrow();
    g.down = false;
    await c.sendCells(ID);
    expect(drinks.length).toBe(8);
  });

  it('takes changes in while it is still on this device, and is dropped when you take it back', async () => {
    const c = await open();
    const made = await c.addChange(add('Drinks', row));
    const cell = (name: string, after: Raw): NewChange => { const e = edit('Drinks', 2, { [name]: after }); return { ...e, of: made.id, rows: [{ row: 0, was: row }], cells: e.cells.map((x) => ({ ...x, row: 0 })) }; };
    await c.addChange(cell('Drink', 'Milk'));
    await c.addChange(cell('Volume (ml)', null));
    expect((await c.allChanges()).map((x) => x.rows![0].was)).toEqual([[D + 1, at(9), 'Milk', null, null]]);
    await c.addChange(c.undoOf((await c.allChanges())[0]));
    expect(await c.allChanges()).toEqual([]);
    expect(await c.sendCells(ID)).toEqual([]);
  });

  it('loses nothing you change while it is on its way', async () => {
    const c = await open();
    const during = (request: number, what: () => Promise<unknown>) => { g.meanwhile = async () => (request > 1 ? during(request - 1, what) : what()); };
    const cell = (of: Change, name: string, after: Raw): NewChange => { const e = edit('Drinks', 2, { [name]: after }); return { ...e, of: of.id, rows: [{ row: 0, was: of.rows![0].was }], cells: e.cells.map((x) => ({ ...x, row: 0 })) }; };
    // It asks for the headings, then for what's worked out, then puts it in.
    for (const request of [1, 2, 3]) {
      const made = await c.addChange(add('Drinks', row));
      during(request, () => c.addChange(cell(made, 'Drink', `Milk ${request}`)));
      await c.sendCells(ID);
      expect(await c.waitingChanges()).toHaveLength(request === 3 ? 1 : 0);
      await c.sendCells(ID);
      expect(drinks[4 + request]).toEqual([D + 1, at(9), `Milk ${request}`, 200]);
    }
    // Taken back before it left: it never gets there.
    const made = await c.addChange(add('Drinks', row));
    during(2, () => c.addChange(c.undoOf(made)));
    await c.sendCells(ID);
    expect([drinks.length, await c.waitingChanges()]).toEqual([8, []]);
  });

  it('can be changed again before its number shows on the page', async () => {
    const c = await open();
    const made = await c.addChange(add('Drinks', row));
    await c.sendCells(ID);
    const e = edit('Drinks', 2, { Drink: 'Milk' });
    await c.addChange({ ...e, of: made.id, rows: [{ row: 0, was: row }], cells: e.cells.map((x) => ({ ...x, row: 0 })) });
    expect(c.rowsOverlay(await c.allChanges(), 'Drinks', 0).added).toMatchObject([{ row: 6, was: [D + 1, at(9), 'Milk', 200, null] }]);
    expect(last(await c.sendCells(ID))).toMatchObject({ state: 'saved', cells: [{ row: 6 }] });
    expect(drinks[5][2]).toBe('Milk');
  });

  it('leaves columns that a formula fills in to the sheet, and the table beside it where it is', async () => {
    const c = await open();
    g.tabs.Pairs.splice(3, 1);
    await c.addChange(add('Pairs', [D + 2, 7, 14]));
    await c.addChange(add('Pairs', ['C', 'green'], 1));
    const done = await c.sendCells(ID);
    expect(done.map((x) => x.rows![0].row)).toEqual([4, 4]);
    expect(g.tabs.Pairs[3]).toEqual([D + 2, 7, '', '', 'C', 'green']);
  });
});

describe('showing changes the copy does not have yet', () => {
  it('knows changed cells, rows that are gone and rows that came back', async () => {
    const c = await open();
    await c.addChange(edit('Drinks', 3, { Drink: 'Milk' }));
    const out = await c.addChange(remove('Drinks', [2]));
    let o = c.rowsOverlay(await c.allChanges(), 'Drinks', 0);
    expect([[...o.cells], [...o.gone], o.added]).toEqual([[['3|2', 'Milk']], [2], []]);
    await c.addChange(c.undoOf(out));
    o = c.rowsOverlay(await c.allChanges(), 'Drinks', 0);
    expect([[...o.gone], o.added, o.cells.get('2|2')]).toEqual([[], [], 'Tea']);
    await c.sendCells(ID);
    expect(c.rowsOverlay(await c.allChanges(), 'Drinks', Date.now() + 1000).cells.size).toBe(0);
    expect(c.rowsOverlay(await c.allChanges(), 'Pairs', 0).cells.size).toBe(0);
  });
});
