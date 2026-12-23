import { describe, expect, it } from 'vitest';
import type { Raw } from '../src/data/dailyNumbers';
import { isoToSerial } from '../src/data/dates';
import { hasMonthFirst, matchDates, matchHeadings, readRows, rowPerDay, rowsToAdd, startsWithHeadings, whenIn, type Goal } from '../src/data/incoming';
import { parseText, pastedDate } from '../src/data/pasted';
import { findTables, read, type TableColumn } from '../src/data/tables';

// Made-up rows only. Rows from another app on their way into a table.

const TODAY = '2026-03-20';
const D = isoToSerial('2026-03-02');
const at = (h: number, m = 0) => (h * 3600 + m * 60) / 86400;
const [drinks] = findTables('Drinks', [['Date', 'Time', 'Drink', 'Volume (ml)', 'Source'], [D, at(8), 'Tea', 200, 'App'], [D, at(12), 'Water', 300, 'App']]);
const goal = (c: TableColumn, ...names: string[]): Goal => ({ c, names: [c.label, ...names] });
const goals = drinks.columns.map((c) => goal(c));
const names = (list: (Goal | undefined)[]) => list.map((g) => g?.c.label ?? null);
/** Columns of Tracking, some with the same name in two bands. */
const col = (label: string, group = '', kind: TableColumn['kind'] = 'number'): Goal => goal({ index: 0, letter: `${group}${label}`, name: label, label, group, kind, places: 0, empty: false }, ...(group ? [`${group} ${label}`] : []));

describe('which column goes where', () => {
  it('goes by the name, with or without its unit', () => {
    expect(names(matchHeadings(['volume', 'DRINK', 'Date', 'Rating'], goals))).toEqual(['Volume (ml)', 'Drink', 'Date', null]);
    expect(names(matchHeadings(['Volume (oz)', 'Drink name'], goals))).toEqual(['Volume (ml)', 'Drink']);
  });

  it('takes the band most of the others went to when a name is there twice', () => {
    const list = [col('Protein', 'Food'), col('Weight (Kg)', 'Measures'), col('Water', 'Measures'), col('Protein', 'Measures')];
    const to = matchHeadings(['Weight', 'Water', 'Protein'], list);
    expect(to.map((g) => g?.c.letter)).toEqual(['MeasuresWeight (Kg)', 'MeasuresWater', 'MeasuresProtein']);
    // Nothing to go by, so that one is left to you.
    expect(names(matchHeadings(['Protein'], list))).toEqual([null]);
    expect(matchHeadings(['Food protein'], list)[0]?.c.letter).toBe('FoodProtein');
  });

  it('leaves it open when two headings are as much like one column', () => {
    expect(names(matchHeadings(['Drink one', 'Drink two'], goals))).toEqual([null, null]);
  });

  it('does what you chose for a heading before, also leaving it out', () => {
    const id = (g: Goal) => g.c.label;
    expect(names(matchHeadings(['Amount', 'Drink', 'Date'], goals, { amount: 'Volume (ml)', drink: '' }, id))).toEqual(['Volume (ml)', null, 'Date']);
    // A column that's gone since is looked for by name again.
    expect(names(matchHeadings(['Drink'], goals, { drink: 'Beverage' }, id))).toEqual(['Drink']);
  });

  it('finds the date and the time by what is in there', () => {
    const lines = [['a', '03/14/2026', '8:15 pm'], ['b', '03/15/2026', '7:00 am'], ['c', '', '']];
    expect(names(matchDates([undefined, undefined, undefined], lines, goals, TODAY))).toEqual([null, 'Date', 'Time']);
    expect(names(matchDates([undefined, undefined, undefined], lines, goals, TODAY, (j) => j === 1))).toEqual([null, null, 'Time']);
    // A day with its time in one column goes to the date.
    expect(names(matchDates([undefined], [['2026-03-14 20:15']], goals, TODAY))).toEqual(['Date']);
  });

  it('tells headings from a first row like the others', () => {
    expect(startsWithHeadings([['Drink', 'Volume'], ['Tea', '200']], goals, TODAY)).toBe(true);
    expect(startsWithHeadings([['Beverage', 'Amount'], ['Tea', '200']], goals, TODAY)).toBe(true);
    expect(startsWithHeadings([['Tea', '200'], ['Water', '300']], goals, TODAY)).toBe(false);
    expect(startsWithHeadings([['Tea', 'cold'], ['Water', 'warm']], goals, TODAY)).toBe(false);
  });
});

describe('days and times from another app', () => {
  it('are read however they are written', () => {
    expect(['2026-03-02T07:30:12', '2/3/2026 7:30 am', 'Mar 2, 2026 7:30', '2 March 2026', '07:30', '7:30 p.m.'].map((t) => whenIn(t, TODAY))).toEqual([
      { day: '2026-03-02', time: '07:30:12' }, { day: '2026-03-02', time: '7:30am' }, { day: '2026-03-02', time: '7:30' }, { day: '2026-03-02' }, { time: '07:30' }, { time: '7:30pm' },
    ]);
    expect(['80.2', 'Tea', '', '25:00', '2026-02-31'].map((t) => whenIn(t, TODAY))).toEqual([null, null, null, null, null]);
  });

  it('with a time zone say what the clock said here', () => {
    const d = new Date('2026-03-02T07:30:00Z');
    const two = (n: number) => String(n).padStart(2, '0');
    const here = { day: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
    expect([whenIn('2026-03-02T07:30:00Z', TODAY), whenIn('2026-03-02 09:30:00 +0200', TODAY), whenIn('2026-03-02T07:30:00.000+00:00', TODAY)]).toEqual([here, here, here]);
  });

  it('have the month first when one of them can only be read that way', () => {
    expect(hasMonthFirst(['03/02/2026', '03/14/2026', ''], TODAY)).toBe(true);
    expect(hasMonthFirst(['03/02/2026', '04/02/2026'], TODAY)).toBe(false);
    expect(hasMonthFirst(['03/14/2026', '14/03/2026'], TODAY)).toBe(false);
    expect([pastedDate('03/02/2026', TODAY, true), pastedDate('03/02/2026', TODAY), pastedDate('Mar 2, 2026', TODAY)]).toEqual(['2026-03-02', '2026-02-03', '2026-03-02']);
  });
});

/** Reads a small file for the Drinks table. */
const rowsOf = (text: string) => {
  const [heads, ...lines] = parseText(text);
  return readRows(lines, matchHeadings(heads, goals), (c, t) => read(c, t, TODAY), TODAY, 2);
};
const cells = (r: { cells: Map<number, Raw> }) => drinks.columns.map((c) => r.cells.get(c.index) ?? null);

describe('reading the rows', () => {
  it('reads each cell for its column, and says which ones it could not', () => {
    const { rows, bad } = rowsOf('Date,Time,Drink,Volume\n03/14/2026,8:15 pm,Tea,"1,250"\n03/02/2026,-,Water,lots\n,,,');
    expect(rows.map(cells)).toEqual([[D + 12, at(20, 15), 'Tea', 1250, null], [D, null, 'Water', null, null], [null, null, null, null, null]]);
    expect(bad.map((x) => [x.line, x.c.label, x.text])).toEqual([[3, 'Volume (ml)', 'lots']]);
  });

  it('keeps the time beside a date for a table that only has the date', () => {
    const { rows } = rowsOf('Date,Drink\n2026-03-02 07:30,Tea');
    expect([cells(rows[0]), rows[0].time]).toEqual([[D, null, 'Tea', null, null], '07:30']);
  });
});

describe('which rows go in', () => {
  const have: Raw[][] = [[D, at(8), 'Tea', 200, 'App'], [D, at(12), 'Water', 300, 'App']];
  const add = (text: string) => rowsToAdd(rowsOf(text).rows, drinks.columns, (i) => have.map((r) => r[i]), TODAY);

  it('leaves out those that are there already and those without a date, the oldest first', () => {
    const got = add('Date,Time,Drink,Volume\n2026-03-04,08:00,Tea,200\n2026-03-03,09:00,Juice,150\n2026-03-03,07:00,Water,300\n2026-03-02,08:00,Tea,200\n,,Total,850');
    expect(got.rows.map((r) => [r.line, ...cells(r).slice(0, 3)])).toEqual([[4, D + 1, at(7), 'Water'], [3, D + 1, at(9), 'Juice'], [2, D + 2, at(8), 'Tea']]);
    expect([got.twins, got.dateless.map((r) => r.line)]).toEqual([1, [6]]);
  });

  it('only looks at the columns the file has, and puts a second one just like it in', () => {
    const got = add('Date,Drink\n2026-03-02,Tea\n2026-03-02,Tea\n2026-03-02,Water');
    expect([got.rows.map((r) => r.line), got.twins]).toEqual([[3], 2]);
  });

  it('has one row per day for Tracking: the earliest weigh-in', () => {
    const { rows } = rowsOf('Date,Volume\n2026-03-02 19:00,300\n2026-03-02 07:00,200\n2026-03-03,250\n,900');
    const got = rowPerDay(rows, drinks.columns[0]);
    expect([[...got.days].map(([d, r]) => [d - D, r.line]), got.twice]).toEqual([[[0, 3], [1, 4]], 1]);
  });
});
