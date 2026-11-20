import type { IsoDate } from './dates';
import { readTable, toDate, toNum, toTime } from './oura';

// Reads the food tabs the FatSecret, food-score and My Water syncs write into
// the sheet. Columns are found by header name. Tab names can be changed from
// the Settings tab (tab.fatsecret_daily, tab.fatsecret_entries, tab.drinks,
// tab.portions, tab.food_feed, tab.plan).

const str = (v: unknown) => String(v ?? '').trim();
const byDate = <T extends { date: IsoDate }>(xs: T[]) => xs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/** One day's FatSecret totals. */
export interface FoodDay {
  date: IsoDate;
  entries: number | null;
  kcal: number | null;
  carbs: number | null;
  fibre: number | null;
  netCarbs: number | null;
  sugar: number | null;
  protein: number | null;
  fat: number | null;
  satFat: number | null;
  sodium: number | null;
  potassium: number | null;
}

export function parseFoodDaily(rows: unknown[][]): FoodDay[] {
  const t = readTable(rows);
  const out: FoodDay[] = [];
  for (const get of t.rows) {
    const date = toDate(get('Date'));
    if (!date) continue;
    const n = (h: string) => toNum(get(h));
    const carbs = n('Carbs (g)');
    const fibre = n('Fibre (g)');
    out.push({
      date,
      entries: n('Entries'),
      kcal: n('kcal'),
      carbs,
      fibre,
      netCarbs: n('Net carbs (g)') ?? (carbs != null ? carbs - (fibre ?? 0) : null),
      sugar: n('Sugar (g)'),
      protein: n('Protein (g)'),
      fat: n('Fat (g)'),
      satFat: n('Sat fat (g)'),
      sodium: n('Sodium (mg)'),
      potassium: n('Potassium (mg)'),
    });
  }
  return byDate(out);
}

/** One FatSecret food entry. */
export interface FoodEntry {
  date: IsoDate;
  /** FatSecret meal: Breakfast, Lunch, Dinner or Snacks/Other ('' on old cached rows). */
  meal: string;
  food: string;
  kcal: number;
  carbs: number;
  fibre: number;
}

export function parseFoodEntries(rows: unknown[][]): FoodEntry[] {
  const t = readTable(rows);
  const out: FoodEntry[] = [];
  for (const get of t.rows) {
    const date = toDate(get('Date'));
    const food = str(get('Food'));
    if (!date || !food) continue;
    out.push({ date, meal: str(get('Meal')), food, kcal: toNum(get('kcal')) ?? 0, carbs: toNum(get('Carbs (g)')) ?? 0, fibre: toNum(get('Fibre (g)')) ?? 0 });
  }
  return out;
}

/** Food points by day and food group (the Dashboard feed tab: a title row, then the header). */
export interface ScoreGroupDay {
  date: IsoDate;
  group: string;
  hist: number;
  fodmap: number;
  entries: number;
}

export function parseScoreFeed(rows: unknown[][]): ScoreGroupDay[] {
  // The header is the first row that has a "Date" cell.
  const start = rows.findIndex((r) => (r ?? []).some((c) => str(c).toLowerCase() === 'date'));
  if (start < 0) return [];
  const t = readTable(rows.slice(start));
  const out: ScoreGroupDay[] = [];
  for (const get of t.rows) {
    const date = toDate(get('Date'));
    const group = str(get('Group'));
    if (!date || !group) continue;
    out.push({ date, group, hist: toNum(get('Hist')) ?? 0, fodmap: toNum(get('FODMAP')) ?? 0, entries: toNum(get('Entries')) ?? 1 });
  }
  return out;
}

/** Container foods by day (Portion feed A:D) and the pattern → group table (G:H). */
export interface PortionDay {
  date: IsoDate;
  food: string;
  entries: number;
  kcal: number;
}

export interface PortionPattern {
  re: RegExp;
  group: string;
}

export function parsePortionFeed(rows: unknown[][]): { days: PortionDay[]; patterns: PortionPattern[] } {
  const t = readTable(rows);
  const days: PortionDay[] = [];
  const patterns: PortionPattern[] = [];
  for (const get of t.rows) {
    const date = toDate(get('Date'));
    const food = str(get('Food')).toLowerCase();
    if (date && food) days.push({ date, food, entries: toNum(get('Entries')) ?? 1, kcal: toNum(get('kcal')) ?? 0 });
    const pattern = str(get('Pattern'));
    const group = str(get('Group'));
    if (pattern && group) {
      try {
        patterns.push({ re: new RegExp(pattern, 'i'), group });
      } catch {
        // A pattern JavaScript can't read is skipped rather than breaking the page.
      }
    }
  }
  return { days: byDate(days), patterns };
}

export const groupOf = (food: string, patterns: PortionPattern[]) => patterns.find((p) => p.re.test(food))?.group ?? 'Other';

/** One drink from the My Water tab. */
export interface Drink {
  date: IsoDate;
  time: string | null;
  kind: 'Water' | 'Coffee' | 'Tea' | 'Other';
  ml: number;
  /** The Drink cell as written ("Decaf coffee", "Wine"…). */
  name: string;
  /** Sheet row (1-based); 0 for a drink still waiting on this device. */
  row: number;
  /** Caffeine (mg) and Alcohol (std drinks) cells; null when empty (filled from Settings when the model is built). */
  caffeine: number | null;
  alcohol: number | null;
  /** "App" for drinks logged in the dashboard, empty for imported rows. */
  source: string;
}

export function parseDrinks(rows: unknown[][]): Drink[] {
  const t = readTable(rows);
  const out: Drink[] = [];
  t.rows.forEach((get, i) => {
    const date = toDate(get('Date'));
    const ml = toNum(get('Volume (ml)'));
    if (!date || ml == null) return;
    const name = str(get('Drink'));
    const kind = name === 'Water' || name === 'Coffee' || name === 'Tea' ? name : 'Other';
    out.push({ date, time: toTime(get('Time')), kind, ml, name, row: i + 2, caffeine: toNum(get('Caffeine (mg)')), alcohol: toNum(get('Alcohol (std drinks)')), source: str(get('Source')) });
  });
  return byDate(out);
}

/** One supplement on the Plan tab. Its header row can sit anywhere near the top. */
export interface PlanItem {
  name: string;
  frequency: 'Daily' | 'Every 3' | 'Monthly' | 'Occasional' | string;
  timing: string;
  dose: string;
  benefit: string;
  /** 'My Dose per Pill', e.g. "1000mg". */
  pill: string;
  /** 'Pulsing/Cycle', e.g. "5 days ON / 2 days OFF". */
  cycle: string;
  trouble: string;
  food: string;
  /** Goal columns ticked with an x (Sexual, Long Life, Stress, Fat Loss / Muscle). */
  goals: string[];
  /** Pairs from the S / C / ! grid: other supplement name -> mark. */
  pairs: Record<string, 'S' | 'C' | '!'>;
}

const GOALS = ['Sexual', 'Long Life', 'Stress', 'Fat Loss / Muscle'];

export function parsePlan(rows: unknown[][]): PlanItem[] {
  const start = rows.findIndex((r) => (r ?? []).some((c) => str(c) === 'Supplement'));
  if (start < 0) return [];
  const head = (rows[start] ?? []).map(str);
  // Short upper-case codes after "Why it works" head the interaction grid; the
  // n-th code is the n-th supplement on the plan (its own cell is blank).
  const why = head.indexOf('Why it works');
  const grid: number[] = [];
  head.forEach((h, i) => { if (i > why && why >= 0 && /^[A-Z0-9]{2,5}$/.test(h)) grid.push(i); });
  const t = readTable(rows.slice(start));
  const items: PlanItem[] = [];
  const marks: Record<string, string>[] = [];
  for (let i = 0; i < t.rows.length; i++) {
    const get = t.rows[i];
    const name = str(get('Supplement'));
    if (!name) {
      if (items.length) break; // the plan table ends at the first blank row
      continue;
    }
    const row = rows[start + 1 + i] ?? [];
    marks.push(Object.fromEntries(grid.map((g, j) => [String(j), str(row[g])])));
    items.push({
      name, frequency: str(get('Frequency')), timing: str(get('Timing')), dose: str(get('Dose (mg)')), benefit: str(get('Main Benefit')),
      pill: str(get('My Dose per Pill')), cycle: str(get('Pulsing/Cycle')), trouble: str(get('Signs of Trouble')), food: str(get('Food Alternative')),
      goals: GOALS.filter((g) => /x/i.test(str(get(g)))), pairs: {},
    });
  }
  items.forEach((it, r) => {
    for (const [j, m] of Object.entries(marks[r] ?? {})) {
      const other = items[Number(j)];
      if (!other || other === it || (m !== 'S' && m !== 'C' && m !== '!')) continue;
      it.pairs[other.name] = m;
      if (!other.pairs[it.name] || m === '!') other.pairs[it.name] = m;
    }
  });
  return items;
}
