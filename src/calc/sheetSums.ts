import type { Cell, Rows } from '../data/database';
import { isoToSerial, serialToIso, type IsoDate } from '../data/dates';
import { TRACKING_FIELDS } from '../data/fields';
import { buildHeaderMap, columnLetter, findColumn, parseColumnRef, type ColumnRef } from '../data/headers';
import type { Settings } from '../data/settings';
import { TRACKING_TAB } from '../data/tracking';
import { readFoodScores, type FoodScores, type NoteWords } from './foodScores';
import { mean } from './stats';
import { dayIn, known, number, rounded, same, text, total, type Sum } from './sum';

// What your sheet works out by itself, worked out by the app: how your weight
// changes and where it's heading, fast hours, food scores and what stands next
// to the glucose days. The sheet's formulas stop when the sheet does, so the app
// has to give the same answers first (data/sumsCheck.ts compares them daily).
// Columns are found by their headings, as everywhere.
//
// Left out: the exercise targets, which the app sets itself, the running
// columns, which aren't used, and Kg Target, a plan that is only copied down.
// Those keep what they have.

/** Goes up when a rule below gives other answers, so that an app that hasn't been updated leaves those alone (data/ownSums.ts). */
export const SUMS_VERSION = 1;

/** The rows of some tabs, by tab name. */
export type Tabs = Map<string, Rows>;
type SumSettings = Pick<Settings, 'columns' | 'journeyStart' | 'tabs'>;

// ---------- Tracking ----------

/** Where each column is looked for. `column.<key>` in Settings goes before these. */
const REFS: Record<string, ColumnRef> = {
  ...Object.fromEntries(TRACKING_FIELDS.map((f) => [f.key, f.ref])),
  weekStart: { header: 'WeekStartingMon' },
  weekDay: { header: 'WeekDay' },
  change: { header: 'Chg' },
  weekChange: { header: 'Weekly KG Loss' },
  lost: { header: 'Lost so far' },
  forecast: { header: 'Kg FCST' },
  fatKg: { header: 'Fat (kg)' },
  muscle: { header: 'Muscle (kg)' },
  bone: { header: 'Bone mass (kg)' },
};

/** Tracking by day instead of by row. */
interface Days {
  /** Row numbers that hold a day, oldest first. */
  rows: number[];
  dayOf: (row: number) => number;
  /** A cell by its column's key and the day. Blank when either isn't there. */
  at: (key: string, day: number) => Cell;
  /** The same by the heading itself: the first column that has it. */
  under: (heading: string, day: number) => Cell;
  sum: (key: string, rows: number[], work: (day: number) => Cell, literal?: (day: number) => Cell) => Sum[];
}

function byDay(tracking: Rows, settings: SumSettings): Days {
  const map = buildHeaderMap(Array.from({ length: 5 }, (_, i) => tracking.get(i + 1) ?? []));
  const columns = new Map(Object.entries(REFS).map(([key, ref]) => [key, findColumn(map, settings.columns[key] ? parseColumnRef(settings.columns[key]) : ref).column]));
  const days = new Map<number, number>();
  const rowOn = new Map<number, number>();
  for (const [n, row] of tracking) {
    const day = n > map.headerRowCount ? dayIn(row[0]) : null;
    if (day == null) continue;
    days.set(n, day);
    if (!rowOn.has(day)) rowOn.set(day, n);
  }
  const dayOf = (row: number) => days.get(row)!;
  const cell = (day: number, column: number | undefined): Cell => (column == null ? '' : tracking.get(rowOn.get(day) ?? 0)?.[column] ?? '');
  return {
    rows: [...days.keys()].sort((a, b) => dayOf(a) - dayOf(b)),
    dayOf,
    at: (key, day) => cell(day, columns.get(key)?.index),
    under: (heading, day) => cell(day, map.columns.find((c) => same(c.name, heading))?.index),
    sum: (key, rows, work, literal) => {
      const c = columns.get(key);
      return c ? [{ tab: TRACKING_TAB, name: c.name, column: c.index, rows, work: (n) => work(dayOf(n)), literal: literal && ((n) => literal(dayOf(n))), dayOf }] : [];
    },
  };
}

const calendarSums = (d: Days): Sum[] => [
  // Day 2 in the sheet, 1 January 1900, was a Monday.
  ...d.sum('weekStart', d.rows, (day) => day - ((day - 2) % 7)),
  ...d.sum('weekDay', d.rows, (day) => day),
];

/** The weight columns, from the weigh-in your journey began with. Older rows keep what they have. */
function weightSums(d: Days, journeyStart: IsoDate | undefined): Sum[] {
  if (!journeyStart) return [];
  const first = isoToSerial(journeyStart);
  const kg = (day: number) => number(d.at('weight', day));
  // The morning before counts as the start when you weighed in then.
  const start = kg(first - 1) != null ? first - 1 : d.rows.map(d.dayOf).find((day) => day >= first && kg(day) != null);
  if (start == null) return [];
  const change = (day: number) => number(d.at('change', day));

  // The average change from the start up to a day, added to as it goes: rows come in order.
  let upTo = start;
  let sum = 0;
  let n = 0;
  const average = (day: number) => {
    if (day < upTo) [upTo, sum, n] = [start, 0, 0];
    while (upTo < day) {
      const c = change(++upTo);
      if (c != null) { sum += c; n++; }
    }
    return n ? sum / n : 0;
  };

  const rows = d.rows.filter((r) => d.dayOf(r) >= start);
  const parts = (day: number) => [kg(day), number(d.at('muscle', day)), number(d.at('bone', day))];
  // The sheet counts a blank as 0.
  const less = ([all, ...others]: (number | null)[]) => (all ?? 0) - total(known(others));
  return [
    // The first weigh-in after a break has nothing to be held against: the sheet would count all of it as gained.
    ...d.sum('change', rows, (day) => (kg(day) == null || kg(day - 1) == null ? '' : kg(day)! - kg(day - 1)!), (day) => kg(day) ?? ''),
    ...d.sum('weekChange', rows, (day) => (day < start + 7 || change(day - 1) == null ? '' : total(known([7, 6, 5, 4, 3, 2, 1].map((back) => change(day - back)))))),
    ...d.sum('lost', rows, (day) => (day === start || kg(day) == null ? '' : kg(day)! - kg(start)!)),
    ...d.sum('forecast', rows, (day) => {
      if (day === start) return kg(start)!;
      const last = kg(day - 1) ?? number(d.at('forecast', day - 1));
      // On the second day there is only that day's own change to go by.
      return last == null ? '' : last + average(Math.max(day - 1, start + 1));
    }),
    ...d.sum('fatKg', rows, (day) => (parts(day).includes(null) ? '' : less(parts(day))), (day) => less(parts(day))),
  ];
}

/** Hours from the last meal to the first. The start is a time of day, or a day and a time when the fast began earlier. */
const fastSums = (d: Days): Sum[] => d.sum('fastHours', d.rows, (day) => {
  const from = number(d.at('fastStart', day));
  const to = number(d.at('fastEnd', day));
  if (from == null || to == null) return '';
  return rounded((from >= 1 ? day + to - from : (((to - from) % 1) + 1) % 1) * 24, 2);
});

function scoreSums(d: Days, food: FoodScores): Sum[] {
  const score = (key: string, kind: number, end?: 'low' | 'high') => d.sum(key, d.rows, (day) => food.score(day, kind, end));
  return [
    ...score('histamine', 0), ...score('histLow', 0, 'low'), ...score('histHigh', 0, 'high'),
    ...score('fodmap', 1), ...score('fodmapLow', 1, 'low'), ...score('fodmapHigh', 1, 'high'),
    ...score('lactose', 2),
    ...d.sum('scoreSource', d.rows, food.source),
  ];
}

// ---------- the other tabs ----------

/** The glucose days: which day of its sensor each one is, what Tracking has for it, and a line per sensor. */
function glucoseSums(tab: string, rows: Rows, d: Days): Sum[] {
  const heads = rows.get(1) ?? [];
  const col = (heading: string, from = 0) => heads.findIndex((h, i) => i >= from && same(h, heading));
  const at = (n: number, column: number): Cell => (column < 0 ? '' : rows.get(n)?.[column] ?? '');
  const [date, sensor, kind] = ['Date', 'Sensor', 'Day type'].map((h) => col(h));
  if (date < 0 || sensor < 0) return [];
  const below = [...rows.keys()].filter((n) => n > 1).sort((a, b) => a - b);
  const dayOf = (n: number) => dayIn(at(n, date));
  const days = below.filter((n) => dayOf(n) != null);
  const of = (which: string) => days.filter((n) => text(at(n, sensor)) === which);
  const sum = (heading: string, from: number, list: number[], work: (n: number) => Cell, about?: Sum['dayOf']): Sum[] => {
    const column = col(heading, from);
    return column < 0 ? [] : [{ tab, name: text(heads[column]), column, rows: list, work, dayOf: about }];
  };
  // The sensors have a list of their own, further to the right.
  const list = col('Sensor', sensor + 1);
  const sensors = list < 0 ? [] : below.filter((n) => text(at(n, list)));
  const perSensor = (heading: string, column: string, work: (numbers: number[]) => Cell) =>
    sum(heading, list + 1, sensors, (n) => work(known(of(text(at(n, list))).filter((r) => same(at(r, kind), 'Full')).map((r) => number(at(r, col(column)))))));
  const average = (xs: number[]) => mean(xs) ?? '';
  return [
    ...sum('Sensor day', 0, days, (n) => dayOf(n)! - Math.min(...of(text(at(n, sensor))).map((r) => dayOf(r)!)) + 1, dayOf),
    ...['Carbs', 'Ketosis Level', 'Fast hours', 'Weight (Kg)'].flatMap((h) => sum(h, 0, days, (n) => d.under(h, dayOf(n)!), dayOf)),
    ...perSensor('Full days', 'Average (mmol/L)', (xs) => xs.length),
    ...perSensor('Full-day average (mmol/L)', 'Average (mmol/L)', average),
    ...perSensor('Highest on a full day', 'Highest (mmol/L)', (xs) => (xs.length ? Math.max(...xs) : '')),
    ...perSensor('Lowest on a full day', 'Lowest (mmol/L)', (xs) => (xs.length ? Math.min(...xs) : '')),
    ...perSensor('Carbs on full days (g, average)', 'Carbs', average),
    ...perSensor('Ketosis Level on full days (average)', 'Ketosis Level', average),
  ];
}

/** The supplement plan's tag, such as "Daily_AM". */
function planSums(tab: string, rows: Rows): Sum[] {
  const top = [...rows].find(([, r]) => r.some((c) => same(c, 'Supplement')))?.[0];
  if (top == null) return [];
  const heads = rows.get(top)!;
  const [name, often, when, tag] = ['Supplement', 'Frequency', 'Timing', 'Frequency and Timing'].map((h) => heads.findIndex((c) => same(c, h)));
  if (often < 0 || when < 0 || tag < 0) return [];
  // The plan ends at the first row without a supplement.
  const list: number[] = [];
  for (let n = top + 1; text(rows.get(n)?.[name]); n++) list.push(n);
  return [{ tab, name: text(heads[tag]), column: tag, rows: list, work: (n) => `${rows.get(n)![often] ?? ''}_${rows.get(n)![when] ?? ''}` }];
}

// ---------- all of them ----------

/** The tabs these sums are in. */
export const sumTabs = (names: Settings['tabs']) => [TRACKING_TAB, names.foodScores, names.glucose, names.plan];

/**
 * Everything the sheet works out that the app can too, each after the ones it
 * depends on. Tabs and columns that aren't there are left out. `words` come from
 * the sheet's own formula (see noteWords).
 */
export function sheetSums(tabs: Tabs, settings: SumSettings, words?: NoteWords): Sum[] {
  const tracking = tabs.get(TRACKING_TAB);
  if (!tracking?.size) return [];
  const { foodScores, glucose, plan } = settings.tabs;
  const d = byDay(tracking, settings);
  const food = readFoodScores(foodScores, tabs.get(foodScores) ?? new Map(), d.rows.map(d.dayOf));
  return [
    ...calendarSums(d),
    ...weightSums(d, settings.journeyStart),
    ...fastSums(d),
    ...(food ? [...food.sums((day) => d.at('mealNote', day), words), ...scoreSums(d, food)] : []),
    ...glucoseSums(glucose, tabs.get(glucose) ?? new Map(), d),
    ...planSums(plan, tabs.get(plan) ?? new Map()),
  ];
}

/** A cell where the app gets something else than the sheet has. */
export interface OtherAnswer { tab: string; name: string; column: number; row: number; cell: string; day: IsoDate | null; sheet: Cell; app: Cell }

/** The same, but for what a computer loses in the last digits. */
export const agree = (a: Cell, b: Cell) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)));

/** Holds one sum's answers against the sheet's. Each starts from what the sheet has, so a cell changed by hand doesn't upset the ones after it. */
export function compareSum(tabs: Tabs, s: Sum): OtherAnswer[] {
  const rows = tabs.get(s.tab)!;
  return s.rows.flatMap((row): OtherAnswer[] => {
    const sheet = rows.get(row)?.[s.column] ?? '';
    const app = s.work(row);
    if (agree(sheet, app) || (s.literal && agree(sheet, s.literal(row)))) return [];
    const day = s.dayOf?.(row);
    return [{ tab: s.tab, name: s.name, column: s.column, row, cell: `${columnLetter(s.column)}${row}`, day: day == null ? null : serialToIso(day), sheet, app }];
  });
}
