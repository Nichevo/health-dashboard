import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, formatWithDay, isoToSerial, todayIso } from '../src/data/dates';
import type { Change } from '../src/data/cells';
import type { Snapshot } from '../src/data/snapshot';
import { buildModel } from '../src/data/store';

// Made-up rows only. What the Data page shows for each day, and the changes
// its buttons make: the hook runs as a plain function here.

const app = { changes: [] as Change[], changeCells: vi.fn(), saveSettings: vi.fn(async (_: Record<string, string>) => {}), toast: vi.fn() };
vi.mock('../src/state', () => ({ useApp: () => app }));
vi.mock('preact/hooks', async (real) => ({ ...(await real<object>()), useMemo: (f: () => unknown) => f() }));
const { useDaily, listDays, isGap } = await import('../src/pages/useDaily');

const today = todayIso();
const day = (n: number) => addDays(today, -n);
const HEADS = ['Date', 'Weight (Kg)', 'BMI', 'BF%', 'Water', 'Protein', 'Muscle (kg)', 'Bone mass (kg)', 'Chess', 'Lawns', 'Comments'];
const GROUPS = ['', 'Measures', '', '', '', '', '', '', 'Other Habits', '', 'Rewards'];
/** Day `n` ago: 80 kg give or take, and everything adds up. */
function numbers(n: number): unknown[] {
  const kg = Number((80 + (n % 3) * 0.1).toFixed(1));
  const muscle = 57 + (n % 2) * 0.1;
  return [isoToSerial(day(n)), kg, n % 3 ? 24.7 : 24.6, Number(((kg - muscle - 3) / kg).toFixed(3)), 0.54 + (n % 4) * 0.001, 0.17, muscle, 3, n % 2 ? 'x' : '', n === 3 ? 'Front lawn' : '', ''];
}
const at = (name: string) => HEADS.indexOf(name);

let rows: Map<number, unknown[]>;
beforeEach(() => {
  app.changes = [];
  vi.clearAllMocks();
  rows = new Map(Array.from({ length: 40 }, (_, i) => [i + 1, numbers(i + 1)]));
});
/** The page, with the days as they are in `rows`. */
function page(settings: unknown[][] = [['height_m', 1.8]]) {
  const list = [...rows].sort((a, b) => b[0] - a[0]).map(([, r]) => r);
  const snap = { loadedAt: Date.now(), header: [GROUPS, HEADS, [''], [''], ['']], tracking: list, trackingFirstRow: 6, settingsRows: [['key', 'value'], ...settings], testsRows: [], tabs: ['Tracking'] } as Snapshot;
  const d = useDaily(buildModel(snap));
  const col = (key: string) => d.cols.find((c) => c.key === key)!;
  return { d, col };
}
/** The last change made, as "day column" to what it held and will hold. */
const made = () => {
  const c = app.changeCells.mock.lastCall![0] as Pick<Change, 'kind' | 'what' | 'cells'>;
  return { kind: c.kind, what: c.what, cells: Object.fromEntries(c.cells.map((e) => [`${e.day === today ? 0 : Math.round((Date.parse(today) - Date.parse(e.day)) / 864e5)} ${e.column.name}`, [e.before, e.after]])) };
};
const label = formatWithDay;

describe('typing over a number', () => {
  it('changes that cell, and the BMI along with the weight', () => {
    const { d, col } = page();
    expect(d.type(day(2), col('weight'), '81,0')).toEqual({ ok: true, raw: 81 });
    expect(made()).toEqual({ kind: 'typed', what: `${label(day(2))}: weight changed`, cells: { '2 Weight (Kg)': [80.2, 81], '2 BMI': [24.7, 25] } });
    d.type(day(2), col('bodyFat'), '25.1');
    expect(made().cells).toEqual({ '2 BF%': [numbers(2)[at('BF%')], 0.251] });
  });

  it('makes no change when the number stays the same or can’t be right', () => {
    const { d, col } = page();
    d.type(day(2), col('weight'), '80.20');
    expect(d.type(day(2), col('weight'), '802').ok).toBe(false);
    expect(app.changeCells).not.toHaveBeenCalled();
  });

  it('shows it at once, and the BMI worked out from it', () => {
    const { d, col } = page();
    d.type(day(2), col('weight'), '81');
    app.changes = [{ ...(app.changeCells.mock.lastCall![0] as Change), id: 'a', at: Date.now(), tab: 'Tracking', state: 'waiting' }];
    const now = page();
    expect([now.d.text(day(2), now.col('weight')), now.d.text(day(2), now.col('bmi')), now.d.text(day(3), now.col('weight'))]).toEqual(['81.0', '25.0', '80.0']);
    expect([now.d.waiting, now.d.lastDone?.id]).toEqual([1, 'a']);
  });
});

describe('the BMI', () => {
  it('is the one in the sheet, or worked out from the weight where there is none', () => {
    rows.get(2)![at('BMI')] = 24.8;
    rows.get(3)![at('BMI')] = '';
    rows.get(4)![at('BMI')] = rows.get(4)![at('Weight (Kg)')] = '';
    const { d, col } = page();
    expect([2, 3, 4].map((n) => d.text(day(n), col('bmi')))).toEqual(['24.8', '24.6', '']);
  });
});

describe('numbers on the wrong day', () => {
  it('moves the scale’s numbers to a missed day and leaves the chores', () => {
    rows.delete(4);
    const { d } = page();
    expect([d.missed(day(4)), d.missed(day(3)), d.missed(today)]).toEqual([true, false, false]);
    expect(d.move(day(3), day(4))).toBe(true);
    const { kind, what, cells } = made();
    expect([kind, what]).toEqual(['moved', `${label(day(3))} moved to ${label(day(4))}`]);
    expect([cells['3 Weight (Kg)'], cells['4 Weight (Kg)'], cells['3 Lawns'], cells['4 BMI']]).toEqual([[80, null], [null, 80], undefined, [null, 24.6]]);
  });

  it('takes the chores and comments along when asked, without losing any', () => {
    rows.get(2)![at('Lawns')] = 'Back lawn';
    rows.get(3)![at('Comments')] = 'Slept badly';
    const { d } = page();
    d.move(day(3), day(2), true);
    const { cells } = made();
    expect(cells['2 Lawns']).toEqual(['Back lawn', 'Back lawn, Front lawn']);
    expect([cells['2 Comments'], cells['3 Comments'], cells['2 Chess'], cells['3 Chess']]).toEqual([['', 'Slept badly'].map((v) => v || null), ['Slept badly', null], [null, 'x'], ['x', null]]);
  });

  it('swaps two days', () => {
    const { d } = page();
    d.swap(day(1), day(2));
    const { kind, cells } = made();
    expect([kind, cells['1 Weight (Kg)'], cells['2 Weight (Kg)']]).toEqual(['swapped', [80.1, 80.2], [80.2, 80.1]]);
    // What's the same on both days isn't touched.
    expect(cells['1 Bone mass (kg)']).toBeUndefined();
  });

  it('puts swapped columns right with one tap, also in rows that hold plain percentages', () => {
    for (const r of rows.values()) for (const h of ['BF%', 'Water', 'Protein']) r[at(h)] = Number((Number(r[at(h)]) * 100).toFixed(1));
    const [fat, water] = [rows.get(5)![at('BF%')], rows.get(5)![at('Water')]];
    rows.get(5)![at('BF%')] = water;
    rows.get(5)![at('Water')] = fat;
    const { d } = page();
    const f = d.flag(day(5))!;
    expect(f.fix?.label).toBe('Swap them');
    d.fix(day(5), f);
    expect(made()).toEqual({ kind: 'swapped', what: `${label(day(5))}: body fat and water swapped`, cells: { '5 BF%': [water, fat], '5 Water': [fat, water] } });
  });

  it('leaves a day alone once you said that it is right', () => {
    rows.get(5)![at('Weight (Kg)')] = 90;
    const { d } = page();
    expect(d.flag(day(5))?.kind).toBe('far');
    d.itsRight(day(5));
    expect(app.saveSettings).toHaveBeenCalledWith({ days_checked: day(5) });
    // Google keeps a single date as its number.
    for (const kept of [day(5), isoToSerial(day(5)), `${day(9)}, ${day(5)}`]) expect(page([['height_m', 1.8], ['days_checked', kept]]).d.flag(day(5))).toBeUndefined();
  });

  it('empties a day but not what is worked out, and undoes it again', () => {
    const { d } = page();
    d.clear(d.scale.map((c) => ({ day: day(1), c })));
    const { kind, what, cells } = made();
    expect([kind, what, cells['1 Weight (Kg)'], cells['1 BMI']]).toEqual(['cleared', `${label(day(1))}: 6 numbers cleared`, [80.1, null], [24.7, null]]);
    d.undo({ ...(app.changeCells.mock.lastCall![0] as Change), id: 'a' });
    expect([made().kind, made().cells['1 Weight (Kg)']]).toEqual(['undone', [null, 80.1]]);
  });
});

describe('likely numbers', () => {
  /** Today, with these numbers and nothing else. */
  const only = (v: Record<string, unknown>) => { rows.set(0, HEADS.map((h) => (h === 'Date' ? isoToSerial(today) : v[h] ?? ''))); return page(); };

  it('come up once there is a weight, for what is not there yet', () => {
    const { d } = only({ 'Weight (Kg)': 80.1 });
    expect([...d.likely(today).keys()]).toEqual(['bodyFat', 'water', 'bodyProtein', 'muscle', 'bone']);
    expect(d.likely(today).get('bone')).toBe('3.0');
    expect([...only({}).d.likely(today)]).toEqual([]);
    // On Today the weight can be saved before the sheet has been read again.
    expect(only({}).d.likely(today, 80.1).size).toBe(5);
    expect(app.changeCells).not.toHaveBeenCalled();
  });

  it('follow what you put right', () => {
    const { d } = only({ 'Weight (Kg)': 80.1, 'Muscle (kg)': 57.1 });
    // 80.1 less 57.1 and 3.
    expect(d.likely(today).get('bodyFat')).toBe('25.0');
    expect(d.likely(today).has('muscle')).toBe(false);
  });

  it('are saved in one go when you say so, and leave alone what you typed', () => {
    const { d } = only({ 'Weight (Kg)': 80.1, 'Muscle (kg)': 57.1 });
    d.saveLikely(today);
    const { what, cells } = made();
    expect(what).toBe(`${label(today)}: the other 4 numbers added`);
    expect(Object.keys(cells)).toEqual(['0 BF%', '0 Water', '0 Protein', '0 Bone mass (kg)']);
    // Held the way the rows around it hold a percentage.
    expect(cells['0 BF%']).toEqual([null, 0.25]);
  });

  it("don't come up for an old day, unless its weight was typed just now", () => {
    rows.set(20, numbers(20).map((v, i) => (i < 2 ? v : '')));
    const { d, col } = page();
    expect(d.likely(day(20)).size).toBe(0);
    d.type(day(20), col('weight'), '80.3');
    app.changes = [{ ...(app.changeCells.mock.lastCall![0] as Change), id: 'a', at: Date.now(), tab: 'Tracking', state: 'waiting' }];
    expect(page().d.likely(day(20)).size).toBe(5);
  });
});

describe('the days on the Data page', () => {
  const end = '2026-12-24';
  it('always starts with today, however long ago the last row was', () => {
    expect(listDays([], end)).toEqual([end]);
    expect(listDays(['2026-01-01'], end)).toEqual([end, { from: '2026-01-02', to: '2026-12-23' }, '2026-01-01']);
    expect(listDays([end], end)).toEqual([end]);
  });

  it('lists every day up to today, newest first, also days the sheet has no row for', () => {
    expect(listDays(['2026-12-18', '2026-12-20', '2026-12-22', '2026-12-30'], end)).toEqual(['2026-12-24', '2026-12-23', '2026-12-22', '2026-12-21', '2026-12-20', '2026-12-19', '2026-12-18']);
  });

  it('shows a long stretch without rows as one line', () => {
    const list = listDays(['2024-01-01', '2024-01-02', '2026-12-23'], end);
    expect(list).toEqual(['2026-12-24', '2026-12-23', { from: '2024-01-03', to: '2026-12-22' }, '2024-01-02', '2024-01-01']);
    expect(list.filter(isGap).length).toBe(1);
  });

  it('lists a month without rows day by day', () => {
    expect(listDays([addDays(end, -32), end], end).length).toBe(33);
    expect(listDays([addDays(end, -33), end], end).length).toBe(3);
  });
});
