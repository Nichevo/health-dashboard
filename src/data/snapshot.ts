import { APP_TAB } from './appTab';
import { columnNumber } from './headers';
import { FINDINGS_TAB } from './findings';
import { SETTINGS_TAB, parseSettings, type Settings } from './settings';
import { TESTS_TAB } from './tests';
import { TRACKING_TAB } from './tracking';
import { tab } from '../google/sheets';

// What the app keeps of your sheet on this device: which tabs, which part of
// each, and where their rows go. data/store.ts reads it from the sheet and
// data/ownRead.ts from your own database; the rest of the app can't tell which.

/** Where it's kept on this device (IndexedDB). */
export const SNAPSHOT_KEY = 'hd.snapshot';

export interface Snapshot {
  loadedAt: number;
  header: unknown[][];
  tracking: unknown[][];
  trackingFirstRow: number;
  settingsRows: unknown[][];
  testsRows: unknown[][];
  /** Oura sync tabs and the optional History tab; empty when the tab is missing. */
  ouraDailyRows?: unknown[][];
  ouraWorkoutRows?: unknown[][];
  historyRows?: unknown[][];
  /** The optional Roadmap tab: what's planned. */
  roadmapRows?: unknown[][];
  /** Food tabs (Phase 3); empty when the tab is missing. FatSecret Entries is loaded separately. */
  foodDailyRows?: unknown[][];
  foodFeedRows?: unknown[][];
  portionRows?: unknown[][];
  drinkRows?: unknown[][];
  planRows?: unknown[][];
  /** Optional Life events and Ottai Glucose tabs. */
  lifeEventRows?: unknown[][];
  glucoseRows?: unknown[][];
  /** The optional Fasts tab: one row per fast. */
  fastRows?: unknown[][];
  /** The optional Sleep times tab: bed and wake-up taps. */
  sleepRows?: unknown[][];
  /** The optional Findings tab: groups and archive state for automatic findings. */
  findingRows?: unknown[][];
  /** The app's Supplement list and Supplement log tabs. */
  suppListRows?: unknown[][];
  suppLogRows?: unknown[][];
  /** The app's Supplement bottles tab (one row per ingredient). */
  bottleRows?: unknown[][];
  /** The app's Reviews (Sunday review) and Labs (blood tests) tabs. */
  reviewRows?: unknown[][];
  labRows?: unknown[][];
  /** The app's Time spent tab: LifeData's minutes by group. */
  timeRows?: unknown[][];
  /** The app's LifeHelper mood tab: the day's average mood from LifeHelper. */
  moodRows?: unknown[][];
  /** The app's Check-ins and Experiments tabs. */
  checkinRows?: unknown[][];
  experimentRows?: unknown[][];
  /** The app's Exercise levels and Exercise log tabs. */
  levelRows?: unknown[][];
  exLogRows?: unknown[][];
  /** The app's Targets tab, and your own Reward Centre. */
  targetRows?: unknown[][];
  rewardRows?: unknown[][];
  /** Only from your own database: what the app keeps there for itself (data/appTab.ts), and the Food scores tab, which it works out itself then. */
  appRows?: unknown[][];
  scoreRows?: unknown[][];
  tabs: string[];
  /** When the tab list was last read from Google (it is reused for 10 minutes). */
  tabsReadAt?: number;
  /** When every row of every tab was last read (once a day; other refreshes read recent rows). */
  fullReadAt?: number;
  /** The spreadsheet's Drive modified time when this copy was read, or the last change in the database. */
  modifiedTime?: string;
  /** How the read that made this copy went. */
  lastRead?: ReadStats;
  /** Only when it came from your own database: the last change in it, and which part of each tab it has (data/ownRead.ts). */
  own?: { mark: string; ranges: Record<string, string> };
}

/** How a refresh went: whole sheet or recent rows only, how long it took and how much came down. */
export interface ReadStats {
  kind: 'full' | 'quick';
  ms: number;
  /** Characters downloaded (about the same as bytes). */
  bytes: number;
  at: number;
}

/** When the read that made a copy started: anything saved after that may not be in it. */
export const readFrom = (s: Snapshot) => (s.lastRead ? s.lastRead.at - s.lastRead.ms : s.loadedAt);

/** Everything a refresh reads: the three tabs the app can't do without, then the others. */
export function allRanges(names: Settings['tabs'], tabs: string[]): { name: string; range: string }[] {
  const range = (name: string, cells: string) => ({ name, range: `${tab(name)}!${cells}` });
  return [range(TRACKING_TAB, 'A1:ZZ'), range(SETTINGS_TAB, 'A1:C'), range(TESTS_TAB, 'A1:Z'), ...extraRanges(names, tabs)];
}

/** The extra tabs a refresh reads, by the tab names in Settings, with narrow ranges where it helps. */
export function extraRanges(names: Settings['tabs'], tabs: string[]): { name: string; range: string }[] {
  // Your sheet never has the app's own tab, so with that it's the database.
  const ours = tabs.includes(APP_TAB) ? [APP_TAB, names.foodScores] : [];
  const extra = [...ours, FINDINGS_TAB, names.fasts, names.sleepTimes, names.suppList, names.suppLog, names.suppBottles, names.ouraDaily, names.ouraWorkouts, names.history, names.roadmap, names.lifeEvents, names.glucose, names.foodDaily, names.foodFeed, names.portions, names.drinks, names.plan, names.reviews, names.labs, names.timeSpent, names.moods, names.checkins, names.experiments, names.exerciseLevels, names.exerciseLog, names.targets, names.rewards];
  // Narrow ranges for the food tabs keep the download small. The others are read with room for columns you add.
  const width: Record<string, string> = { [names.foodFeed]: 'A1:G', [names.portions]: 'A1:H', [names.plan]: 'A1:Z120' };
  return [...new Set(extra.filter((t) => tabs.includes(t)))].map((t) => ({ name: t, range: `${tab(t)}!${width[t] ?? 'A1:AZ'}` }));
}

/** Where the rows of each tab go in a snapshot. */
const PLACES: [keyof Snapshot, (names: Settings['tabs']) => string][] = [
  ['tracking', () => TRACKING_TAB], ['settingsRows', () => SETTINGS_TAB], ['testsRows', () => TESTS_TAB], ['findingRows', () => FINDINGS_TAB],
  ['ouraDailyRows', (n) => n.ouraDaily], ['ouraWorkoutRows', (n) => n.ouraWorkouts], ['historyRows', (n) => n.history], ['roadmapRows', (n) => n.roadmap],
  ['foodDailyRows', (n) => n.foodDaily], ['foodFeedRows', (n) => n.foodFeed], ['portionRows', (n) => n.portions], ['drinkRows', (n) => n.drinks], ['planRows', (n) => n.plan],
  ['lifeEventRows', (n) => n.lifeEvents], ['glucoseRows', (n) => n.glucose], ['fastRows', (n) => n.fasts], ['sleepRows', (n) => n.sleepTimes],
  ['suppListRows', (n) => n.suppList], ['suppLogRows', (n) => n.suppLog], ['bottleRows', (n) => n.suppBottles], ['reviewRows', (n) => n.reviews], ['labRows', (n) => n.labs], ['timeRows', (n) => n.timeSpent], ['moodRows', (n) => n.moods],
  ['checkinRows', (n) => n.checkins], ['experimentRows', (n) => n.experiments], ['levelRows', (n) => n.exerciseLevels], ['exLogRows', (n) => n.exerciseLog], ['targetRows', (n) => n.targets], ['rewardRows', (n) => n.rewards],
  ['appRows', () => APP_TAB], ['scoreRows', (n) => n.foodScores],
];

/** The snapshot's row lists by tab name. */
export const rowsByTab = (s: Snapshot, names: Settings['tabs']): Map<string, unknown[][]> =>
  new Map(PLACES.flatMap(([field, name]) => (s[field] ? [[name(names), s[field] as unknown[][]]] : [])));

/** A snapshot of these rows, by tab name. */
export function snapshotOf(rows: Map<string, unknown[][]>, more: Pick<Snapshot, 'loadedAt' | 'header' | 'tabs' | 'tabsReadAt' | 'fullReadAt' | 'modifiedTime' | 'lastRead' | 'own'>): Snapshot {
  const names = parseSettings(rows.get(SETTINGS_TAB) ?? []).tabs;
  return { ...more, trackingFirstRow: 1, ...Object.fromEntries(PLACES.map(([field, name]) => [field, rows.get(name(names)) ?? []])) } as Snapshot;
}

/** What a copy on this device holds of one tab: its rows from the first on, and how much of the tab was read. */
export interface TabCopy {
  rows: unknown[][];
  columns: number;
  lastRow: number;
}

/** How much of a tab is in a range that starts at A1. */
export function sizeOf(range: string): Pick<TabCopy, 'columns' | 'lastRow'> {
  const [, letters, last] = range.match(/:([A-Z]+)(\d*)$/)!;
  return { columns: columnNumber(letters), lastRow: Number(last) || Infinity };
}

/** Every tab a copy holds, by name. */
export function tabCopies(s: Snapshot): Map<string, TabCopy> {
  const names = parseSettings(s.settingsRows).tabs;
  const rows = rowsByTab(s, names);
  return new Map(allRanges(names, s.tabs).map(({ name, range }) => [name, { rows: rows.get(name) ?? [], ...sizeOf(range) }]));
}

/** A tab's rows, when this copy has all of it. */
export function wholeTab(s: Snapshot, name: string): unknown[][] | undefined {
  const c = tabCopies(s).get(name);
  // Filled up to the last column that was read, there may be more.
  return c && c.lastRow === Infinity && c.rows.every((r) => (r?.length ?? 0) < c.columns) ? c.rows : undefined;
}
