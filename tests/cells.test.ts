import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { CellEdit, Change } from '../src/data/cells';

// Made-up rows only. What happens to numbers changed on the Data page: where
// they land when the sheet has changed since, what is left alone, and what
// waits on the device.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(structuredClone(idb.get(k)))),
}));
vi.mock('../src/google/auth', () => ({
  getToken: async () => 'tok',
  dropToken: () => {},
  NeedsSignIn: class extends Error {},
  CantReach: class extends Error {},
}));

const ID = 'sheet-id-00000000000000000000';
const today = todayIso();
const day = (n: number) => addDays(today, -n);
const num = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
let rows: unknown[][];
let asked: string[][];
let sent: { range: string; values: unknown[][] }[][];
let down: boolean;

/** Tracking as Google serves it. A cell with a formula is { f, v }. */
function fakeApi() {
  asked = [];
  sent = [];
  down = false;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (down) throw new TypeError('Failed to fetch');
    const u = new URL(url);
    if (url.includes('/drive/v3/files/')) return json({ modifiedTime: 'm1' });
    if (u.pathname.endsWith('values:batchUpdate')) {
      const { data } = JSON.parse(String(init!.body)) as { data: { range: string; values: unknown[][] }[] };
      if (data.some((d) => d.values[0][0] === 66.6)) return json({ error: { message: 'Invalid value' } }, 400);
      for (const d of data) {
        const m = d.range.match(/!([A-Z]+)(\d+)/)!;
        const v = d.values[0][0];
        const typed = typeof v === 'string' && /^[\d.]+%$/.test(v) ? Number((parseFloat(v) / 100).toFixed(8)) : typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v;
        (rows[Number(m[2]) - 1] ??= [])[num(m[1])] = typed;
      }
      sent.push(data);
      return json({});
    }
    if (u.pathname.includes(':append')) {
      const { values } = JSON.parse(String(init!.body)) as { values: unknown[][] };
      const at = rows.length + 1;
      rows.push(...values.map((v) => [isoToSerial(String(v[0]))]));
      return json({ updates: { updatedRange: `'Tracking'!A${at}:A${rows.length}` } });
    }
    if (!u.pathname.endsWith('values:batchGet')) return json({ sheets: [{ properties: { title: 'Tracking' } }] });
    const formulas = u.searchParams.get('valueRenderOption') === 'FORMULA';
    const ranges = u.searchParams.getAll('ranges');
    asked.push(ranges);
    const cell = (x: unknown) => (x && typeof x === 'object' ? (formulas ? (x as { f: string }).f : (x as { v: unknown }).v) : x ?? '');
    return json({
      valueRanges: ranges.map((range) => {
        const a1 = range.slice(range.indexOf("'!") + 2);
        if (!range.startsWith("'Tracking'")) return { range };
        const whole = a1.match(/^(\d+):(\d+)$/);
        if (whole) return { range, values: rows.slice(Number(whole[1]) - 1, Number(whole[2])).map((r) => r.map(cell)) };
        const m = a1.match(/^([A-Z]+)(\d+):([A-Z]+)(\d*)$/)!;
        return { range, values: rows.slice(Number(m[2]) - 1, m[4] ? Number(m[4]) : undefined).map((r) => Array.from(r ?? []).slice(num(m[1]), num(m[3]) + 1).map(cell)) };
      }),
    });
  }));
}

const HEAD = [['', 'Measures', '', '', '', 'Rewards'], ['Date', 'Weight (Kg)', 'BF%', 'Water', 'Fat (kg)', 'Comments'], [''], [''], ['']];
const at = { weight: 1, fat: 2, water: 3, kg: 4, comments: 5 };
beforeEach(() => {
  vi.resetModules();
  idb.clear();
  vi.stubGlobal('navigator', { onLine: true });
  rows = [...HEAD.map((r) => [...r]), ...[4, 3, 2, 1].map((n) => [isoToSerial(day(n)), 80 + n, 0.2 + n / 100, 0.5 + n / 100, { f: `=B${10 - n}*C${10 - n}`, v: 25 }, ''])];
  fakeApi();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const COLUMN: Record<string, CellEdit['column'] & { label: string; as: CellEdit['as'] }> = {
  weight: { name: 'Weight (Kg)', group: 'Measures', letter: 'B', label: 'Weight', as: 'number' },
  fat: { name: 'BF%', group: 'Measures', letter: 'C', label: 'Body fat', as: 'percent' },
  water: { name: 'Water', group: 'Measures', letter: 'D', label: 'Water', as: 'percent' },
  kg: { name: 'Fat (kg)', group: 'Measures', letter: 'E', label: 'Fat', as: 'number' },
  comments: { name: 'Comments', group: 'Rewards', letter: 'F', label: 'Comments', as: 'text' },
};
const edit = (d: string, key: string, before: CellEdit['before'], after: CellEdit['after']): CellEdit => {
  const { label, as, ...column } = COLUMN[key];
  return { day: d, column, label, as, before, after };
};
const open = () => import('../src/data/cells');
const cell = (d: string, key: keyof typeof at) => rows.find((r) => r?.[0] === isoToSerial(d))?.[at[key]];
const last = (list: Change[]) => list[list.length - 1];

describe('changing cells of Tracking', () => {
  it('writes only the cells that changed, percentages as you would type them', async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(2), 'weight', 82, 79.5), edit(day(2), 'fat', 0.22, 0.214), edit(day(2), 'water', 0.52, 0.52)] });
    const [done] = await c.sendCells(ID);
    expect(done.state).toBe('saved');
    expect(sent).toEqual([[{ range: "'Tracking'!B8", values: [[79.5]] }, { range: "'Tracking'!C8", values: [['21.4%']] }]]);
    expect(done.cells.map((e) => e.row)).toEqual([8, 8, 8]);
    expect(await c.waitingChanges()).toEqual([]);
  });

  it('finds the day and the column again when either has moved since', async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(2), 'water', 0.52, 0.55)] });
    rows.splice(5, 0, [isoToSerial(day(9)), 99, 0.25, 0.4]);
    rows = rows.map((r, i) => [r[0], i === 1 ? 'New' : 1, ...r.slice(1)]);
    await c.sendCells(ID);
    expect(sent[0].map((d) => d.range)).toEqual(["'Tracking'!E9"]);
  });

  it("never writes over a formula: that column stays as it is, the rest is saved and the note says so", async () => {
    const c = await open();
    await c.addChange({ kind: 'cleared', what: 'a', cells: [edit(day(1), 'weight', 81, null), edit(day(1), 'kg', 25, null)] });
    const [done] = await c.sendCells(ID);
    expect([cell(day(1), 'weight'), cell(day(1), 'kg')]).toEqual(['', { f: '=B9*C9', v: 25 }]);
    expect(done).toMatchObject({ state: 'saved', note: 'Fat is worked out by your sheet and stayed as it was.' });
    await c.addChange({ kind: 'typed', what: 'b', cells: [edit(day(1), 'kg', 25, 30)] });
    expect(last(await c.sendCells(ID))).toMatchObject({ state: 'refused', note: 'Fat is worked out by your sheet, so nothing was changed.' });
  });

  it('adds the day at the end when the sheet has no row for it yet', async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(today, 'weight', null, 78)] });
    await c.addChange({ kind: 'typed', what: 'b', cells: [edit(today, 'fat', null, 0.2)] });
    await c.sendCells(ID);
    expect(rows.filter((r) => r[0] === isoToSerial(today))).toEqual([[isoToSerial(today), 78, 0.2]]);
    // Emptying a day that has no row adds nothing.
    await c.addChange({ kind: 'cleared', what: 'c', cells: [edit(day(400), 'weight', null, null)] });
    await c.sendCells(ID);
    expect(rows.length).toBe(10);
  });

  it('saves what you typed also when the sheet changed meanwhile, and keeps the value it replaced', async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(1), 'weight', 81, 79)] });
    rows[8][1] = 80.4;
    const [done] = await c.sendCells(ID);
    expect(done).toMatchObject({ state: 'saved', note: 'It was 80.4 in your sheet by then.' });
    await c.addChange(c.undoOf(done));
    await c.sendCells(ID);
    expect(cell(day(1), 'weight')).toBe(80.4);
  });

  it('leaves a move, a clear and an undo undone when the numbers are not what you saw', async () => {
    const c = await open();
    await c.addChange({ kind: 'moved', what: 'a', cells: [edit(day(1), 'weight', 81, null), edit(day(2), 'weight', null, 81)] });
    const [done] = await c.sendCells(ID);
    expect(done.state).toBe('refused');
    expect(done.note).toMatch(/^Weight on .+ has changed since: it's 82 now\.$/);
    expect([sent, cell(day(1), 'weight'), cell(day(2), 'weight')]).toEqual([[], 81, 82]);
  });

  it('swaps two days in one go and puts them back', async () => {
    const c = await open();
    const swap = await c.addChange({ kind: 'swapped', what: 'a', cells: [edit(day(1), 'weight', 81, 82), edit(day(2), 'weight', 82, 81), edit(day(1), 'fat', 0.21, 0.22), edit(day(2), 'fat', 0.22, 0.21)] });
    await c.sendCells(ID);
    expect(sent.length).toBe(1);
    expect([cell(day(1), 'weight'), cell(day(2), 'weight'), cell(day(1), 'fat'), cell(day(2), 'fat')]).toEqual([82, 81, 0.22, 0.21]);
    await c.addChange(c.undoOf(swap));
    expect(c.isUndone(await c.allChanges(), swap.id)).toBe(true);
    await c.sendCells(ID);
    expect([cell(day(1), 'weight'), cell(day(2), 'weight')]).toEqual([81, 82]);
  });

  it('builds changes that waited together on top of each other', async () => {
    const c = await open();
    const a = await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(1), 'weight', 81, 79)] });
    await c.addChange({ kind: 'moved', what: 'b', cells: [edit(day(1), 'weight', 79, null), edit(today, 'weight', null, 79)] });
    await c.addChange({ ...c.undoOf(a) });
    const done = await c.sendCells(ID);
    // Undoing the first no longer fits: the number has moved on.
    expect(done.map((x) => x.state)).toEqual(['saved', 'saved', 'refused']);
    expect([cell(day(1), 'weight'), cell(today, 'weight')]).toEqual(['', 79]);
  });

  it('writes nothing twice when an answer got lost', async () => {
    const c = await open();
    await c.addChange({ kind: 'moved', what: 'a', cells: [edit(day(1), 'weight', 81, null), edit(today, 'weight', null, 81)] });
    // It did arrive that time.
    rows[8][1] = '';
    rows.push([isoToSerial(today), 81]);
    const [done] = await c.sendCells(ID);
    expect([done.state, sent, done.cells[0].before]).toEqual(['saved', [], 81]);
  });

  it('keeps everything on the device while there is no connection', async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(1), 'weight', 81, 79)] });
    down = true;
    await expect(c.sendCells(ID)).rejects.toThrow();
    expect((await c.waitingChanges()).length).toBe(1);
    down = false;
    await c.sendCells(ID);
    expect(cell(day(1), 'weight')).toBe(79);
  });

  it("doesn't let a value Google won't take hold up the others", async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(1), 'weight', 81, 66.6)] });
    await c.addChange({ kind: 'typed', what: 'b', cells: [edit(day(2), 'weight', 82, 79)] });
    const done = await c.sendCells(ID);
    expect(done.map((x) => [x.state, x.note])).toEqual([['refused', "Google wouldn't take it: Invalid value"], ['saved', undefined]]);
    expect([cell(day(1), 'weight'), cell(day(2), 'weight')]).toEqual([81, 79]);
  });

  it('says so when a column is gone', async () => {
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(1), 'water', 0.51, 0.5)] });
    rows[1][3] = 'Something else';
    expect(last(await c.sendCells(ID))).toMatchObject({ state: 'refused', note: 'Your sheet has no column “Water” any more.' });
  });
});

describe('how values are sent', () => {
  it('marks text that Sheets would turn into something else', async () => {
    const { sheetValue } = await open();
    expect(['=1+1', '12 Dec', '1/2', '0412 345', 'true', '-', 'Dec'].map((v) => sheetValue('text', v))).toEqual(["'=1+1", "'12 Dec", "'1/2", "'0412 345", "'true", "'-", "'Dec"]);
    expect(['Slept badly', '2 x lawns', 'x', 'March past the shops'].map((v) => sheetValue('text', v))).toEqual(['Slept badly', '2 x lawns', 'x', 'March past the shops']);
  });

  it('sends percentages with their sign, except where the sheet holds plain numbers', async () => {
    const { sheetValue } = await open();
    expect([sheetValue('percent', 0.214), sheetValue('percent', 0.2), sheetValue('percent', 21.4), sheetValue('number', 0.9), sheetValue('percent', null)]).toEqual(['21.4%', '20%', 21.4, 0.9, '']);
  });
});

describe('showing a change before the sheet has been read again', () => {
  it('puts it on top of the copy until a later copy has it', async () => {
    const c = await open();
    const a = await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(1), 'weight', 81, 79)] });
    const key = c.cellKey(day(1), COLUMN.weight);
    expect(c.overlayOf(await c.allChanges(), Date.now() + 1e6).get(key)).toBe(79);
    await c.sendCells(ID);
    const { savedAt } = (await c.allChanges()).find((x) => x.id === a.id)!;
    expect(c.overlayOf(await c.allChanges(), savedAt!).get(key)).toBe(79);
    expect(c.overlayOf(await c.allChanges(), savedAt! + 1).has(key)).toBe(false);
  });

  it('reads an old row again after the app was closed right after saving', async () => {
    rows = [...HEAD.map((r) => [...r]), ...Array.from({ length: 400 }, (_, i) => [isoToSerial(day(399 - i)), 80, 0.2])];
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    let store = await import('../src/data/store');
    await store.fetchSnapshot(ID);
    vi.setSystemTime(Date.now() + 60_000);
    const c = await open();
    await c.addChange({ kind: 'typed', what: 'a', cells: [edit(day(300), 'weight', 80, 77)] });
    await c.sendCells(ID);
    // The app is closed and opened again: only what's on the device is left.
    vi.resetModules();
    vi.setSystemTime(Date.now() + 60_000);
    asked = [];
    store = await import('../src/data/store');
    const snap = await store.fetchSnapshot(ID);
    const row = 5 + 100;
    expect(snap.tracking[row - snap.trackingFirstRow][1]).toBe(77);
    // From that row on, not all of it, and next time only the recent rows again.
    const from = () => Number(asked.flat().map((r) => r.match(/^'Tracking'!A(\d+):[A-Z]+$/)?.[1]).filter(Boolean).pop());
    expect(from()).toBeLessThanOrEqual(row);
    expect(from()).toBeGreaterThan(50);
    vi.setSystemTime(Date.now() + 60_000);
    await store.fetchSnapshot(ID);
    expect(from()).toBeGreaterThan(300);
  });
});
