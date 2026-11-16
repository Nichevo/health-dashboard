import { del, get, set } from 'idb-keyval';
import { addTab, append, batchGet, batchUpdateValues, rowFromRange, sheetTitles, tab } from '../google/sheets';
import type { IsoDate } from './dates';
import { buildHeaderMap, type HeaderMap } from './headers';
import { SETTINGS_TAB, defaultSettingsRows, parseSettings, type Settings } from './settings';
import { eveningWalkDays, sleepHours, walkMinutesByDay } from '../calc/oura';
import { parseHistory, parseOuraDaily, parseWorkouts, type HistoryDay, type OuraDay, type Workout } from './oura';
import { parseRoadmap, type RoadmapItem } from './roadmap';
import { TESTS_TAB, TEST_COLUMNS, parseTests, testToRow, type TestDef } from './tests';
import { TRACKING_TAB, parseTracking, resolveColumns, type DayRow, type ResolvedColumns } from './tracking';
import { planLogWrite, type LogEntry, type WritePlan } from './write';

// Loads everything the app shows in one round of requests, caches it on the
// device (IndexedDB) so the app opens instantly and works offline, and queues
// Log entries made offline until they can be written.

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
  tabs: string[];
}

export interface OuraModel {
  days: OuraDay[];
  byDate: Map<IsoDate, OuraDay>;
  workouts: Workout[];
}

export interface Model {
  snapshot: Snapshot;
  map: HeaderMap;
  settings: Settings;
  cols: ResolvedColumns;
  days: DayRow[];
  byDate: Map<IsoDate, DayRow>;
  tests: TestDef[];
  oura: OuraModel;
  history: HistoryDay[];
  roadmap: RoadmapItem[];
}

const CACHE_KEY = 'hd.snapshot';
const OUTBOX_KEY = 'hd.outbox';
const HEADER_ROWS = 5;

export function buildModel(snapshot: Snapshot): Model {
  const map = buildHeaderMap(snapshot.header);
  const settings = parseSettings(snapshot.settingsRows);
  const cols = resolveColumns(map, settings);
  // Header rows inside the fetched block are skipped because they have no date.
  const days = parseTracking(snapshot.tracking, snapshot.trackingFirstRow, cols);
  const oura = buildOura(snapshot);
  mergeOura(days, oura);
  return {
    snapshot,
    map,
    settings,
    cols,
    days,
    byDate: new Map(days.map((d) => [d.date, d])),
    tests: parseTests(snapshot.testsRows),
    oura,
    history: parseHistory(snapshot.historyRows ?? []),
    roadmap: parseRoadmap(snapshot.roadmapRows ?? []),
  };
}

/**
 * Copies the day's Oura values onto its Tracking row as oura.* fields, so tests
 * can use them as sources and outcomes. They are never written back.
 */
function mergeOura(days: DayRow[], oura: OuraModel): void {
  const walks = walkMinutesByDay(oura.workouts);
  const evening = eveningWalkDays(oura.workouts);
  const hasWorkouts = oura.workouts.length > 0;
  for (const d of days) {
    const o = oura.byDate.get(d.date);
    if (o) {
      Object.assign(d.f, {
        'oura.sleepScore': o.sleepScore,
        'oura.sleepHours': sleepHours(o),
        'oura.hrv': o.hrv,
        'oura.lowestHr': o.lowestHr,
        'oura.awakeMin': o.awakeMin,
        'oura.latencyMin': o.latencyMin,
        'oura.readiness': o.readiness,
        'oura.stressMin': o.stressMin,
        'oura.daytimeHr': o.daytimeHr,
        'oura.steps': o.steps,
      });
    }
    if (hasWorkouts && (o || walks.has(d.date))) {
      d.f['oura.walkMin'] = walks.get(d.date) ?? 0;
      d.f['oura.eveningWalk'] = evening.has(d.date) ? 1 : null;
    }
  }
}

function buildOura(snapshot: Snapshot): OuraModel {
  const days = parseOuraDaily(snapshot.ouraDailyRows ?? []);
  return { days, byDate: new Map(days.map((d) => [d.date, d])), workouts: parseWorkouts(snapshot.ouraWorkoutRows ?? []) };
}

/** Creates the Settings and Tests tabs if they don't exist yet. */
export async function ensureAppTabs(sheetId: string, existing?: string[]): Promise<string[]> {
  const tabs = existing ?? (await sheetTitles(sheetId));
  const writes: { range: string; values: unknown[][] }[] = [];
  if (!tabs.includes(SETTINGS_TAB)) {
    await addTab(sheetId, SETTINGS_TAB);
    writes.push({ range: `${tab(SETTINGS_TAB)}!A1`, values: defaultSettingsRows() });
  }
  if (!tabs.includes(TESTS_TAB)) {
    await addTab(sheetId, TESTS_TAB);
    writes.push({ range: `${tab(TESTS_TAB)}!A1`, values: [[...TEST_COLUMNS]] });
  }
  if (writes.length) await batchUpdateValues(sheetId, writes);
  return writes.length ? sheetTitles(sheetId) : tabs;
}

export async function fetchSnapshot(sheetId: string): Promise<Snapshot> {
  const tabs = await ensureAppTabs(sheetId);
  if (!tabs.includes(TRACKING_TAB)) throw new Error(`The sheet has no "${TRACKING_TAB}" tab.`);
  const [header] = await batchGet(sheetId, [`${tab(TRACKING_TAB)}!1:${HEADER_ROWS}`], 'FORMATTED_VALUE');
  const [tracking, settings, tests] = await batchGet(sheetId, [
    `${tab(TRACKING_TAB)}!A1:ZZ`,
    `${tab(SETTINGS_TAB)}!A1:C`,
    `${tab(TESTS_TAB)}!A1:Z`,
  ]);
  // Second round: the Oura, History and Roadmap tabs, by the names in Settings.
  const names = parseSettings(settings.values ?? []).tabs;
  const extra = [names.ouraDaily, names.ouraWorkouts, names.history, names.roadmap];
  const present = extra.filter((t) => tabs.includes(t));
  const got = await batchGet(sheetId, present.map((t) => `${tab(t)}!A1:AZ`));
  const rowsOf = (t: string) => got[present.indexOf(t)]?.values ?? [];
  const snapshot: Snapshot = {
    loadedAt: Date.now(),
    header: header.values ?? [],
    tracking: tracking.values ?? [],
    trackingFirstRow: 1,
    settingsRows: settings.values ?? [],
    testsRows: tests.values ?? [],
    ouraDailyRows: present.includes(names.ouraDaily) ? rowsOf(names.ouraDaily) : [],
    ouraWorkoutRows: present.includes(names.ouraWorkouts) ? rowsOf(names.ouraWorkouts) : [],
    historyRows: present.includes(names.history) ? rowsOf(names.history) : [],
    roadmapRows: present.includes(names.roadmap) ? rowsOf(names.roadmap) : [],
    tabs,
  };
  await set(CACHE_KEY, snapshot).catch(() => {});
  return snapshot;
}

export async function cachedSnapshot(): Promise<Snapshot | undefined> {
  return get<Snapshot>(CACHE_KEY).catch(() => undefined);
}

export async function clearCache(): Promise<void> {
  await Promise.all([del(CACHE_KEY), del(OUTBOX_KEY)]).catch(() => {});
}

// ---- writing ----

export interface SaveResult {
  plan: WritePlan;
  queued: boolean;
}

async function writeEntry(sheetId: string, model: Model, entry: LogEntry): Promise<WritePlan> {
  let existing = model.byDate.get(entry.date);
  let row = existing?.row;
  let formulas: unknown[] = [];
  if (row) {
    const [r] = await batchGet(sheetId, [`${tab(TRACKING_TAB)}!${row}:${row}`], 'FORMULA');
    formulas = r.values?.[0] ?? [];
  }
  const plan = planLogWrite(entry, model.cols, existing, formulas);
  if (!plan.cells.length) return plan;
  if (!row) {
    // No row for this date yet: add one with the date in column A.
    const range = await append(sheetId, `${tab(TRACKING_TAB)}!A:A`, [[entry.date]]);
    row = rowFromRange(range) ?? undefined;
    if (!row) throw new Error('Could not add a row for this date.');
  }
  await batchUpdateValues(
    sheetId,
    plan.cells.map((c) => ({ range: `${tab(TRACKING_TAB)}!${c.column.letter}${row}`, values: [[c.value]] })),
  );
  return plan;
}

export async function saveEntry(sheetId: string, model: Model, entry: LogEntry): Promise<SaveResult> {
  if (!navigator.onLine) {
    await queue(entry);
    return { plan: planLogWrite(entry, model.cols, model.byDate.get(entry.date)), queued: true };
  }
  try {
    return { plan: await writeEntry(sheetId, model, entry), queued: false };
  } catch (e) {
    if (e instanceof TypeError) {
      // Network failure: keep it for later.
      await queue(entry);
      return { plan: planLogWrite(entry, model.cols, model.byDate.get(entry.date)), queued: true };
    }
    throw e;
  }
}

async function queue(entry: LogEntry) {
  const box = (await get<LogEntry[]>(OUTBOX_KEY).catch(() => undefined)) ?? [];
  await set(OUTBOX_KEY, [...box.filter((e) => e.date !== entry.date), mergeQueued(box, entry)]);
}

function mergeQueued(box: LogEntry[], entry: LogEntry): LogEntry {
  const prev = box.find((e) => e.date === entry.date);
  if (!prev) return entry;
  return {
    date: entry.date,
    fields: { ...prev.fields, ...entry.fields },
    exercises: { ...prev.exercises, ...entry.exercises },
    supps: { ...prev.supps, ...entry.supps },
  };
}

export async function pendingEntries(): Promise<LogEntry[]> {
  return (await get<LogEntry[]>(OUTBOX_KEY).catch(() => undefined)) ?? [];
}

/** Writes queued entries; returns how many were sent. */
export async function flushOutbox(sheetId: string, model: Model): Promise<number> {
  const box = await pendingEntries();
  let sent = 0;
  for (const entry of box) {
    await writeEntry(sheetId, model, entry);
    sent++;
    await set(OUTBOX_KEY, box.slice(sent));
  }
  return sent;
}

// ---- Settings and Tests tabs ----

export async function saveSettings(sheetId: string, model: Model, values: Record<string, string>): Promise<void> {
  const rows = model.snapshot.settingsRows;
  const updates: { range: string; values: unknown[][] }[] = [];
  const missing: string[][] = [];
  for (const [key, value] of Object.entries(values)) {
    const i = rows.findIndex((r) => String(r?.[0] ?? '').trim() === key);
    if (i >= 0) updates.push({ range: `${tab(SETTINGS_TAB)}!B${i + 1}`, values: [[value]] });
    else missing.push([key, value, '']);
  }
  await batchUpdateValues(sheetId, updates);
  if (missing.length) await append(sheetId, `${tab(SETTINGS_TAB)}!A:C`, missing);
}

export async function addTest(sheetId: string, t: Omit<TestDef, 'row'>): Promise<void> {
  await append(sheetId, `${tab(TESTS_TAB)}!A:A`, [testToRow(t)]);
}
