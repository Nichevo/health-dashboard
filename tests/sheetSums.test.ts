import { describe, expect, it } from 'vitest';
import { compareSum, sheetSums, type Tabs } from '../src/calc/sheetSums';
import { noteWords } from '../src/calc/foodScores';
import { rounded } from '../src/calc/sum';
import type { Cell, Rows } from '../src/data/database';
import { addDays, isoToSerial } from '../src/data/dates';
import { columnLetter } from '../src/data/headers';
import { parseSettings } from '../src/data/settings';

// What the sheet's formulas work out, worked out by the app. Every number and
// food here is made up.

const START = '2031-03-04';
/** A day as the sheet holds it, counted from the start of the journey. */
const day = (n: number) => isoToSerial(addDays(START, n));
const settings = parseSettings([['journey_start', START]]);

const HEADS = ['Date', 'WeekStartingMon', 'WeekDay', 'Meal', 'Carbs', 'Ketosis Level', 'Chg', 'Weekly KG Loss', 'Lost so far', 'Kg FCST', 'Weight (Kg)', 'Muscle (kg)', 'Bone mass (kg)', 'Fat (kg)', 'Fast start', 'Fast end', 'Fast hours',
  'Histamine', 'Histamine low', 'Histamine high', 'FODMAP', 'FODMAP low', 'FODMAP high', 'Lactose', 'Score source'];
type Typed = Partial<Record<'Meal' | 'Carbs' | 'Ketosis Level' | 'Weight (Kg)' | 'Muscle (kg)' | 'Bone mass (kg)' | 'Fast start' | 'Fast end', Cell>>;

const numbered = (rows: Cell[][]): Rows => new Map(rows.flatMap((r, i) => (r.length ? [[i + 1, r]] : [])));
/** Tracking with only what is typed: a line per day from `first` on, below three heading rows. */
const tracking = (first: number, days: Typed[]): Rows => numbered([['', '', '', '', 'Food'], [], [...HEADS], ...days.map((d, i) => HEADS.map((h): Cell => (h === 'Date' ? day(first + i) : d[h as keyof Typed] ?? '')))]);

/** Works everything out and puts it in, one sum after the other, as it would go without the sheet. */
function fill(tabs: Tabs, words = noteWords('')) {
  for (const s of sheetSums(tabs, settings, words)) {
    for (const n of s.rows) {
      const row = tabs.get(s.tab)!.get(n)!;
      while (row.length <= s.column) row.push('');
      row[s.column] = s.work(n);
    }
  }
  return tabs;
}
const column = (rows: Rows, heading: string, heads = 3) => [...rows].filter(([n]) => n > heads).map(([, r]) => r[rows.get(heads)!.indexOf(heading)]);
const near = (want: Cell[]) => want.map((w) => (typeof w === 'number' ? expect.closeTo(w, 6) : w));

describe('the weight columns', () => {
  const kg = [90, 89.6, 89.9, 89.3, 89.2, 89, 88.8, 88.9, '', 88.5, 88.4, ''];
  const rows = () => tracking(-1, kg.map((w) => ({ 'Weight (Kg)': w })));

  it('follows the changes from the morning your journey began', () => {
    const t = fill(new Map([['Tracking', rows()]])).get('Tracking')!;
    // After the day without a weight there is nothing to hold the next one against.
    expect(column(t, 'Chg')).toEqual(near(['', -0.4, 0.3, -0.6, -0.1, -0.2, -0.2, 0.1, '', '', -0.1, '']));
    expect(column(t, 'Weekly KG Loss')).toEqual(near(['', '', '', '', '', '', '', -1.2, -1.1, '', '', -0.5]));
    expect(column(t, 'Lost so far')).toEqual(near(['', -0.4, -0.1, -0.7, -0.8, -1, -1.2, -1.1, '', -1.5, -1.6, '']));
  });

  it('forecasts from the last weight and the average change so far', () => {
    const t = fill(new Map([['Tracking', rows()]])).get('Tracking')!;
    const week = -1.1 / 7;
    expect(column(t, 'Kg FCST')).toEqual(near([90, 89.6, 89.2, 89.85, 89.3 - 0.7 / 3, 89.2 - 0.2, 89 - 0.2, 88.8 - 0.2, 88.9 + week, 88.9 + 2 * week, 88.5 + week, 88.4 - 1.2 / 8]));
  });

  it('starts on the first weigh-in when there was none the morning before', () => {
    const t = fill(new Map([['Tracking', tracking(-3, [{ 'Weight (Kg)': 95 }, {}, {}, {}, { 'Weight (Kg)': 90 }, { 'Weight (Kg)': 89 }])]])).get('Tracking')!;
    expect(column(t, 'Lost so far')).toEqual(['', '', '', '', '', -1]);
    // What was there before the journey is left alone.
    expect(column(t, 'Kg FCST')).toEqual(['', '', '', '', 90, 89]);
  });

  it('takes muscle and bone off for the kilos of fat, when all three are there', () => {
    const t = fill(new Map([['Tracking', tracking(0, [{ 'Weight (Kg)': 90, 'Muscle (kg)': 60, 'Bone mass (kg)': 3 }, { 'Weight (Kg)': 90, 'Muscle (kg)': 60 }, {}])]])).get('Tracking')!;
    expect(column(t, 'Fat (kg)')).toEqual([27, '', '']);
  });

  it('works nothing out without a start, or without the columns', () => {
    const names = (s = settings, rowsOf = rows()) => sheetSums(new Map([['Tracking', rowsOf]]), s).map((x) => x.name);
    expect(names()).toContain('Kg FCST');
    expect(names(parseSettings([]))).not.toContain('Kg FCST');
    expect(names(settings, numbered([['Date', 'Weight (Kg)'], [day(0), 90]]))).toEqual([]);
    expect(sheetSums(new Map(), settings)).toEqual([]);
  });

  it('finds a column that has another name by what Settings says', () => {
    const t = rows();
    t.get(3)![HEADS.indexOf('Chg')] = 'Difference';
    const s = parseSettings([['journey_start', START], ['column.change', 'Difference']]);
    expect(sheetSums(new Map([['Tracking', t]]), s).map((x) => x.name)).toContain('Difference');
  });
});

describe('dates and fast hours', () => {
  it('gives the Monday of each week', () => {
    // 4 March 2031 is a Tuesday.
    const t = fill(new Map([['Tracking', tracking(-2, [{}, {}, {}, {}, {}, {}, {}, {}])]])).get('Tracking')!;
    expect(column(t, 'WeekStartingMon')).toEqual([-8, -1, -1, -1, -1, -1, -1, -1].map(day));
    expect(column(t, 'WeekDay')).toEqual(column(t, 'Date'));
  });

  it('counts the hours of a fast past midnight, and over several days', () => {
    const t = fill(new Map([['Tracking', tracking(0, [
      { 'Fast start': 20.5 / 24, 'Fast end': 12 / 24 },
      { 'Fast start': day(-1) + 18 / 24, 'Fast end': 12 / 24 },
      { 'Fast start': 8 / 24, 'Fast end': 10.25 / 24 },
      { 'Fast start': 20 / 24 },
      { 'Fast end': 12 / 24 },
      {},
    ])]])).get('Tracking')!;
    expect(column(t, 'Fast hours')).toEqual([15.5, 42, 2.25, '', '', '']);
  });

  it('rounds as the sheet does', () => {
    expect([rounded(1.005, 2), rounded(-1.005, 2), rounded(2.675, 2), rounded(0.25, 1), rounded(1.0049, 2), rounded(0, 1)]).toEqual([1.01, -1.01, 2.68, 0.3, 1, 0]);
  });
});

const FORMULA = '=ARRAYFORMULA(LET(n,Tracking!D4:D&"",t,REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(LOWER(n),"flat ?bread","wrap"),"rye(d|s)?","bread"),"say ""ah""","ah"),IF(n="","",t)))';

/** The Food scores tab: only what is typed in it. Three days are in FatSecret, the notes go on for longer. */
const scores = (notes = 6): Rows => numbered([
  ['Made-up scores'], ['How it works'], [],
  ['Setting', 'Histamine', 'FODMAP', 'Lactose', "How it's set", '', '', 'Date', 'Histamine', 'Hist low', 'Hist high', 'FODMAP', 'FODMAP low', 'FODMAP high', 'Lactose', 'Food entries', 'Notes raw hist', 'Notes raw FODMAP', 'Notes raw lactose', '', 'Date (Tracking)', 'Meal note, tidied for matching', 'Notes raw hist', 'Notes raw FODMAP', 'Notes raw lactose'],
  ...([
    ['Coffee per day, to 5 March 2031', 1, 0, 2],
    ['Coffee per day, from 6 Mar 2031', 0.5, 0, 3],
    ['Meal-notes scale'], ['Meal-notes error band (made up)'], ['Food-rating range: low as share of score'], ['Food-rating range: high as share of score'], ['Days with both FatSecret and a meal note'], ['Meal notes vs FatSecret, correlation r'],
    [],
    ['Keyword (regex on the Meal note)', 'Example', 'Histamine pts', 'FODMAP pts', 'Lactose pts'],
    ['toast|bread', 'Toast', 1, 2, 0], ['wrap', 'Wrap', 0.5, 1, 0], ['\\bbrie', 'Brie', 4, 0, 0.25], ['[', 'No good as a pattern', 9, 9, 9],
  ] as Cell[][]).map((left, i) => {
    const log: Cell[] = [[day(0), 12, 6, 18, 4, 2, 8, 1], [day(1), 3, 1.5, 6, 6, 3, 9, 2], [day(3), 5, 2.5, 6, 2, 1, 3, 9]][i] ?? [];
    return [...left, ...Array<Cell>(7 - left.length).fill(''), ...log, ...Array<Cell>(13 - log.length).fill(''), ...(i < notes ? [day(i)] : [])];
  }),
]);
const NOTES = ['Toast and Brie', 'Flat bread', '', 'Bread, RYES', 'Flatbread with brie', 'Brie'];

describe('food scores', () => {
  const tabs = () => fill(new Map([['Tracking', tracking(0, NOTES.map((n) => ({ Meal: n })))], ['Food scores', scores()]]), noteWords(FORMULA));
  const cells = (rows: Rows, c: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => rows.get(from + i)?.[[...c].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1] ?? '');

  it("reads the words to tidy from the sheet's own formula", () => {
    expect(noteWords(FORMULA).map(([find, put]) => [find.source, put])).toEqual([['flat ?bread', 'wrap'], ['rye(d|s)?', 'bread'], ['say "ah"', 'ah']]);
    expect(noteWords('=A1')).toEqual([]);
  });

  it('gives each note its points, with coffee of that time', () => {
    const food = tabs().get('Food scores')!;
    expect(cells(food, 'V', 5, 10)).toEqual(['toast and brie', 'wrap', '', 'bread, bread', 'wrap with brie', 'brie']);
    expect(cells(food, 'W', 5, 10)).toEqual([1 + 4 + 1, 0.5 + 1, '', 1 + 0.5, 0.5 + 4 + 0.5, 4 + 0.5]);
    expect(cells(food, 'X', 5, 10)).toEqual([2, 1, '', 2, 1, 0]);
    expect(cells(food, 'Y', 5, 10)).toEqual([2.25, 2, '', 3, 3.25, 3.25]);
    // The same next to FatSecret's days.
    expect(cells(food, 'Q', 5, 8)).toEqual([6, 1.5, 1.5, '']);
  });

  it('holds the notes against FatSecret on the days that have both', () => {
    const food = tabs().get('Food scores')!;
    const [a, b] = [[12, 3, 5], [6, 1.5, 1.5]];
    const scale = 20 / 9;
    const off = a.map((x, i) => x - scale * b[i]);
    const mean = (off[0] + off[1] + off[2]) / 3;
    expect(food.get(7)![1]).toBeCloseTo(scale, 9);
    expect(food.get(8)![1]).toBeCloseTo(1.28 * Math.sqrt(off.reduce((n, x) => n + (x - mean) ** 2, 0) / 2), 9);
    expect(food.get(9)!.slice(1, 4)).toEqual([expect.closeTo(10 / 20, 9), expect.closeTo(6 / 12, 9), '']);
    expect(food.get(10)!.slice(1, 4)).toEqual([expect.closeTo(30 / 20, 9), expect.closeTo(20 / 12, 9), '']);
    expect(food.get(11)![1]).toBe(3);
    // Differences from the averages, 20/3 and 3: the correlation is their products over the root of their squares.
    const x = a.map((v) => v - 20 / 3);
    const y = b.map((v) => v - 3);
    const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    expect(food.get(12)![1]).toBeCloseTo(dot(x, y) / Math.sqrt(dot(x, x) * dot(y, y)), 9);
  });

  it("uses FatSecret's scores for a day, or else the note's with a wide range", () => {
    const all = tabs();
    const t = all.get('Tracking')!;
    const [scale, band, low, high] = [7, 8, 9, 10].map((n) => all.get('Food scores')!.get(n)![1] as number);
    expect(column(t, 'Score source')).toEqual(['FatSecret', 'FatSecret', '', 'FatSecret', 'Meal notes', 'Meal notes']);
    expect(column(t, 'Histamine').slice(0, 4)).toEqual([12, 3, '', 5]);
    expect(column(t, 'FODMAP high').slice(0, 4)).toEqual([8, 9, '', 3]);
    const v = 5 * scale;
    expect(column(t, 'Histamine')[4]).toBe(Number(v.toFixed(1)));
    expect(column(t, 'Histamine low')[4]).toBeCloseTo(Math.round(10 * (v - Math.sqrt((v * (1 - low)) ** 2 + band ** 2))) / 10, 9);
    expect(column(t, 'Histamine high')[4]).toBeCloseTo(Math.round(10 * (v + Math.sqrt((v * (high - 1)) ** 2 + band ** 2))) / 10, 9);
    // Never below nothing.
    expect(column(t, 'FODMAP low')[5]).toBe(0);
  });

  it('does without the tab, or with one that is laid out differently', () => {
    const names = (food?: Rows) => sheetSums(new Map([['Tracking', tracking(0, [{ Meal: 'Toast' }])], ...(food ? [['Food scores', food] as const] : [])]), settings).map((s) => s.name);
    expect(names(scores())).toContain('Histamine');
    expect(names()).not.toContain('Histamine');
    expect(names(numbered([['Setting', 'Histamine'], ['Keyword']]))).not.toContain('Histamine');
  });
});

describe('the glucose days and the plan', () => {
  it('adds what goes with each glucose day, and a line per sensor', () => {
    const glucose = numbered([
      ['Date', 'Sensor', 'Sensor day', 'Day type', 'Average (mmol/L)', 'Highest (mmol/L)', 'Lowest (mmol/L)', 'Carbs', 'Ketosis Level', 'Fast hours', 'Weight (Kg)', '', 'Sensor', 'Serial number', 'Full days', 'Full-day average (mmol/L)', 'Highest on a full day', 'Lowest on a full day', 'Carbs on full days (g, average)', 'Ketosis Level on full days (average)'],
      [day(0), 'A', '', 'Warm-up', 7, 9, 5, '', '', '', '', '', 'A', 'made-up-1'],
      [day(1), 'A', '', 'Full', 6, 8, 4, '', '', '', '', '', 'B', 'made-up-2'],
      [day(2), 'A', '', 'Full', 5, 10, 4.5],
      [day(9), 'B', '', 'Partial', 5, 7, 4],
    ]);
    const days: Typed[] = [{ Carbs: 100, 'Weight (Kg)': 90 }, { Carbs: 50, 'Ketosis Level': 3 }, { Carbs: 70 }];
    const t = fill(new Map([['Tracking', tracking(0, days)], ['Ottai Glucose', glucose]])).get('Ottai Glucose')!;
    expect(column(t, 'Sensor day', 1)).toEqual([1, 2, 3, 1]);
    expect(column(t, 'Carbs', 1)).toEqual([100, 50, 70, '']);
    expect(t.get(2)!.slice(8, 11)).toEqual(['', '', 90]);
    expect(t.get(2)!.slice(14)).toEqual([2, 5.5, 10, 4, 60, 3]);
    expect(t.get(3)!.slice(14)).toEqual([0, '', '', '', '', '']);
  });

  it("puts a supplement's days and time together", () => {
    const plan = numbered([['Plan'], ['Frequency', 'Supplement', 'Frequency and Timing', 'Timing'], ['Daily', 'Made-up A', '', 'AM'], ['Weekly', 'Made-up B', '', ''], [], ['Notes', '', '', 'x']]);
    fill(new Map([['Tracking', tracking(0, [{}])], ['Plan', plan]]));
    expect([plan.get(3)![2], plan.get(4)![2], plan.get(6)![2]]).toEqual(['Daily_AM', 'Weekly_', '']);
  });
});

describe('holding them against the sheet', () => {
  const tabs = () => fill(new Map([['Tracking', tracking(-1, [90, 89, 88, '', 87, 86].map((w) => ({ 'Weight (Kg)': w })))]]));
  const other = (t: Tabs) => sheetSums(t, settings).flatMap((s) => compareSum(t, s));
  const at = (heading: string) => HEADS.indexOf(heading);

  it('finds nothing when all is the same, but for the last digits', () => {
    const t = tabs();
    (t.get('Tracking')!.get(6)![at('Kg FCST')] as number) += 1e-9;
    expect(other(t)).toEqual([]);
  });

  it('starts each answer from what the sheet has, so one changed cell is one difference', () => {
    const t = tabs();
    const row = t.get('Tracking')!.get(7)!; // the day without a weight, so the next forecast builds on this one
    row[at('Kg FCST')] = 85;
    t.get('Tracking')!.get(8)![at('Kg FCST')] = 84;
    expect(other(t)).toEqual([{ tab: 'Tracking', name: 'Kg FCST', column: at('Kg FCST'), row: 7, cell: `${columnLetter(at('Kg FCST'))}7`, day: '2031-03-06', sheet: 85, app: expect.closeTo(87, 6) }]);
  });

  it("doesn't mind what the sheet's formula says where that makes no sense", () => {
    const t = fill(new Map([['Tracking', tracking(0, [90, 89, '', 87].map((w) => ({ 'Weight (Kg)': w })))]]));
    const [blank, after] = [6, 7].map((n) => t.get('Tracking')!.get(n)!);
    // After the day without one, the whole weight counts as gained; and all of it is fat when nothing else is known.
    after[at('Chg')] = 87;
    after[at('Fat (kg)')] = 87;
    blank[at('Fat (kg)')] = 0;
    expect(other(t)).toEqual([]);
    after[at('Chg')] = -2; // held against the last weight before it, by hand
    expect(other(t).map((o) => [o.name, o.sheet, o.app])).toEqual([['Chg', -2, '']]);
  });
});
