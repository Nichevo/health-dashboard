import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, NewChange } from '../src/data/cells';
import type { Raw } from '../src/data/dailyNumbers';
import { addDays, formatWithYear, isoToSerial, todayIso } from '../src/data/dates';
import type { Goal } from '../src/data/incoming';
import { parseSettings } from '../src/data/settings';
import type { Snapshot } from '../src/data/snapshot';
import { buildModel } from '../src/data/store';
import type { Line } from '../src/pages/useTable';
import { fakeGoogle } from './google';

// Made-up rows only. A table on the Data page: what it shows, and the changes
// its cells and buttons make. The hook runs as a plain function here.

const app = { changes: [] as Change[], changeCells: vi.fn(), saveSettings: vi.fn(async (_: Record<string, string>) => {}), addField: vi.fn(async () => {}), toast: vi.fn(), config: { healthSheetId: 'sheet-id-00000000000000000000' } };
vi.mock('../src/state', () => ({ useApp: () => app }));
const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(structuredClone(idb.get(k)))),
}));
vi.mock('../src/google/auth', () => ({ getToken: async () => 'tok', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));
/** What the hooks remember from one time to the next. */
let kept: { v: unknown; deps?: unknown[] }[] = [];
let place = 0;
const slot = (first: () => unknown) => (kept[place] ??= { v: first() }, kept[place++]);
vi.mock('preact/hooks', () => ({
  useMemo: (f: () => unknown) => f(),
  useRef: (v: unknown) => slot(() => ({ current: v })).v,
  useState: (v: unknown) => { const s = slot(() => (typeof v === 'function' ? v() : v)); return [s.v, (x: unknown) => { s.v = typeof x === 'function' ? x(s.v) : x; }]; },
  useEffect: (f: () => void, deps: unknown[]) => { const s = slot(() => undefined); if (!s.deps || deps.some((d, i) => d !== s.deps![i])) { s.deps = deps; f(); } },
}));
const { useTable } = await import('../src/pages/useTable');
const { rowsIn } = await import('../src/pages/RowsPanel');
const { forgetTabs } = await import('../src/data/tableRows');

const today = todayIso();
const T = isoToSerial(today);
const at = (h: number, m = 0) => (h * 3600 + m * 60) / 86400;
const said = (n: number) => formatWithYear(addDays(today, -n));
const DRINKS = parseSettings([]).tabs.drinks;

let tabs: Record<string, unknown[][]>;
beforeEach(() => {
  kept = [];
  idb.clear();
  forgetTabs();
  app.changes = [];
  vi.clearAllMocks();
  const box = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) });
  tabs = {
    Tracking: [
      ['', 'Food', 'Measures', '', '', '', 'Other Habits', '', 'Rewards'], [''],
      ['Date', 'Protein', 'Weight (Kg)', 'BMI', 'BF%', 'Fat (kg)', 'Chess', 'Waist (cm)', 'Comments'],
      // Older rows hold 25.1 where newer ones hold 0.251.
      ...[9, 8, 7].map((n) => [T - n, 100, 80, 24.6, 25 + n / 10, 20, 'x', '', '']),
      ...[4, 3, 2, 1].map((n) => [T - n, 100, 80 + n / 10, 24.7, 0.25 + n / 1000, { f: '=C7*E7', v: 20 }, n === 2 ? '' : 'x', '', n === 3 ? 'Late' : '']),
    ],
    [DRINKS]: [
      ['Date', 'Time', 'Drink', 'Volume (ml)', 'Balance (ml)', 'Caffeine (mg)', 'Alcohol (std)', 'Source'],
      [T - 2, at(8), 'Tea', 200, 200, '', '', 'App'],
      [T - 2, at(12), 'Water', 300, 300, '', '', 'App'],
      [T - 1, at(9), 'Juice', 150, 140, '', '', ''],
    ],
    Odds: [['Name', 'Size', 'Double'], ['A', 1, { f: '=ARRAYFORMULA(B2:B*2)', v: 2 }], ['B', 2, { v: 4 }], ['C', '', { v: 0 }]],
  };
  fakeGoogle(tabs);
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The page as it is now, with what the sheet says about the columns. */
async function page(id: string, settings: unknown[][] = [['height_m', 1.8]]) {
  const plain = (rows: unknown[][]) => rows.map((r) => r.map((x) => (x && typeof x === 'object' ? (x as { v: unknown }).v : x)));
  const tracking = plain(tabs.Tracking);
  const model = buildModel({ loadedAt: 1, header: tracking.slice(0, 3), tracking, trackingFirstRow: 1, settingsRows: [['key', 'value'], ...settings], testsRows: [], tabs: Object.keys(tabs), drinkRows: plain(tabs[DRINKS]) } as unknown as Snapshot);
  const look = () => { place = 0; return useTable(model, id); };
  // First the rows of a tab without a copy, then what the sheet says about its columns.
  for (let round = 0; round < 3; round++) { look(); for (let i = 0; i < 15; i++) await new Promise((r) => setTimeout(r, 0)); }
  const t = look();
  const c = (label: string, group?: string) => t.columns.find((x) => x.label === label && (group == null || x.group === group))!;
  const list = () => t.shown.map((l) => t.nameOf(l));
  return { t, c, list, again: look };
}
const made = (n = 0) => app.changeCells.mock.calls[app.changeCells.mock.calls.length - 1 - n][0] as NewChange;
/** As if a change is on this device by now. */
const keep = (c: NewChange, more: Partial<Change> = {}) => { const x = { ...c, id: `c${app.changes.length}`, at: Date.now(), tab: c.tab!, state: 'waiting' as const, ...more }; app.changes = [...app.changes, x]; return x; };

describe('a tab as a table', () => {
  it('has the newest rows first', async () => {
    const { list } = await page(DRINKS);
    expect(list()).toEqual([`${said(1)} 09:00 Juice`, `${said(2)} 12:00 Water`, `${said(2)} 08:00 Tea`]);
  });

  it('hides columns that were never used, once there are more than a few rows', async () => {
    const all = ['Date', 'Time', 'Drink', 'Volume (ml)', 'Balance (ml)', 'Caffeine (mg)', 'Alcohol (std)', 'Source'];
    const shows = (t: { visible: { label: string }[] }) => t.visible.map((x) => x.label);
    expect(shows((await page(DRINKS)).t)).toEqual(all);
    for (let i = 0; i < 20; i++) tabs[DRINKS].push([T, at(10), 'Water', 300, 300, '', '', 'App']);
    kept = [];
    const { t, c, again } = await page(DRINKS);
    expect(shows(t)).toEqual(all.filter((x) => !/Caff|Alc/.test(x)));
    // What you choose yourself is remembered.
    t.setColumns([c('Caffeine (mg)')], true);
    again().setColumns([c('Source')], false);
    kept = [];
    expect(shows((await page(DRINKS)).t)).toEqual(all.filter((x) => !/Alc|Source/.test(x)));
  });

  it('is read from the sheet when the app has no copy of it, with what the sheet works out itself', async () => {
    const { t, c } = await page('Odds');
    expect(t.lines.map((l) => [l.row, t.text(l, c('Name')), t.text(l, c('Double'))])).toEqual([[2, 'A', '2'], [3, 'B', '4'], [4, 'C', '0']]);
    expect(t.lines.map((l) => [t.auto(l, c('Size')), t.auto(l, c('Double'))])).toEqual([[false, true], [false, true], [false, true]]);
    t.put('typed', 'a', [{ line: t.lines[0], c: c('Double'), raw: 5 }]);
    expect(app.changeCells).not.toHaveBeenCalled();
  });

  it('counts and adds up what the other filters let through', async () => {
    const { t, c, again } = await page(DRINKS);
    t.setFilter(c('Source'), { in: ['App'] });
    const now = again();
    expect([now.shown.length, now.optionsOf(c('Drink')).map((x) => x.text), now.optionsOf(c('Source')).map((x) => [x.text, x.n]), now.sumsOf(c('Volume (ml)'))?.total]).toEqual([2, ['Tea', 'Water'], [['App', 2], ['', 1]], 500]);
    now.setSearch('tea');
    expect(again().shown).toHaveLength(1);
    now.clearFilters();
    expect(again().shown).toHaveLength(3);
  });
});

describe('changing a cell', () => {
  it('goes with the row as you saw it, to be sure it is the same one', async () => {
    const { t, c } = await page(DRINKS);
    const tea = t.shown[2];
    expect(t.save(tea, c('Volume (ml)'), '1,250')).toEqual({ ok: true, text: '1250' });
    expect(made()).toMatchObject({ kind: 'typed', what: `${said(2)} 08:00 Tea: Volume (ml) changed`, tab: DRINKS, rows: [{ row: 2, was: [T - 2, at(8), 'Tea', 200, 200, null, null, 'App'] }], cells: [{ row: 2, before: 200, after: 1250, column: { letter: 'D' } }] });
    t.save(tea, c('Time'), '7.30');
    expect(made().cells[0]).toMatchObject({ as: 'time', after: at(7, 30) });
  });

  it('is turned down when it makes no sense, and nothing when it stays the same', async () => {
    const { t, c } = await page(DRINKS);
    expect(t.save(t.shown[0], c('Volume (ml)'), 'a lot')).toEqual({ ok: false, why: 'Volume (ml) takes a number.' });
    expect(t.save(t.shown[0], c('Date'), said(1)).ok).toBe(true);
    expect(app.changeCells).not.toHaveBeenCalled();
  });

  it('shows at once, and the row stays where it is while you are at it', async () => {
    const first = await page(DRINKS);
    first.t.setSort({ index: first.c('Volume (ml)').index, down: true });
    const t = first.again();
    expect(t.shown.map((l) => t.at(l, 3))).toEqual([300, 200, 150]);
    t.save(t.shown[2], first.c('Volume (ml)'), '900');
    keep(made());
    const now = first.again();
    expect(now.at(now.lines[2], 3)).toBe(900);
    expect(now.lines).toBe(t.lines);
  });

  it('can be cleared for more rows at once, and undone', async () => {
    const { t, c, again } = await page(DRINKS);
    t.clear(t.shown.map((line) => ({ line, c: c('Source') })));
    expect(made()).toMatchObject({ kind: 'cleared', what: '2 cells in 2 rows cleared', cells: [{ row: 3, after: null }, { row: 2, after: null }] });
    const done = keep(made());
    expect(again().lastDone?.id).toBe(done.id);
    again().undo(done);
    expect(made()).toMatchObject({ kind: 'undone', undoes: done.id, cells: [{ row: 3, before: null, after: 'App' }, { row: 2, before: null, after: 'App' }] });
    keep(made());
    expect([again().lastDone, again().undone(done)]).toEqual([undefined, true]);
  });
});

describe('adding and taking out rows', () => {
  const row = (...v: Raw[]) => new Map(v.map((x, i) => [i, x]));

  it('adds a row below the last one, which you can change before the sheet has it', async () => {
    const { t, c, again } = await page(DRINKS);
    expect(t.add([row(T, at(7), 'Milk', 250)])).toBe(true);
    expect(made()).toMatchObject({ kind: 'added', whole: 'in', what: `${said(0)} 07:00 Milk added`, rows: [{ row: 0, was: [T, at(7), 'Milk', 250, null, null, null, null], twins: 0 }] });
    const put = keep(made());
    const now = again();
    expect([now.nameOf(now.shown[0]), now.shown[0].row]).toEqual([`${said(0)} 07:00 Milk`, 0]);
    now.save(now.shown[0], c('Volume (ml)'), '300');
    expect(made()).toMatchObject({ kind: 'typed', of: put.id, rows: [{ row: 0 }], cells: [{ row: 0, before: 250, after: 300 }] });
    now.remove([now.shown[0]]);
    expect(made()).toMatchObject({ kind: 'removed', whole: 'out', of: put.id });
    // The same row still when it gets its number.
    app.changes = [{ ...put, state: 'saved', savedAt: Date.now(), rows: [{ ...put.rows![0], row: 5 }] }];
    expect(again().shown[0]).toEqual({ key: now.shown[0].key, row: 5 });
  });

  it('notes how many there are like it, so that adding it twice by accident is noticed', async () => {
    const { t } = await page(DRINKS);
    t.add([row(T - 2, at(8), 'Tea', 200, 200, null, null, 'App')]);
    expect(made().rows![0].twins).toBe(1);
  });

  it('takes rows out, those in the sheet and those still to be added', async () => {
    const { t, again } = await page(DRINKS);
    t.add([row(T, at(7), 'Milk', 250), row(T, at(8), 'Soup', 200)]);
    const put = keep(made());
    const now = again();
    app.changeCells.mockClear();
    now.remove(now.shown.slice(0, 3));
    // Of those added together the last one first: they're counted from the first.
    expect(app.changeCells.mock.calls.map(([x]) => [x.rows[0].row, x.of, x.nth])).toEqual([[4, undefined, undefined], [0, put.id, 1], [0, put.id, undefined]]);
    keep(made(2));
    expect(again().shown.map((l) => l.row)).toEqual([0, 0, 3, 2]);
  });

  it('stops before a change of thousands of rows', async () => {
    const { t } = await page(DRINKS);
    expect(t.add(Array.from({ length: 2001 }, () => row(T)))).toBe(false);
    expect([app.changeCells.mock.calls.length, app.toast.mock.calls[0][0]]).toEqual([0, "That's 2,001 rows. Do at most 2,000 at once."]);
  });
});

describe('all of Tracking', () => {
  it('has a row for each day up to today, found by its day', async () => {
    const { t, c, list } = await page('Tracking');
    expect(list()).toEqual([0, 1, 2, 3, 4, 7, 8, 9].map(said));
    expect([t.text(t.shown[1], c('BF%')), t.text(t.shown[5], c('BF%'))]).toEqual(['25.1%', '25.7%']);
    expect([t.auto(t.shown[1], c('Fat (kg)')), t.auto(t.shown[7], c('Fat (kg)'))]).toEqual([true, false]);
  });

  it('changes the BMI along with the weight', async () => {
    const { t, c } = await page('Tracking');
    t.save(t.shown[1], c('Weight (Kg)'), '81');
    expect(made().cells.map((e) => [e.day, e.column.name, e.after, !!e.quiet])).toEqual([[addDays(today, -1), 'Weight (Kg)', 81, false], [addDays(today, -1), 'BMI', 25, true]]);
  });

  it('writes a percentage the way the rows around it have it', async () => {
    const { t, c } = await page('Tracking');
    t.save(t.shown[2], c('BF%'), '24.5');
    expect(made().cells[0].after).toBe(0.245);
    t.save(t.shown[6], c('BF%'), '24.5%');
    expect(made().cells[0].after).toBe(24.5);
  });

  it('puts a column with your daily numbers, or takes it off again', async () => {
    const { t, c } = await page('Tracking');
    expect(['Protein', 'Weight (Kg)', 'Chess', 'Date', 'Fat (kg)'].map((x) => t.onDaily(c(x)))).toEqual(['off', undefined, undefined, undefined, undefined]);
    t.setDaily(c('Protein'), true);
    expect(app.saveSettings).toHaveBeenLastCalledWith({ daily_columns: 'Food › Protein: number' });
    const next = await page('Tracking', [['height_m', 1.8], ['daily_columns', 'Food › Protein: number; Other Habits › Waist (cm): number']]);
    expect(next.t.onDaily(next.c('Protein'))).toBe('on');
    next.t.setDaily(next.c('Protein'), false);
    expect(app.saveSettings).toHaveBeenLastCalledWith({ daily_columns: 'Other Habits › Waist (cm): number' });
  });
});

describe('a column of your own', () => {
  it('goes to the right of everything, and shows although nothing is in it', async () => {
    const { t, again } = await page('Tracking');
    expect(t.canAdd).toBe(true);
    await t.addField({ name: 'Naps', kind: 'time', band: 'Other Habits', daily: false });
    expect(app.addField).toHaveBeenLastCalledWith('Tracking', { index: 9, head: 3, name: 'Naps', band: 'Other Habits', format: { type: 'TIME', pattern: 'hh:mm' } }, undefined);
    await t.addField({ name: 'Mood', kind: 'number', band: 'Measures', daily: true });
    expect(app.addField).toHaveBeenLastCalledWith('Tracking', { index: 9, head: 3, name: 'Mood', band: 'Measures' }, { daily_columns: 'Measures › Mood: number' });
    await expect(t.addField({ name: 'chess', kind: 'tick', band: 'Other Habits', daily: true })).rejects.toThrow('There is a column “Chess” already.');
    tabs.Tracking[0][9] = 'Other Habits';
    tabs.Tracking[2][9] = 'Naps';
    const next = await page('Tracking');
    expect(next.t.visible.map((x) => [x.label, x.kind])).toContainEqual(['Naps', 'time']);
    expect(again().canAdd).toBe(true);
  });

  it('is not for tabs that are written as a whole, or between two tables', async () => {
    tabs.Settings = [['key', 'value'], ['height_m', 1.8]];
    tabs.Pairs = [['Day', 'Amount', '', 'Name', 'Colour'], [T, 5, '', 'A', 'red'], [T, 6, '', 'B', 'blue']];
    expect([(await page('Settings')).t.canAdd, (await page('Pairs')).t.canAdd, (await page('Pairs~2')).t.canAdd]).toEqual([false, false, true]);
  });
});

describe('rows from somewhere else', () => {
  const to = (list: (import('../src/data/tables').TableColumn | undefined)[]) => list.map((c): Goal | undefined => c && { c, names: [c.label] });

  it('go below the last one, without those that are there already', async () => {
    const { t, c } = await page(DRINKS);
    const lines = [[addDays(today, 0), '07:00', 'Milk', '250'], [addDays(today, -1), '09:00', 'Juice', '150'], ['', '', 'Total', '400']];
    const got = rowsIn(t, lines, to(['Date', 'Time', 'Drink', 'Volume (ml)'].map((x) => c(x))), 1, {});
    expect([got.way, got.rows.map((r) => [...r.cells.values()]), got.notes]).toEqual(['new', [[T, at(7), 'Milk', 250]], ['1 row is in the table already, so it stays out.', '1 row without a date stays out.']]);
    expect([0, 1, 2].map((i) => got.goes(i))).toEqual([{ name: 'New', out: false }, { name: '', out: true }, { name: '', out: true }]);
    expect(rowsIn(t, lines, to([undefined, undefined, c('Drink')]), 1, {}).needs).toBe('Choose which column goes to Date.');
    expect(rowsIn(t, lines, [undefined], 1, {}).needs).toBe('Choose which column goes where.');
  });

  it('go over the rows from where you pasted them, up or down', async () => {
    const { t, c } = await page(DRINKS);
    const paste = (up: boolean, from: Line) => { const got = rowsIn(t, [['10'], ['20'], ['lots']], to([c('Volume (ml)')]), 1, { over: true, at: from, up }); return [got.puts.map((x) => [x.line.row, x.raw]), got.bad.map((x) => x.line), got.notes]; };
    expect(paste(false, t.shown[0])).toEqual([[[4, 10], [3, 20]], [3], []]);
    expect(paste(true, t.shown[1])).toEqual([[[3, 10], [4, 20]], [], ['1 row would go past the first row here, so it stays out.']]);
  });

  it('go to their own days in Tracking, and only fill what is empty unless you say so', async () => {
    const { t, c } = await page('Tracking');
    const day = (n: number, clock = '') => `${addDays(today, -n)}${clock}`;
    const lines = [[day(2, ' 19:00'), '99', '9'], [day(2, ' 07:00'), '85.5', '90'], [day(0, ' 07:00'), '81', '91'], [day(5), '82', '92'], ['', '83', '93'], [day(1), '80.1', '']];
    const goals = to([c('Date'), c('Weight (Kg)'), c('Waist (cm)')]);
    const got = rowsIn(t, lines, goals, 2, {});
    const say = (x: typeof got) => x.puts.map((p) => [p.line.day, p.c.label, p.raw]);
    expect([got.way, say(got), got.differ]).toEqual(['days', [[day(2), 'Waist (cm)', 90], [day(0), 'Weight (Kg)', 81], [day(0), 'Waist (cm)', 91]], 1]);
    expect(got.notes).toEqual(['1 row without a date stays out.', '1 day is in it more than once: the earliest one counts.', '1 day has no row in Tracking, so it stays out.']);
    expect(lines.map((_, i) => got.goes(i).name)).toEqual(['', said(2), said(0), '', '', said(1)]);
    expect(say(rowsIn(t, lines, goals, 2, { replace: true }))).toContainEqual([day(2), 'Weight (Kg)', 85.5]);
    expect(rowsIn(t, lines, to([undefined, c('Weight (Kg)')]), 2, {}).needs).toBe('Choose which column has the date.');
  });
});
