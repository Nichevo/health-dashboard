import { describe, expect, it } from 'vitest';
import type { Raw } from '../src/data/dailyNumbers';
import { isoToSerial } from '../src/data/dates';
import { buildHeaderMap } from '../src/data/headers';
import { parseSettings } from '../src/data/settings';
import { arrange, findTables, headingRow, kindOf, passes, plain, read, rowName, sayFilter, seenTable, show, sumUp, tableGroups, trackingTable, usualSort, valuesIn, writtenWhole, type Filter, type TableColumn, type View } from '../src/data/tables';

// Made-up rows only. Any tab as a table: where it starts, what its columns
// hold, and how cells are shown, typed, sorted and filtered.

const TODAY = '2026-03-20';
const D = isoToSerial('2026-03-02');
const at = (h: number, m = 0) => (h * 3600 + m * 60) / 86400;
/** A column as the page has it, for the parts that need just one. */
const col = (kind: TableColumn['kind'], more: Partial<TableColumn> = {}): TableColumn => ({ index: 0, letter: 'A', name: 'A', label: 'A', group: '', kind, places: 0, empty: false, ...more });

const DRINKS: unknown[][] = [
  ['Date', 'Time', 'Drink', 'Volume (ml)', 'Source'],
  [D, at(8), 'Tea', 200, 'App'],
  [D, at(12), 'Water', 300, 'App'],
  [D, at(9, 30), 'Water', 300, 'App'],
  [D + 1, at(8), 'Juice', 150, ''],
];
const drinks = () => findTables('Drinks', DRINKS)[0];
const byName = (t: { columns: TableColumn[] }, name: string) => t.columns.find((c) => c.name === name)!;

describe('finding the tables on a tab', () => {
  it('takes the first row of only words as the headings, below a title or a note', () => {
    expect(headingRow(DRINKS)).toBe(0);
    expect(headingRow([['My plan'], [], ['', 'Week', 'Goal', 'Done'], ['', D, 5, 3], ['', D + 7, 5, 4]])).toBe(2);
    expect(headingRow([[1, 2], [3, 4]])).toBe(-1);
    const [t] = findTables('Loose', [[1, 'a'], [2, 'b']]);
    expect([t.head, t.columns.map((c) => c.label)]).toEqual([0, ['Column A', 'Column B']]);
  });

  it('keeps two tables that stand side by side apart, and a loose note with the one before it', () => {
    const rows = [['Day', 'Amount', '', 'Name', 'Colour', '', 'Note'], [D, 5, '', 'A', 'red', '', 'mind the step'], [D + 1, 6, '', 'B', 'blue', '', '']];
    const [a, b, ...more] = findTables('Pairs', rows);
    expect(more).toEqual([]);
    expect([a.id, a.title, a.columns.map((c) => c.letter), b.id, b.title, b.columns.map((c) => c.letter)]).toEqual(['Pairs', 'Pairs', ['A', 'B'], 'Pairs~2', 'Pairs: Name', ['D', 'E', 'G']]);
    expect([a.beside, b.beside, drinks().beside]).toEqual([true, true, undefined]);
    // What goes with a change to its rows names every column in between too.
    expect(seenTable(b)).toEqual({ head: 1, first: 3, names: ['Name', 'Colour', '', 'Note'], as: ['text', 'text', 'text', 'text'], beside: true });
  });

  it('gives the columns of Tracking the band they stand under', () => {
    const rows = [['', 'Measures', '', 'Other Habits', ''], [], ['Date', 'Weight (Kg)', 'BF%', 'Chess', ''], [D, 80.2, 0.251, 'x', ''], [D + 1, 80, 0.249, '', '']];
    const t = trackingTable(buildHeaderMap(rows), rows, new Map([[2, 'PERCENT']]), new Map([[3, 'tick']]));
    expect(t.columns.map((c) => [c.label, c.group, c.kind])).toEqual([['Date', '', 'date'], ['Weight (Kg)', 'Measures', 'number'], ['BF%', 'Measures', 'percent'], ['Chess', 'Other Habits', 'tick']]);
    expect(t.head).toBe(3);
  });

  it('lists your own tabs first, each one once', () => {
    const names = parseSettings([]).tabs;
    const groups = tableGroups([names.ouraDaily, 'Odds and ends', 'Tracking', '_hidden', names.drinks, 'Settings', 'Oura Extra'], names);
    expect(groups.map((g) => [g.name, g.list.map((x) => x.tab)])).toEqual([
      ['What you keep yourself', ['Tracking', names.drinks]], ['From your devices and apps', [names.ouraDaily, 'Oura Extra']], ['Lists and settings', ['Settings']], ['Other tabs', ['Odds and ends']],
    ]);
  });

  it('offers no column of your own where the app or a feed writes whole rows', () => {
    const names = parseSettings([]).tabs;
    expect(['Tracking', names.drinks, names.fasts, names.labs, 'Odds and ends'].map((t) => writtenWhole(t, names))).toEqual(Array(5).fill(false));
    expect([names.checkins, names.suppLog, names.ouraDaily, 'Oura Extra', 'FatSecret Entries', 'Settings', 'Findings'].map((t) => writtenWhole(t, names))).toEqual(Array(7).fill(true));
  });
});

describe('what a column holds', () => {
  it('is told by what is in it', () => {
    expect(drinks().columns.map((c) => c.kind)).toEqual(['date', 'time', 'text', 'number', 'text']);
    expect(kindOf(['x', 'x', 'X', 'x', 'x', 'x', 'x', 'x', 'x', 'x'], 'Chess')).toBe('tick');
    expect(kindOf([D + at(7), D + 1 + at(7, 15)], 'Woke')).toBe('datetime');
    expect(kindOf(['2026-03-02', '2026-03-03'], 'Opened')).toBe('date');
    expect(kindOf(['2026-03-02 07:15', '2026-03-03 07:00'], 'Woke')).toBe('datetime');
    // Numbers as large as a day number are only days when something says so.
    expect(kindOf([45001, 45002], 'Steps')).toBe('number');
    expect(kindOf([0.25, 0.5], 'Share')).toBe('number');
    expect(kindOf([0.251, 0.249], 'Fat %')).toBe('percent');
  });

  it('goes by the format of its cells when that is known', () => {
    expect([kindOf([45001, 45002], 'Steps', 'DATE'), kindOf([0.25], 'Share', 'PERCENT'), kindOf([D], 'Day', 'NUMBER'), kindOf([], 'Later', 'TIME')]).toEqual(['date', 'percent', 'number', 'time']);
    // Not for words, whatever format their cells have.
    expect(kindOf(['a', 'b'], 'Note', 'DATE')).toBe('text');
  });

  it("isn't thrown off by one slip of the finger", () => {
    const many = (v: unknown) => Array.from({ length: 30 }, () => v);
    expect(kindOf([...many(80.2), '80..2'], 'Weight')).toBe('number');
    expect(kindOf([...many(D), 'soon'], 'Date')).toBe('date');
    // Then it takes words too: only a column of nothing but numbers turns them down.
    const rows = [['Weight'], ...many(80.2).map((v) => [v])];
    expect([findTables('A', rows)[0].columns[0].strict, findTables('A', [...rows, ['80..2']])[0].columns[0].strict]).toEqual([true, undefined]);
  });

  it('knows how many decimals to show', () => {
    const c = (...v: number[]) => { const x = findTables('A', [['Value'], ...v.map((n) => [n])])[0].columns[0]; return v.map((n) => show(x, n)); };
    expect(c(57, 56.8, 57.2)).toEqual(['57.0', '56.8', '57.2']);
    expect(c(3, 4, 5, 6, 7.5)).toEqual(['3', '4', '5', '6', '7.5']);
    expect(c(1650, 1700)).toEqual(['1650', '1700']);
    expect(c(0.1234, 0.5)).toEqual(['0.123', '0.5']);
    expect(c(12.3456, 1)).toEqual(['12.35', '1']);
  });
});

describe('showing a cell', () => {
  it('writes days, times and percentages as you would', () => {
    expect([show(col('date'), D), show(col('date'), isoToSerial('2025-12-31')), show(col('datetime'), D + at(21, 5)), show(col('time'), at(7, 5)), show(col('time'), at(26, 30))]).toEqual(['Mon 2 Mar 2026', 'Wed 31 Dec 2025', 'Mon 2 Mar 2026 21:05', '07:05', '26:30']);
    expect([show(col('percent', { places: 3 }), 0.25), show(col('percent', { places: 3 }), 25.1), show(col('percent', { places: 3, even: true }), 0.25)]).toEqual(['25%', '25.1%', '25.0%']);
    expect([show(col('number'), null), show(col('number'), 'n/a'), show(col('text'), 'Tea')]).toEqual(['', 'n/a', 'Tea']);
  });

  it("leaves what isn't a day or time as it is", () => {
    expect([show(col('date'), 12), show(col('date'), 'soon'), show(col('time'), -3)]).toEqual(['12', 'soon', '-3']);
  });

  it('copies them the way other spreadsheets read', () => {
    expect([plain(col('date'), D), plain(col('datetime'), D + at(21, 5)), plain(col('percent'), 0.2514), plain(col('number', { places: 1 }), 80.25), plain(col('text'), 'Tea')]).toEqual(['2026-03-02', '2026-03-02 21:05', '25.14%', '80.25', 'Tea']);
  });
});

describe('reading what you type', () => {
  const typed = (c: TableColumn, t: string) => { const got = read(c, t, TODAY); return got.ok ? got.raw : got.why; };
  it('takes a date in many ways', () => {
    expect(['2/3', '2.3.', '2 Mar', '2/3/26', '2026-03-02', 'Mon 2 Mar', 'Mon 2 Mar 2026', 'today', 'yesterday'].map((t) => typed(col('date'), t))).toEqual([D, 'A takes a date, such as 17/12 or 17 Dec 2026.', D, D, D, D, D, D + 18, D + 17]);
    // The last time it was that day.
    expect(typed(col('date'), '24/12')).toBe(isoToSerial('2025-12-24'));
  });

  it('takes a time in many ways', () => {
    expect(['7:05', '7.05', '0705', '7:05 pm', '7', '25:00', 'soon'].map((t) => typed(col('time'), t))).toEqual([at(7, 5), at(7, 5), at(7, 5), at(19, 5), at(7), 'A takes a time, such as 21:30.', 'A takes a time, such as 21:30.']);
    const both = 'A takes a date and a time, such as 17/12 21:30.';
    expect(['2/3 21:05', '2 Mar 2026, 9.05 pm', '2026-03-02T21:05', 'yesterday 9 pm', '2/3', '2 Mar 2026'].map((t) => typed(col('datetime'), t))).toEqual([D + at(21, 5), D + at(21, 5), D + at(21, 5), D + 17 + at(21), both, both]);
  });

  it('keeps dates as text where the sheet holds them as text', () => {
    const [t] = findTables('Bottles', [['Name', 'Opened'], ['A', '2026-03-02'], ['B', '2026-03-05']]);
    expect(typed(byName(t, 'Opened'), '9/3')).toBe('2026-03-09');
  });

  it('takes numbers, and turns words down only where there are none yet', () => {
    expect([typed(col('number'), '1,650'), typed(col('number'), '80,5'), typed(col('percent'), '25.1'), typed(col('percent'), '25.1%')]).toEqual([1650, 80.5, 0.251, 0.251]);
    expect([typed(col('number', { strict: true }), 'lots'), typed(col('number'), 'lots')]).toEqual(['A takes a number.', 'lots']);
    expect([typed(col('text'), '12'), typed(col('text'), '007'), typed(col('text'), ' Tea '), typed(col('text'), ' ')]).toEqual([12, '007', 'Tea', null]);
    expect([typed(col('tick'), 'yes'), typed(col('tick'), 'half')]).toEqual(['x', 'half']);
  });
});

describe('sorting and filtering', () => {
  const t = drinks();
  const lines = DRINKS.slice(1);
  const cell = (l: unknown[], i: number) => (l[i] === '' ? null : l[i]) as Raw;
  const list = (view: Partial<View>) => arrange(lines, cell, t.columns, { filters: new Map(), search: '', ...view }).map((l) => `${Number(l[0]) - D} ${show(col('time'), l[1] as number)} ${l[2]}`);
  const only = (name: string, f: Filter) => list({ filters: new Map([[byName(t, name).index, f]]) });

  it('starts with the newest day, and the last drink of it', () => {
    expect(usualSort(t)).toEqual({ index: 0, down: true });
    expect(list({ sort: usualSort(t) })).toEqual(['1 08:00 Juice', '0 12:00 Water', '0 09:30 Water', '0 08:00 Tea']);
    expect(list({ sort: { index: 0, down: false } })).toEqual(['0 08:00 Tea', '0 09:30 Water', '0 12:00 Water', '1 08:00 Juice']);
    expect(usualSort(findTables('List', [['Name', 'Size'], ['A', 2]])[0])).toBeUndefined();
  });

  it('keeps empty cells last, whichever way it goes', () => {
    const order = (down: boolean) => arrange([3, null, 'b', 1, 'a10', 'a9'] as Raw[], (v) => v, [col('text')], { sort: { index: 0, down }, filters: new Map(), search: '' });
    expect(order(false)).toEqual([1, 3, 'a9', 'a10', 'b', null]);
    expect(order(true)).toEqual(['b', 'a10', 'a9', 3, 1, null]);
  });

  it('finds words in any column, or only in one', () => {
    expect(list({ search: 'water app' })).toEqual(['0 12:00 Water', '0 09:30 Water']);
    // The 3 of 3 March, not of 300 ml.
    expect(list({ search: '3 mar' })).toEqual(['1 08:00 Juice']);
    expect(list({ search: '300' })).toHaveLength(2);
    expect(list({ search: 'app', within: [byName(t, 'Drink')] })).toEqual([]);
    expect(only('Source', { has: 'APP' })).toHaveLength(3);
  });

  it('filters by values, from and to, and empty cells', () => {
    expect(only('Drink', { in: ['Tea', 'Juice'] })).toEqual(['0 08:00 Tea', '1 08:00 Juice']);
    expect(only('Volume (ml)', { from: 200, to: 250 })).toEqual(['0 08:00 Tea']);
    expect(only('Date', { from: D + 1 })).toEqual(['1 08:00 Juice']);
    expect([only('Source', { filled: false }), only('Source', { filled: true }).length]).toEqual([['1 08:00 Juice'], 3]);
    // A date with a time counts for its whole day, a percentage as you see it.
    expect([passes(col('datetime'), D + at(23, 59), { to: D }), passes(col('percent'), 0.251, { from: 25, to: 26 })]).toEqual([true, true]);
  });

  it('says what a filter does', () => {
    expect([sayFilter(byName(t, 'Drink'), { in: ['Tea', '', 'Juice', 'Water', 'Milk'] }), sayFilter(byName(t, 'Date'), { from: D, to: D + 1 }), sayFilter(byName(t, 'Volume (ml)'), { from: 200 }), sayFilter(byName(t, 'Source'), { filled: false })]).toEqual([
      'Drink: Tea, empty, Juice or 2 more', 'Date: 2 Mar 2026 to 3 Mar 2026', 'Volume (ml): at least 200', 'Source: empty',
    ]);
  });

  it('counts what is in a column and adds numbers up', () => {
    expect(valuesIn(byName(t, 'Drink'), lines.map((l) => cell(l, 2)))).toEqual([{ text: 'Water', n: 2 }, { text: 'Juice', n: 1 }, { text: 'Tea', n: 1 }]);
    expect(sumUp([200, null, 300, 100])).toEqual({ filled: 3, total: 600, average: 200, low: 100, high: 300 });
    expect(sumUp([null])).toBeUndefined();
  });
});

describe('what to call a row', () => {
  it('is its day, time and name', () => {
    const name = (r: unknown[]) => rowName(drinks().columns, (i) => (r[i] ?? null) as Raw);
    expect([name(DRINKS[1]), name(['', '', 'Tea']), name(['', '', '', 200]), name([])]).toEqual(['Mon 2 Mar 2026 08:00 Tea', 'Tea', '200', 'Empty row']);
    expect(name(['', '', 'A very long name for a drink that nobody would ever type in full'])).toMatch(/^A very long name .{20,40}…$/);
  });
});
