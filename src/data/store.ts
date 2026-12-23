import { del, get, set, update } from 'idb-keyval';
import { CantReach, NeedsSignIn } from '../google/auth';
import { SheetsError, SheetsTimeout, addTab, append, batchGet, batchUpdateValues, clearWritten, ensureColumns, isQuotaError, readSoFar, rowFromRange, sheetModified, sheetTitles, tab, writtenRows } from '../google/sheets';
import type { IsoDate } from './dates';
import { buildHeaderMap, type HeaderMap } from './headers';
import { SETTINGS_TAB, defaultSettingsRows, parseSettings, type Settings } from './settings';
import { eveningWalkDays, sleepHours, walkMinutesByDay } from '../calc/oura';
import { parseHistory, parseOuraDaily, parseWorkouts, toDate, type HistoryDay, type OuraDay, type Workout } from './oura';
import { parseRoadmap, type RoadmapItem } from './roadmap';
import { REVIEW_COLUMNS, parseReviews, reviewToRow, type Review } from './reviews';
import { LAB_COLUMNS, labToRow, parseLabs, type LabResult } from './labs';
import { CHECK_ITEMS, checkHeader, checkInToRow, checkItemsFrom, parseCheckIns, parseWhen, PARTS, scoreOf, splitKey, type CheckIn } from './checkins';
import { EXPERIMENT_COLUMNS, experimentToRow, parseExperiments, type Experiment } from './experiments';
import { LIFE_EVENT_COLUMNS, eventToRow, leftOutDays, parseLifeEvents, type LifeEvent } from './lifeEvents';
import { parseGlucose, type GlucoseDay } from './glucose';
import { FAST_COLUMNS, fastLength, fastToRow, isShortFast, markShort, parseFasts, timeOf, trackingCells, type Fast } from './fasts';
import { dailyFastHours } from '../calc/fasts';
import { SLEEP_COLUMNS, openBed, parseSleepTimes, sleepToRow, type SleepTap } from './sleepTimes';
import { bedToLightsByEvening, biteToBed, buildNights, type Night } from '../calc/day';
import { nowSerial } from './fasts';
import { rowDate, todayIso } from './dates';
import { BLANK_LOG_ROW, SUPP_LIST_COLUMNS, SUPP_LOG_COLUMNS, parseSuppList, parseSuppLog, settingToRow, takeToRow, type SuppSetting, type SuppTake } from './supplements';
import { buildSuppItems, keyOf, parseSlots, type SuppItem } from '../calc/supplements';
import { BOTTLE_COLUMNS, bottleToRows, parseBottles, type Bottle } from './bottles';
import { columnLetter, columnNumber } from './headers';
import { SYNC_KEY, noteChanges } from './databaseSync';
import { CELLS_KEY, noteSavedRows, waitingChanges } from './cells';
import { TABLES_KEY, forgetTabs } from './tableRows';
import { EX_LOG_COLUMNS, LEVEL_COLUMNS, exLogToRow, levelToRow, parseExLog, parseLevels, type ExLogRow } from './exercise';
import { buildExercise, type ExerciseModel } from '../calc/exerciseModel';
import type { LevelChange } from '../calc/levels';
import { parseDrinks, parseFoodDaily, parseFoodEntries, parsePlan, parsePortionFeed, parseScoreFeed, type Drink, type FoodDay, type FoodEntry, type PlanItem, type PortionDay, type PortionPattern, type ScoreGroupDay } from './food';
import { CREAM_COFFEE, FULL_DAY_KCAL, containerByDay, drinksByDay, eveningMin, fastHours, toMin, usualPortions } from '../calc/food';
import { groupOf } from './food';
import { mergeDrinks, type DrinkMerge, type ImportedDrink } from './drinkImport';
import { DRINK_COLUMNS, caffeineLeft, caffeineOf, drinkRow, keyOf as drinkKey, stdDrinksOf, type DrinkOp, type DrinkRules, type NewDrink } from './drinks';
import { addDays } from './dates';
import { TESTS_TAB, TEST_COLUMNS, parseTests, testToRow, type TestDef } from './tests';
import { FINDINGS_TAB, FINDING_COLUMNS, findingToRow, parseFindings, type FindingRecord } from './findings';
import { TRACKING_TAB, parseTracking, readDate, resolveColumns, type DayRow, type ResolvedColumns } from './tracking';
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
  /** The app's Check-ins and Experiments tabs. */
  checkinRows?: unknown[][];
  experimentRows?: unknown[][];
  /** The app's Exercise levels and Exercise log tabs. */
  levelRows?: unknown[][];
  exLogRows?: unknown[][];
  tabs: string[];
  /** When the tab list was last read from Google (it is reused for 10 minutes). */
  tabsReadAt?: number;
  /** When every row of every tab was last read (once a day; other refreshes read recent rows). */
  fullReadAt?: number;
  /** The spreadsheet's Drive modified time when this copy was read. */
  modifiedTime?: string;
  /** How the read that made this copy went. */
  lastRead?: ReadStats;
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
  food: FoodModel;
  lifeEvents: LifeEvent[];
  /** byDate without the days of life events that are left out of tests. */
  testByDate: Map<IsoDate, DayRow>;
  /** Days left out of tests, with the event kind. */
  leftOut: Map<IsoDate, string>;
  glucose: GlucoseDay[];
  findings: FindingRecord[];
  /** Fasts from the Fasts tab plus any queued on this device, oldest first. */
  fasts: Fast[];
  /** Fast hours per day from the Fasts tab (long fasts split across days). */
  fastDaily: Map<IsoDate, number>;
  /** Bed and wake-up taps from the Sleep times tab plus any queued on this device. */
  sleepTaps: SleepTap[];
  /** One per morning: Oura's bed and wake times, or your taps when Oura has none. */
  nights: Night[];
  supps: SuppModel;
  /** Sunday reviews, oldest first. */
  reviews: Review[];
  /** Blood test results, oldest first. */
  labs: LabResult[];
  /** Morning check-ins, oldest first. */
  checkins: CheckIn[];
  /** Planned experiments, newest first. */
  experiments: Experiment[];
  /** Exercise levels, amounts and the Exercise log. */
  exercise: ExerciseModel;
}

export interface SuppModel {
  /** Rows of the Supplement list tab (empty until the app first writes it). */
  list: SuppSetting[];
  /** Rows of the Supplement log tab plus any queued on this device. */
  log: SuppTake[];
  /** Plan items, Tracking supplement columns and list-only rows, with status and due rules. */
  items: SuppItem[];
  /** Bottles from the Supplement bottles tab, mixed ones included. */
  bottles: Bottle[];
}

/** Supplements from the loaded rows; `log` replaces the sheet's log (to show queued ticks). */
export function buildSupps(m: Pick<Model, 'food' | 'cols' | 'days'>, list: SuppSetting[], log: SuppTake[], bottles: Bottle[] = []): SuppModel {
  return { list, log, bottles, items: buildSuppItems({ plan: m.food.plan, columns: m.cols.supplements, list, log, days: m.days, today: todayIso(), bottles }) };
}

export interface FoodModel {
  days: FoodDay[];
  byDate: Map<IsoDate, FoodDay>;
  scores: ScoreGroupDay[];
  portions: PortionDay[];
  patterns: PortionPattern[];
  drinks: Drink[];
  plan: PlanItem[];
}

const CACHE_KEY = 'hd.snapshot';
// Written by data/glucoseReadings.ts and pages/useFindings.ts; named here so signing out removes them.
const READINGS_KEY = 'hd.glucoseReadings';
const FINDINGS_KEY = 'hd.findings';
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
  const food = buildFood(snapshot);
  food.drinks = withDrinkFigures(food.drinks, settings.drinks);
  mergeFood(days, food, settings.bigDayKcal, settings.drinks);
  const glucose = parseGlucose(snapshot.glucoseRows ?? []);
  mergeGlucose(days, glucose);
  const fasts = markShort(parseFasts(snapshot.fastRows ?? []), settings.fastShortHours);
  const fastDaily = dailyFastHours(fasts);
  mergeFasts(days, fastDaily, fasts);
  const sleepTaps = parseSleepTimes(snapshot.sleepRows ?? []);
  const nights = buildNights(oura.days, sleepTaps);
  mergeBiteToBed(days, fasts, nights);
  const lifeEvents = parseLifeEvents(snapshot.lifeEventRows ?? []);
  const leftOut = leftOutDays(lifeEvents, todayIso());
  const suppLog = parseSuppLog(snapshot.suppLogRows ?? []);
  mergeSuppLog(days, suppLog);
  const supps = buildSupps({ food, cols, days }, parseSuppList(snapshot.suppListRows ?? []), suppLog, parseBottles(snapshot.bottleRows ?? []));
  fillBottleDays(days, supps);
  markCarefulSupps(days, settings.suppCarefulFrom);
  const checkins = parseCheckIns(snapshot.checkinRows ?? []);
  mergeCheckIns(days, checkins);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const exLog = parseExLog(snapshot.exLogRows ?? []);
  markAddedMoves(byDate, exLog);
  const exercise = buildExercise({
    days,
    oura: days.filter((d) => oura.byDate.has(d.date)).map((d) => ({ date: d.date, walkMin: typeof d.f['oura.walkMin'] === 'number' ? d.f['oura.walkMin'] as number : null, steps: oura.byDate.get(d.date)?.steps ?? null })),
    raw: settings.raw,
    strengthGoodDays: settings.strengthGoodDays,
    rows: parseLevels(snapshot.levelRows ?? []),
    log: exLog,
    today: todayIso(),
  });
  return {
    exercise,
    supps,
    checkins,
    experiments: parseExperiments(snapshot.experimentRows ?? []),
    reviews: parseReviews(snapshot.reviewRows ?? []),
    labs: parseLabs(snapshot.labRows ?? []),
    snapshot,
    map,
    settings,
    cols,
    days,
    byDate,
    tests: parseTests(snapshot.testsRows),
    oura,
    history: parseHistory(snapshot.historyRows ?? []),
    roadmap: parseRoadmap(snapshot.roadmapRows ?? []),
    food,
    lifeEvents,
    leftOut,
    findings: parseFindings(snapshot.findingRows ?? []),
    testByDate: leftOut.size ? new Map(days.filter((d) => !leftOut.has(d.date)).map((d) => [d.date, d])) : byDate,
    glucose,
    fasts,
    fastDaily,
    sleepTaps,
    nights,
  };
}

/** Marks days with a move from the Exercise log, so they count as strength days. Rows with amount 0 only change the weight. */
export function markAddedMoves(byDate: Map<IsoDate, DayRow>, log: ExLogRow[]): void {
  for (const l of log) {
    const d = byDate.get(l.date);
    if (d && l.amount > 0) d.f['ex.added'] = 1;
  }
}

const tagKey = (t: string) => `tag.${t.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;

/**
 * Copies each check-in onto its Tracking day: check.<item> (stool 0, "none",
 * is left out), check.stoolOff (how far from Bristol type 4) and tag.<tag>
 * (1 tagged, 0 when that day has other tags but not this one).
 */
export function mergeCheckIns(days: DayRow[], checkins: CheckIn[]): void {
  if (!checkins.length) return;
  const by = new Map(days.map((d) => [d.date, d]));
  const allTags = [...new Set(checkins.flatMap((c) => c.tags.map(tagKey)))];
  const stool = CHECK_ITEMS.find((x) => x.key === 'stool')!;
  // checkFor.* holds each answer on the day it is about: a morning answer is about the
  // day and night before, a mid-morning, midday or evening answer about that same day. Later parts win.
  const forDay = new Map<IsoDate, Map<string, { v: number; rank: number }>>();
  const put = (date: IsoDate, key: string, v: number, rank: number) => {
    if (!forDay.has(date)) forDay.set(date, new Map());
    const m = forDay.get(date)!;
    const had = m.get(key);
    if (!had || rank >= had.rank) m.set(key, { v, rank });
  };
  for (const c of checkins) {
    const d = by.get(c.date);
    for (const [k, v] of Object.entries(c.values)) {
      const { key, part } = splitKey(k);
      const about = part === 'morning' ? addDays(c.date, -1) : c.date;
      const rank = PARTS.indexOf(part);
      if (key === 'stool') {
        if (v > 0) {
          const off = -scoreOf(stool, v);
          if (d) {
            d.f[`check.stoolOff${part === 'morning' ? '' : `_${part}`}`] = off;
            if (part !== 'morning' && c.values.stool == null) d.f['check.stoolOff'] = off;
          }
          put(about, 'stoolOff', off, rank);
        }
      } else put(about, key, v, rank);
      if (!d) continue;
      d.f[`check.${k}`] = v;
      // Charts read check.<item>: a midday or evening answer stands in when there's no morning one.
      if (part !== 'morning' && c.values[key] == null && d.f[`check.${key}`] == null) d.f[`check.${key}`] = v;
    }
    if (d && c.tags.length) {
      const mine = new Set(c.tags.map(tagKey));
      for (const t of allTags) d.f[t] = mine.has(t) ? 1 : 0;
    }
  }
  for (const [date, m] of forDay) {
    const d = by.get(date);
    if (d) for (const [k, x] of m) d.f[`checkFor.${k}`] = x.v;
  }
}

/** Log rows for supplements with no Tracking column count as taken that day too. */
export function mergeSuppLog(days: DayRow[], log: SuppTake[]): void {
  if (!log.length) return;
  const by = new Map(days.map((d) => [d.date, d]));
  for (const t of log) {
    const d = by.get(t.date);
    if (!d) continue;
    const k = keyOf(t.name);
    const col = Object.keys(d.supps).find((c) => keyOf(c) === k);
    d.supps[col ?? t.name] = true;
  }
}

/**
 * Supplements that only come from a mixed bottle have no Tracking column, so
 * days without them are blank. From the day the first such bottle was opened,
 * a blank day counts as not taken, so Findings can compare the two.
 */
export function fillBottleDays(days: DayRow[], supps: SuppModel, today: IsoDate = todayIso()): void {
  for (const it of supps.items) {
    if (!it.viaBottle) continue;
    const opened = supps.bottles.filter((b) => b.ings.some((g) => keyOf(g.countsAs) === it.key)).map((b) => b.opened).filter((d): d is IsoDate => !!d).sort()[0];
    if (!opened) continue;
    for (const d of days) {
      if (d.date < opened || d.date > today) continue;
      const col = Object.keys(d.supps).find((c) => keyOf(c) === it.key);
      if (!col) d.supps[it.name] = false;
    }
  }
}

/**
 * Before the "logged carefully from" date, supplement ticks were patchier: a
 * blank may just be a missed tick. Those days are marked so Findings reads a
 * blank as "don't know" rather than "not taken" (ticks still count as taken).
 */
export function markCarefulSupps(days: DayRow[], from: IsoDate | undefined): void {
  if (!from) return;
  for (const d of days) {
    if (d.date < from) d.f['supps.unsure'] = 1;
    else delete d.f['supps.unsure'];
  }
}

/** Last bite to bed (hours) on the evening's Tracking row, as day.biteToBed. */
export function mergeBiteToBed(days: DayRow[], fasts: Fast[], nights: Night[]): void {
  const gaps = biteToBed(fasts, nights, nowSerial());
  for (const d of days) {
    const h = gaps.get(d.date);
    if (h != null) d.f['day.biteToBed'] = h;
    else delete d.f['day.biteToBed'];
  }
  // Minutes in bed before lights out, when you tapped both.
  const lights = bedToLightsByEvening(nights);
  for (const d of days) {
    const m = lights.get(d.date);
    if (m != null) d.f['day.bedToLights'] = m;
    else delete d.f['day.bedToLights'];
  }
}

/**
 * Fast hours from the Fasts tab replace the Tracking column's on the days it
 * covers (long fasts are split there, so the middle days get their hours too).
 * Days it doesn't cover keep the Tracking value set by mergeFood.
 */
function mergeFasts(days: DayRow[], daily: Map<IsoDate, number>, fasts: Fast[]): void {
  // Days whose only fast was left out lose the Tracking value too.
  const leftOut = new Set(fasts.filter((f) => f.leaveOut && f.end != null).map((f) => trackingCells(f)!.date));
  for (const d of days) {
    const h = daily.get(d.date);
    if (h != null) d.f['fast.hours'] = h;
    else if (leftOut.has(d.date)) d.f['fast.hours'] = null;
  }
}

/**
 * Copies each CGM day onto its Tracking row as glucose.* fields. Day figures
 * count on Full days only (warm-up and part days skew them); meal rises count
 * on any day with both readings.
 */
function mergeGlucose(days: DayRow[], glucose: GlucoseDay[]): void {
  const by = new Map(glucose.map((g) => [g.date, g]));
  for (const d of days) {
    const g = by.get(d.date);
    if (!g) continue;
    if (g.full) Object.assign(d.f, { 'glucose.avg': g.avg, 'glucose.high': g.high, 'glucose.low': g.low, 'glucose.inRange': g.inRange });
    for (const [meal, m] of Object.entries(g.meals)) {
      if (m?.rise != null) d.f[`glucose.${meal.toLowerCase()}Rise`] = m.rise;
      if (m?.peak != null) d.f[`glucose.${meal.toLowerCase()}Peak`] = m.peak;
    }
  }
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
        'oura.inBedHours': o.nightOk && o.inBedMin != null && o.inBedMin >= 180 ? o.inBedMin / 60 : null,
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
    // The night after this day is the next date's row: a doze that evening shows there.
    const next = oura.byDate.get(addDays(d.date, 1));
    if (next?.dozes != null) d.f['oura.doze'] = next.dozes > 0 ? 1 : 0;
    if (o?.tempDev != null) d.f['oura.tempDev'] = o.tempDev;
    // Bedtime that evening (the night ending on the next date), as minutes after noon so past midnight sorts last.
    const bed = eveningMin(next?.bedtime);
    if (bed != null && next?.nightOk !== false) d.f['oura.bedEve'] = bed;
    if (o?.wake) {
      // Wake time vs the median of the 28 mornings before (needs 10 of them).
      const prior: number[] = [];
      for (let i = 1; i <= 28; i++) {
        const w = eveningMin(oura.byDate.get(addDays(d.date, -i))?.wake);
        if (w != null) prior.push(w);
      }
      const w = eveningMin(o.wake);
      if (w != null && prior.length >= 10) {
        prior.sort((a, b) => a - b);
        d.f['oura.wakeOffMin'] = Math.abs(w - prior[Math.floor(prior.length / 2)]);
      }
    }
    if (hasWorkouts && (o || walks.has(d.date))) {
      d.f['oura.walkMin'] = walks.get(d.date) ?? 0;
      d.f['oura.eveningWalk'] = evening.has(d.date) ? 1 : null;
    }
  }
}

function buildFood(snapshot: Snapshot): FoodModel {
  const fd = parseFoodDaily(snapshot.foodDailyRows ?? []);
  const { days: portions, patterns } = parsePortionFeed(snapshot.portionRows ?? []);
  return {
    days: fd,
    byDate: new Map(fd.map((d) => [d.date, d])),
    scores: parseScoreFeed(snapshot.foodFeedRows ?? []),
    portions,
    patterns,
    drinks: parseDrinks(snapshot.drinkRows ?? []),
    plan: parsePlan(snapshot.planRows ?? []),
  };
}

/**
 * Copies each day's food and drink figures onto its Tracking row as food.* and
 * drink.* fields, so tests can use them. They are never written back.
 */
function mergeFood(days: DayRow[], food: FoodModel, bigDayKcal: number, rules?: DrinkRules): void {
  const container = containerByDay(food.portions, food.patterns);
  const drinks = drinksByDay(food.drinks);
  const usual = usualPortions(food.portions, food.patterns);
  const overUsual = new Set(food.portions.filter((p) => groupOf(p.food, food.patterns) !== CREAM_COFFEE && usual.has(p.food) && p.kcal > 1.5 * usual.get(p.food)!).map((p) => p.date));
  const lateTea = new Map<IsoDate, number>();
  for (const x of food.drinks) if (x.kind === 'Tea' && (toMin(x.time) ?? 0) >= 19 * 60) lateTea.set(x.date, (lateTea.get(x.date) ?? 0) + x.ml);
  // Caffeine still active at bedtime, from each drink's time and a 5 h half-life.
  const bedMin = rules ? toMin(rules.bedtime) : null;
  const caffeineBed = new Map<IsoDate, { time: string | null; caffeine: number }[]>();
  for (const x of food.drinks) if (x.caffeine) caffeineBed.set(x.date, [...(caffeineBed.get(x.date) ?? []), { time: x.time, caffeine: x.caffeine }]);
  for (const d of days) {
    const fh = fastHours(d);
    if (fh != null) d.f['fast.hours'] = fh;
    // Eating window: first meal (broke fast) to last meal (fast start), same day.
    const first = toMin(d.f.fastEnd);
    const last = toMin(d.f.fastStart);
    if (first != null && last != null && last > first) d.f['day.eatHours'] = Math.round(((last - first) / 60) * 10) / 10;
    const fd = food.byDate.get(d.date);
    if (fd) {
      Object.assign(d.f, { 'food.netCarbs': fd.netCarbs, 'food.fibre': fd.fibre, 'food.kcal': fd.kcal });
      if (fd.kcal != null && fd.kcal >= FULL_DAY_KCAL) {
        const c = container.get(d.date)?.kcal ?? 0;
        d.f['food.containerKcal'] = c;
        // 1 or 0 on fully logged days only, so part-logged days drop out of tests.
        d.f['food.bigDay'] = c >= bigDayKcal ? 1 : 0;
        d.f['food.wentBack'] = container.get(d.date)?.wentBack ? 1 : 0;
        d.f['food.overUsual'] = overUsual.has(d.date) ? 1 : 0;
        d.f['food.creamKcal'] = container.get(d.date)?.cream ?? 0;
      }
    }
    const dr = drinks.get(d.date);
    if (dr) {
      Object.assign(d.f, { 'drink.totalMl': dr.total, 'drink.coffeeMl': dr.coffee, 'drink.lateMl': dr.after20, 'drink.lastCoffee': dr.lastCoffee, 'drink.lateTeaMl': lateTea.get(d.date) ?? 0 });
      Object.assign(d.f, { 'drink.caffeineMg': dr.caffeine, 'drink.alcohol': dr.alcohol, 'drink.alcoholDay': dr.alcohol > 0 ? 1 : 0 });
      if (bedMin != null) d.f['drink.caffeineBed'] = caffeineLeft(caffeineBed.get(d.date) ?? [], bedMin);
      // Goal days count only once the day is over.
      if (rules && d.date < todayIso()) d.f['drink.goal'] = dr.total >= rules.goalMl ? 1 : 0;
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

/** Everything a refresh reads: the three tabs the app can't do without, then the others. */
function allRanges(names: ReturnType<typeof parseSettings>['tabs'], tabs: string[]): { name: string; range: string }[] {
  const range = (name: string, cells: string) => ({ name, range: `${tab(name)}!${cells}` });
  return [range(TRACKING_TAB, 'A1:ZZ'), range(SETTINGS_TAB, 'A1:C'), range(TESTS_TAB, 'A1:Z'), ...extraRanges(names, tabs)];
}

/** The extra tabs a refresh reads, by the tab names in Settings, with narrow ranges where it helps. */
function extraRanges(names: ReturnType<typeof parseSettings>['tabs'], tabs: string[]): { name: string; range: string }[] {
  const extra = [FINDINGS_TAB, names.fasts, names.sleepTimes, names.suppList, names.suppLog, names.suppBottles, names.ouraDaily, names.ouraWorkouts, names.history, names.roadmap, names.lifeEvents, names.glucose, names.foodDaily, names.foodFeed, names.portions, names.drinks, names.plan, names.reviews, names.labs, names.checkins, names.experiments, names.exerciseLevels, names.exerciseLog];
  // Narrow ranges for the food tabs keep the download small. The others are read with room for columns you add.
  const width: Record<string, string> = { [names.foodFeed]: 'A1:G', [names.portions]: 'A1:H', [names.plan]: 'A1:Z120' };
  return [...new Set(extra.filter((t) => tabs.includes(t)))].map((t) => ({ name: t, range: `${tab(t)}!${width[t] ?? 'A1:AZ'}` }));
}

/** The long, dated tabs a quick refresh reads only the recent end of. Small tabs are always read whole. */
function longTabs(names: ReturnType<typeof parseSettings>['tabs']): Set<string> {
  return new Set([TRACKING_TAB, names.ouraDaily, names.ouraWorkouts, names.history, names.foodDaily, names.foodFeed, names.portions, names.drinks, names.fasts, names.suppLog, names.sleepTimes, names.checkins, names.exerciseLog]);
}

/** How far back a quick refresh reads the long tabs. Older rows come from this device's copy. */
export const RECENT_DAYS = 60;

/**
 * Where a quick refresh starts reading a long tab (0-based row): the first row
 * dated within the recent window, or the end of the copy when none is, moved
 * up to the first row the app wrote since. Rows above it are kept from the copy.
 */
export function recentStart(rows: unknown[][], since: IsoDate, writtenRow?: number): number {
  let from = rows.length;
  for (let i = 0; i < rows.length; i++) {
    const d = rowDate(rows[i]);
    if (d && d >= since) { from = i; break; }
  }
  if (writtenRow != null) from = Math.min(from, writtenRow - 1);
  return Math.max(0, from);
}

/** The local day a time falls on, to read everything again once a day. */
const localDay = (t: number) => todayIso(new Date(t));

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

/** The snapshot's row lists by tab name. */
function rowsByTab(s: Snapshot, names: ReturnType<typeof parseSettings>['tabs']): Map<string, unknown[][]> {
  const pairs: [string, unknown[][] | undefined][] = [
    [TRACKING_TAB, s.tracking], [SETTINGS_TAB, s.settingsRows], [TESTS_TAB, s.testsRows], [FINDINGS_TAB, s.findingRows],
    [names.ouraDaily, s.ouraDailyRows], [names.ouraWorkouts, s.ouraWorkoutRows], [names.history, s.historyRows], [names.roadmap, s.roadmapRows],
    [names.foodDaily, s.foodDailyRows], [names.foodFeed, s.foodFeedRows], [names.portions, s.portionRows], [names.drinks, s.drinkRows], [names.plan, s.planRows],
    [names.lifeEvents, s.lifeEventRows], [names.glucose, s.glucoseRows], [names.fasts, s.fastRows], [names.sleepTimes, s.sleepRows],
    [names.suppList, s.suppListRows], [names.suppLog, s.suppLogRows], [names.suppBottles, s.bottleRows], [names.reviews, s.reviewRows], [names.labs, s.labRows],
    [names.checkins, s.checkinRows], [names.experiments, s.experimentRows], [names.exerciseLevels, s.levelRows], [names.exerciseLog, s.exLogRows],
  ];
  return new Map(pairs.filter((p): p is [string, unknown[][]] => !!p[1]));
}

/** What a copy on this device holds of one tab: its rows from the first on, and how much of the tab was read. */
export interface TabCopy {
  rows: unknown[][];
  columns: number;
  lastRow: number;
}

/** Every tab a copy holds, by name. */
export function tabCopies(s: Snapshot): Map<string, TabCopy> {
  const names = parseSettings(s.settingsRows).tabs;
  const rows = rowsByTab(s, names);
  return new Map(allRanges(names, s.tabs).map(({ name, range }) => {
    const [, letters, last] = range.match(/:([A-Z]+)(\d*)$/)!;
    return [name, { rows: rows.get(name) ?? [], columns: columnNumber(letters), lastRow: Number(last) || Infinity }];
  }));
}

/** A tab's rows, when this copy has all of it. */
export function wholeTab(s: Snapshot, name: string): unknown[][] | undefined {
  const c = tabCopies(s).get(name);
  // Filled up to the last column that was read, there may be more.
  return c && c.lastRow === Infinity && c.rows.every((r) => (r?.length ?? 0) < c.columns) ? c.rows : undefined;
}

/**
 * Downloads everything the app shows. Usually two requests: the Tracking
 * header text, then every tab's values in one batch. The tab list is read
 * again (a third request) when it is over 10 minutes old or a tab has gone.
 * The batch uses the tab names Settings held last time; if Settings now names
 * a tab that wasn't read, one more request fetches just those.
 *
 * Once a day (or when asked, `full`) the whole of every tab is read. Other
 * refreshes read only the last RECENT_DAYS of the long tabs and keep older
 * rows from this device's copy, after checking the copy's first column still
 * matches the sheet's (if it doesn't, everything is read again).
 */
export async function fetchSnapshot(sheetId: string, opts: { full?: boolean } = {}): Promise<Snapshot> {
  const prev = await cachedSnapshot();
  // The tab list rarely changes, so a recent one is reused. If a tab it names
  // has gone, Google answers 400 and the list is read again.
  const recent = !!prev?.tabs?.length && Date.now() - (prev.tabsReadAt ?? 0) < TABS_FRESH_MS;
  const full = !!opts.full || !prev?.fullReadAt || localDay(prev.fullReadAt) !== todayIso();
  try {
    if (recent) return await readAll(sheetId, prev, prev!.tabs, prev!.tabsReadAt!, full);
  } catch (e) {
    if (!(e instanceof SheetsError && e.status === 400)) throw e;
  }
  return readAll(sheetId, prev, await ensureAppTabs(sheetId), Date.now(), full);
}

/** How long a tab list read from Google is trusted before it is read again. */
const TABS_FRESH_MS = 10 * 60_000;

/** The copy no longer lines up with the sheet (rows added or removed above the recent window). */
class CopyMoved extends Error {}

async function readAll(sheetId: string, prev: Snapshot | undefined, tabs: string[], tabsReadAt: number, full: boolean): Promise<Snapshot> {
  if (!full && prev) {
    try {
      return await readSome(sheetId, prev, tabs, tabsReadAt, false);
    } catch (e) {
      if (!(e instanceof CopyMoved)) throw e;
    }
  }
  return readSome(sheetId, prev, tabs, tabsReadAt, true);
}

async function readSome(sheetId: string, prev: Snapshot | undefined, tabs: string[], tabsReadAt: number, full: boolean): Promise<Snapshot> {
  if (!tabs.includes(TRACKING_TAB)) throw new Error(`The sheet has no "${TRACKING_TAB}" tab.`);
  const started = Date.now();
  const bytes0 = readSoFar();
  if (prev) await noteSavedRows(readFrom(prev));
  const written = writtenRows();
  const modified = sheetModified(sheetId);
  const [header] = await batchGet(sheetId, [`${tab(TRACKING_TAB)}!1:${HEADER_ROWS}`], 'FORMATTED_VALUE');
  const prevNames = parseSettings(prev?.settingsRows ?? []).tabs;
  const guessed = allRanges(prevNames, tabs);
  const since = addDays(todayIso(), -RECENT_DAYS);
  const kept = !full && prev ? rowsByTab(prev, prevNames) : new Map<string, unknown[][]>();
  const long = longTabs(prevNames);

  // Each tab is read whole, or as its first column down to `from` (to check the
  // copy still lines up) plus every row from `from` on.
  interface Part { name: string; ranges: string[]; from: number }
  const plan = (name: string, range: string): Part => {
    const old = long.has(name) ? kept.get(name) : undefined;
    if (!old) return { name, ranges: [range], from: 0 };
    const from = recentStart(old, since, written.rows.get(name));
    const last = range.split('!')[1].split(':')[1]?.replace(/\d+$/, '') || 'ZZ';
    const rest = `${tab(name)}!A${from + 1}:${last}`;
    return { name, ranges: from > 0 ? [`${tab(name)}!A1:A${from}`, rest] : [rest], from };
  };
  const parts = guessed.map((g) => plan(g.name, g.range));
  const got = await batchGet(sheetId, parts.flatMap((p) => p.ranges));
  const byName = new Map<string, unknown[][]>();
  let at = 0;
  for (const p of parts) {
    if (p.ranges.length === 1 && p.from === 0) {
      byName.set(p.name, got[at++]?.values ?? []);
      continue;
    }
    const old = kept.get(p.name)!;
    const firstCol = p.ranges.length === 2 ? got[at++]?.values ?? [] : [];
    const rest = got[at++]?.values ?? [];
    for (let i = 0; i < p.from; i++) {
      if (String(old[i]?.[0] ?? '') !== String(firstCol[i]?.[0] ?? '')) throw new CopyMoved();
    }
    byName.set(p.name, [...old.slice(0, p.from), ...rest]);
  }
  const settings = byName.get(SETTINGS_TAB) ?? [];
  const names = parseSettings(settings).tabs;
  const wanted = extraRanges(names, tabs);
  const missing = wanted.filter((w) => !guessed.some((g) => g.name === w.name));
  const missingGot = missing.length ? await batchGet(sheetId, missing.map((m) => m.range)) : [];
  missing.forEach((m, i) => byName.set(m.name, missingGot[i]?.values ?? []));
  const present = wanted.map((w) => w.name);
  const rowsOf = (t: string) => (present.includes(t) ? byName.get(t) ?? [] : []);
  const modifiedTime = await modified;
  clearWritten(written);
  const now = Date.now();
  const snapshot: Snapshot = {
    loadedAt: now,
    header: header.values ?? [],
    tracking: byName.get(TRACKING_TAB) ?? [],
    trackingFirstRow: 1,
    settingsRows: settings,
    testsRows: byName.get(TESTS_TAB) ?? [],
    ouraDailyRows: rowsOf(names.ouraDaily),
    ouraWorkoutRows: rowsOf(names.ouraWorkouts),
    historyRows: rowsOf(names.history),
    roadmapRows: rowsOf(names.roadmap),
    foodDailyRows: rowsOf(names.foodDaily),
    foodFeedRows: rowsOf(names.foodFeed),
    portionRows: rowsOf(names.portions),
    drinkRows: rowsOf(names.drinks),
    planRows: rowsOf(names.plan),
    lifeEventRows: rowsOf(names.lifeEvents),
    glucoseRows: rowsOf(names.glucose),
    findingRows: rowsOf(FINDINGS_TAB),
    fastRows: rowsOf(names.fasts),
    sleepRows: rowsOf(names.sleepTimes),
    suppListRows: rowsOf(names.suppList),
    suppLogRows: rowsOf(names.suppLog),
    bottleRows: rowsOf(names.suppBottles),
    reviewRows: rowsOf(names.reviews),
    labRows: rowsOf(names.labs),
    checkinRows: rowsOf(names.checkins),
    experimentRows: rowsOf(names.experiments),
    levelRows: rowsOf(names.exerciseLevels),
    exLogRows: rowsOf(names.exerciseLog),
    tabs,
    tabsReadAt,
    fullReadAt: full ? now : prev?.fullReadAt,
    modifiedTime,
    lastRead: { kind: full ? 'full' : 'quick', ms: now - started, bytes: readSoFar() - bytes0, at: now },
  };
  // Your own database gets what changed since the last copy: noted before that copy is replaced, so nothing slips
  // through. If it fails, the daily comparison finds it. It must never stop the sheet itself from loading.
  try {
    await noteChanges(sheetId, prev && { at: prev.loadedAt, tabs: tabCopies(prev) }, { at: now, tabs: tabCopies(snapshot) });
  } catch { /* see above */ }
  await set(CACHE_KEY, snapshot).catch(() => {});
  return snapshot;
}

/**
 * True when the sheet hasn't changed since this copy was read, so an automatic
 * refresh can be skipped. False when unsure (Drive didn't answer).
 */
export async function sheetUnchanged(sheetId: string, snapshot: Snapshot | undefined): Promise<boolean> {
  if (!snapshot?.modifiedTime) return false;
  const now = await sheetModified(sheetId);
  return !!now && now === snapshot.modifiedTime;
}

// ---- FatSecret entries (large, so only recent rows, loaded when a food page opens) ----

// v2: entries carry their FatSecret meal.
const ENTRIES_KEY = 'hd.entries.v2';

export interface EntriesCache {
  loadedAt: number;
  from: IsoDate;
  entries: FoodEntry[];
}

export async function cachedEntries(): Promise<EntriesCache | undefined> {
  return get<EntriesCache>(ENTRIES_KEY).catch(() => undefined);
}

/**
 * Reads FatSecret Entries from `from` onwards. The tab is sorted by date, so
 * the date column is read first to find where to start, then only those rows.
 */
export async function fetchEntries(sheetId: string, tabName: string, from: IsoDate): Promise<EntriesCache> {
  const [dates] = await batchGet(sheetId, [`${tab(tabName)}!A1:A`]);
  const col = dates.values ?? [];
  let first = col.findIndex((r, i) => i > 0 && (toDate(r?.[0]) ?? '') >= from);
  if (first < 0) first = col.length;
  const [header, body] = await batchGet(sheetId, [`${tab(tabName)}!A1:Z1`, `${tab(tabName)}!A${first + 1}:Z`]);
  const cache = { loadedAt: Date.now(), from, entries: parseFoodEntries([...(header.values ?? []), ...(body.values ?? [])]) };
  await set(ENTRIES_KEY, cache).catch(() => {});
  return cache;
}

export async function cachedSnapshot(): Promise<Snapshot | undefined> {
  return get<Snapshot>(CACHE_KEY).catch(() => undefined);
}

/** Removes everything of yours kept on this device, entries still waiting to be sent included. */
export async function clearCache(): Promise<void> {
  forgetTabs();
  await Promise.all(
    [CACHE_KEY, OUTBOX_KEY, ENTRIES_KEY, FAST_OUTBOX_KEY, SLEEP_OUTBOX_KEY, SUPP_OUTBOX_KEY, DRINK_OUTBOX_KEY, CHECKIN_OUTBOX_KEY, CELLS_KEY, READINGS_KEY, FINDINGS_KEY, SYNC_KEY, TABLES_KEY].map((k) => del(k)),
  ).catch(() => {});
}

/** Entries and taps on this device that haven't reached the sheet. */
export async function waitingCount(): Promise<number> {
  const boxes = await Promise.all([pendingEntries(), pendingFastOps(), pendingSleepOps(), pendingSuppOps(), pendingDrinkOps(), pendingCheckIns(), waitingChanges()]);
  return boxes.reduce((n, b) => n + b.length, 0);
}

// ---- writing ----

export interface SaveResult {
  plan: WritePlan;
  queued: boolean;
}

/**
 * A day's row in Tracking and what its cells hold (formulas as text). The
 * copy on this device may be old (a row added by the phone app, or moved in
 * the sheet), so the row's own date is checked, and looked up again if it isn't
 * that day: a save must never land on another day or add the day twice.
 */
async function trackingRow(sheetId: string, model: Model, date: IsoDate): Promise<{ row?: number; formulas: unknown[] }> {
  const readRow = async (row: number) => (await batchGet(sheetId, [`${tab(TRACKING_TAB)}!${row}:${row}`], 'FORMULA'))[0]?.values?.[0] ?? [];
  const dates = model.cols.dateColumn;
  const known = model.byDate.get(date)?.row;
  if (known) {
    const formulas = await readRow(known);
    const at = formulas[dates.index];
    // A date worked out by a formula can't be checked from here: trust the copy.
    if ((typeof at === 'string' && at.startsWith('=')) || readDate(at) === date) return { row: known, formulas };
  }
  const [col] = await batchGet(sheetId, [`${tab(TRACKING_TAB)}!${dates.letter}1:${dates.letter}`]);
  const i = (col?.values ?? []).findIndex((r) => readDate(r?.[0]) === date);
  return i < 0 ? { formulas: [] } : { row: i + 1, formulas: await readRow(i + 1) };
}

async function writeEntry(sheetId: string, model: Model, entry: LogEntry): Promise<WritePlan> {
  const existing = model.byDate.get(entry.date);
  const found = await trackingRow(sheetId, model, entry.date);
  let row = found.row;
  const plan = planLogWrite(entry, model.cols, existing, found.formulas);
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

export async function saveEntry(sheetId: string, model: Model, entry: LogEntry, queueOnly = false): Promise<SaveResult> {
  if (queueOnly || !navigator.onLine) {
    await queue(entry);
    return { plan: planLogWrite(entry, model.cols, model.byDate.get(entry.date)), queued: true };
  }
  try {
    return { plan: await writeEntry(sheetId, model, entry), queued: false };
  } catch (e) {
    if (e instanceof TypeError || e instanceof SheetsTimeout || e instanceof NeedsSignIn || e instanceof CantReach) {
      // No connection, no answer or no sign-in: keep it for later.
      await queue(entry);
      return { plan: planLogWrite(entry, model.cols, model.byDate.get(entry.date)), queued: true };
    }
    throw e;
  }
}

async function queue(entry: LogEntry) {
  await update<LogEntry[]>(OUTBOX_KEY, (box = []) => [...box.filter((e) => e.date !== entry.date), mergeQueued(box, entry)]);
}

function mergeQueued(box: LogEntry[], entry: LogEntry): LogEntry {
  const prev = box.find((e) => e.date === entry.date);
  if (!prev) return entry;
  return {
    date: entry.date,
    fields: { ...prev.fields, ...entry.fields },
    exercises: { ...prev.exercises, ...entry.exercises },
    supps: { ...prev.supps, ...entry.supps },
    targets: { ...prev.targets, ...entry.targets },
    kg: { ...prev.kg, ...entry.kg },
    ...(prev.clear || entry.clear ? { clear: [...new Set([...(prev.clear ?? []), ...(entry.clear ?? [])])] } : {}),
  };
}

export async function pendingEntries(): Promise<LogEntry[]> {
  return (await get<LogEntry[]>(OUTBOX_KEY).catch(() => undefined)) ?? [];
}

/** Writes queued entries; returns how many were sent. */
export async function flushOutbox(sheetId: string, model: Model): Promise<number> {
  let sent = 0;
  let failed: unknown;
  for (const entry of await pendingEntries()) {
    try {
      await writeEntry(sheetId, model, entry);
    } catch (e) {
      // The sheet refused this day's entry: it stays queued, the other days still go.
      if (!(e instanceof SheetsError) || isQuotaError(e)) throw e;
      failed ??= e;
      continue;
    }
    sent++;
    // Anything added to the same day while this was being sent stays queued.
    const same = JSON.stringify(entry);
    await update<LogEntry[]>(OUTBOX_KEY, (box = []) => box.filter((x) => JSON.stringify(x) !== same));
  }
  if (failed) throw failed;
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

export async function addTest(sheetId: string, t: Omit<TestDef, 'row'>, model?: Model): Promise<void> {
  await ensureTestHeader(sheetId, model);
  await append(sheetId, `${tab(TESTS_TAB)}!A:A`, [testToRow(t)]);
}

/** Adds several tests in one write (the starter pairs). */
export async function addTests(sheetId: string, ts: Omit<TestDef, 'row'>[], model?: Model): Promise<void> {
  if (!ts.length) return;
  await ensureTestHeader(sheetId, model);
  await append(sheetId, `${tab(TESTS_TAB)}!A:A`, ts.map(testToRow));
}

/** Newer columns (and_source…) are added to the Tests header the first time they're needed. */
async function ensureTestHeader(sheetId: string, model?: Model): Promise<void> {
  const head = (model?.snapshot.testsRows[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  if (model && TEST_COLUMNS.every((c, i) => head[i] === c)) return;
  // The existing columns are the first ones in the same order, so writing the whole header is safe.
  if (model && head.length && TEST_COLUMNS.slice(0, head.length).some((c, i) => head[i] !== c)) return;
  await batchUpdateValues(sheetId, [{ range: `${tab(TESTS_TAB)}!A1`, values: [[...TEST_COLUMNS]] }]);
}

/** Sets a test's status, e.g. Archived or Planned. */
export async function setTestStatus(sheetId: string, t: TestDef, status: string): Promise<void> {
  const col = String.fromCharCode(65 + TEST_COLUMNS.indexOf('status'));
  await batchUpdateValues(sheetId, [{ range: `${tab(TESTS_TAB)}!${col}${t.row}`, values: [[status]] }]);
}

// ---- Findings tab ----

/**
 * Writes finding records: updates rows that exist (by key) and appends new
 * ones, creating the tab the first time.
 */
export async function saveFindings(sheetId: string, model: Model, recs: Omit<FindingRecord, 'row'>[]): Promise<void> {
  if (!recs.length) return;
  if (!model.snapshot.tabs.includes(FINDINGS_TAB)) {
    const tabs = await sheetTitles(sheetId);
    if (!tabs.includes(FINDINGS_TAB)) {
      await addTab(sheetId, FINDINGS_TAB);
      await batchUpdateValues(sheetId, [{ range: `${tab(FINDINGS_TAB)}!A1`, values: [[...FINDING_COLUMNS]] }]);
    }
  }
  const byKey = new Map(model.findings.map((f) => [f.key, f]));
  const last = String.fromCharCode(64 + FINDING_COLUMNS.length);
  // The header is rewritten each time, so columns added later get their names.
  const header = { range: `${tab(FINDINGS_TAB)}!A1:${last}1`, values: [[...FINDING_COLUMNS] as (string | number)[]] };
  // Your own importance (and the count of group changes) stays unless this save sets it ('' clears importance).
  const rows = recs.filter((r) => byKey.has(r.key)).map((r) => ({ range: `${tab(FINDINGS_TAB)}!A${byKey.get(r.key)!.row}:${last}${byKey.get(r.key)!.row}`, values: [findingToRow({ ...r, importance: r.importance ?? byKey.get(r.key)!.importance, moves: r.moves ?? byKey.get(r.key)!.moves })] }));
  const updates = [header, ...rows];
  const fresh = recs.filter((r) => !byKey.has(r.key)).map(findingToRow);
  await batchUpdateValues(sheetId, updates);
  if (fresh.length) await append(sheetId, `${tab(FINDINGS_TAB)}!A:${last}`, fresh);
}

// ---- Life events tab ----

/** Adds a life event, creating the tab the first time. */
export async function addLifeEvent(sheetId: string, model: Model, e: Omit<LifeEvent, 'row'>): Promise<void> {
  const name = model.settings.tabs.lifeEvents;
  if (!model.snapshot.tabs.includes(name)) {
    const tabs = await sheetTitles(sheetId);
    if (!tabs.includes(name)) {
      await addTab(sheetId, name);
      await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1`, values: [[...LIFE_EVENT_COLUMNS]] }]);
    }
  }
  await append(sheetId, `${tab(name)}!A:E`, [eventToRow(e)]);
}

/** Sets the last day of an event that is still going. */
export async function endLifeEvent(sheetId: string, model: Model, e: LifeEvent, to: IsoDate): Promise<void> {
  await batchUpdateValues(sheetId, [{ range: `${tab(model.settings.tabs.lifeEvents)}!C${e.row}`, values: [[to]] }]);
}

// ---- Reviews tab ----

/** Saves a Sunday review (or a month, quarter or year note), replacing an earlier one for the same period. Creates the tab the first time. */
export async function saveReview(sheetId: string, model: Model, r: Omit<Review, 'row'>): Promise<void> {
  const name = model.settings.tabs.reviews;
  const created = await ensureTab(sheetId, model, name, REVIEW_COLUMNS);
  // Tabs made before month/quarter/year notes have no Period header yet: add it.
  const head = (model.snapshot.reviewRows?.[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  if (!created && head.length && !head.includes('period')) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!G1`, values: [['Period']] }]);
  const old = created ? undefined : model.reviews.find((x) => x.week === r.week && x.period === r.period);
  if (old) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:G${old.row}`, values: [reviewToRow(r)] }]);
  else await append(sheetId, `${tab(name)}!A:G`, [reviewToRow(r)]);
}

// ---- Exercise levels and Exercise log tabs ----

/** Adds level changes (starts, step ups, set by hand). Creates the tab the first time. */
export async function addLevelRows(sheetId: string, model: Model, rows: LevelChange[]): Promise<void> {
  if (!rows.length) return;
  const name = model.settings.tabs.exerciseLevels;
  await ensureTab(sheetId, model, name, LEVEL_COLUMNS);
  await append(sheetId, `${tab(name)}!A:F`, rows.map((r) => levelToRow(r)));
}

/** Logs amounts for added moves (one row each). */
export async function addExLog(sheetId: string, model: Model, rows: (Omit<ExLogRow, 'row'> & { unit: string })[]): Promise<void> {
  if (!rows.length) return;
  const name = model.settings.tabs.exerciseLog;
  await ensureTab(sheetId, model, name, EX_LOG_COLUMNS);
  await append(sheetId, `${tab(name)}!A:F`, rows.map(exLogToRow));
}

// ---- Labs tab ----

/** Adds blood test results (none: just creates the tab with its header). */
export async function addLabs(sheetId: string, model: Model, rows: Omit<LabResult, 'row' | 'value'>[]): Promise<void> {
  const name = model.settings.tabs.labs;
  await ensureTab(sheetId, model, name, LAB_COLUMNS);
  if (rows.length) await append(sheetId, `${tab(name)}!A:H`, rows.map(labToRow));
}

// ---- Check-ins tab ----

/** `c` plus any answers and times in the sheet that this device's copy (`known`) didn't have. */
export function withNewAnswers(c: Omit<CheckIn, 'row'>, sheet: CheckIn, known: CheckIn | undefined): Omit<CheckIn, 'row'> {
  const values = { ...c.values };
  for (const [k, v] of Object.entries(sheet.values)) if (!(k in values) && known?.values[k] == null) values[k] = v;
  return {
    ...c,
    values,
    time: c.time || sheet.time,
    mmTime: c.mmTime || sheet.mmTime,
    midTime: c.midTime || sheet.midTime,
    eveTime: c.eveTime || sheet.eveTime,
    tags: c.tags.length || known?.tags.length ? c.tags : sheet.tags,
    symptoms: c.symptoms?.length || known?.symptoms?.length ? c.symptoms : sheet.symptoms,
    note: c.note || (known?.note ? c.note : sheet.note),
  };
}

/** A check-in saved on this device, waiting to reach the sheet. */
export interface CheckInOp {
  c: Omit<CheckIn, 'row'>;
  /** What this device showed for that day when it was saved, to tell a cleared answer from one it never had. */
  known?: CheckIn;
}

const CHECKIN_OUTBOX_KEY = 'hd.checkinOutbox';

export async function pendingCheckIns(): Promise<CheckInOp[]> {
  return (await get<CheckInOp[]>(CHECKIN_OUTBOX_KEY).catch(() => undefined)) ?? [];
}

/** Queues a check-in on this device (it is sent by flushCheckIns). */
export async function queueCheckIn(op: CheckInOp): Promise<void> {
  await enqueue(CHECKIN_OUTBOX_KEY, op);
}

/** Check-ins with this device's queued ones applied, so they show before they're sent. */
export function withPendingCheckIns(checkins: CheckIn[], ops: CheckInOp[]): CheckIn[] {
  const by = new Map(checkins.map((c) => [c.date, c]));
  for (const { c, known } of ops) {
    const old = by.get(c.date);
    by.set(c.date, { ...(old ? withNewAnswers(c, old, known) : c), row: old?.row ?? 0 });
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Sends queued check-ins in order; returns how many were sent. */
export async function flushCheckIns(sheetId: string, fetchModel: () => Promise<Model>): Promise<number> {
  const box = await pendingCheckIns();
  let sent = 0;
  for (const op of box) {
    await sendCheckIn(sheetId, await fetchModel(), op);
    sent++;
    await dequeue(CHECKIN_OUTBOX_KEY, op);
  }
  return sent;
}

/** Writes a check-in, replacing one already saved that day. Adds any missing item columns to the header. */
async function sendCheckIn(sheetId: string, model: Model, { c, known }: CheckInOp): Promise<void> {
  const name = model.settings.tabs.checkins;
  const items = checkItemsFrom(model.settings.checkinItems);
  const existing = (model.snapshot.checkinRows?.[0] ?? []).map((x) => String(x ?? '').trim());
  const header = checkHeader(existing, items, parseWhen(model.settings.checkinWhen));
  const created = await ensureTab(sheetId, model, name, header);
  if (!created && header.join('|') !== existing.join('|')) {
    await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1:${columnLetter(header.length - 1)}1`, values: [header] }]);
  }
  // Read the tab again first: the phone's check-in may have added answers (or
  // the day's row) since this device's copy, and they must stay.
  const last = columnLetter(header.length - 1);
  const now = created ? [] : parseCheckIns((await batchGet(sheetId, [`${tab(name)}!A1:${last}`]))[0]?.values ?? []);
  const old = now.find((x) => x.date === c.date);
  const row = checkInToRow(old ? withNewAnswers(c, old, known) : c, header);
  if (old) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:${last}${old.row}`, values: [row] }]);
  else await append(sheetId, `${tab(name)}!A:${last}`, [row]);
}

// ---- Experiments tab ----

/** Adds an experiment, or rewrites its row when it's already there. */
export async function saveExperiment(sheetId: string, model: Model, e: Omit<Experiment, 'row'>): Promise<void> {
  const name = model.settings.tabs.experiments;
  const created = await ensureTab(sheetId, model, name, EXPERIMENT_COLUMNS);
  const old = created ? undefined : model.experiments.find((x) => x.id === e.id);
  if (old) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:L${old.row}`, values: [experimentToRow(e)] }]);
  else await append(sheetId, `${tab(name)}!A:L`, [experimentToRow(e)]);
}

// ---- Fasts tab ----

/** A fast change made on this device, queued until it reaches the sheet. */
export type FastOp =
  | { kind: 'start'; start: number; target: number | null }
  | { kind: 'end'; start: number; end: number; brokeWith: string; note: string; target: number | null }
  | { kind: 'target'; start: number; target: number };

/**
 * Adds a tap to an outbox in one step, so a tap made while the outbox is being
 * sent is neither lost nor sent twice.
 */
async function enqueue<T>(key: string, op: T): Promise<void> {
  await update<T[]>(key, (box) => [...(box ?? []), op]);
}

/** Takes a sent tap off the front of an outbox, leaving taps added since. */
async function dequeue<T>(key: string, sent: T): Promise<void> {
  const same = JSON.stringify(sent);
  await update<T[]>(key, (box) => {
    const b = box ?? [];
    const i = b.findIndex((x) => JSON.stringify(x) === same);
    return i < 0 ? b : [...b.slice(0, i), ...b.slice(i + 1)];
  });
}

const FAST_OUTBOX_KEY = 'hd.fastOutbox';

export async function pendingFastOps(): Promise<FastOp[]> {
  return (await get<FastOp[]>(FAST_OUTBOX_KEY).catch(() => undefined)) ?? [];
}

/** Fasts with this device's queued starts and ends applied, so the timer shows offline too. */
export function withPendingFasts(fasts: Fast[], ops: FastOp[]): Fast[] {
  const out = fasts.map((f) => ({ ...f }));
  for (const op of ops) {
    // An end goes to the running copy when a start was saved twice.
    const same = (x: Fast) => Math.abs(x.start - op.start) < 1 / 1440;
    const f = (op.kind === 'end' ? out.find((x) => same(x) && x.end == null) : undefined) ?? out.find(same);
    if (op.kind === 'start') {
      if (!f) out.push({ start: op.start, end: null, target: op.target, brokeWith: '', note: '', source: 'App', check: '', leaveOut: false, row: 0 });
    } else if (op.kind === 'target') {
      if (f) f.target = op.target;
    } else if (f) Object.assign(f, { end: op.end, brokeWith: op.brokeWith, note: op.note, target: op.target ?? f.target });
    else out.push({ start: op.start, end: op.end, target: op.target, brokeWith: op.brokeWith, note: op.note, source: 'App', check: '', leaveOut: false, row: 0 });
  }
  return out.sort((a, b) => a.start - b.start);
}

async function ensureFastsTab(sheetId: string, model: Model): Promise<string> {
  const name = model.settings.tabs.fasts;
  if (!model.snapshot.tabs.includes(name)) {
    const tabs = await sheetTitles(sheetId);
    if (!tabs.includes(name)) {
      await addTab(sheetId, name);
      await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1`, values: [[...FAST_COLUMNS]] }]);
    }
  }
  return name;
}

/**
 * Fills Fast start and Fast end on the Tracking row of the day a fast ended,
 * skipping formula cells. A short fast doesn't, so it never replaces the
 * day's real fast there.
 */
async function writeTracking(sheetId: string, model: Model, f: Pick<Fast, 'start' | 'end' | 'countAnyway'>): Promise<void> {
  if (isShortFast(f, model.settings.fastShortHours)) return;
  const cells = trackingCells(f);
  const cs = model.cols.fields.fastStart;
  const ce = model.cols.fields.fastEnd;
  if (!cells || !cs || !ce) return;
  const found = await trackingRow(sheetId, model, cells.date);
  let row = found.row;
  const formulas = found.formulas;
  if (!row) {
    const range = await append(sheetId, `${tab(TRACKING_TAB)}!A:A`, [[cells.date]]);
    row = rowFromRange(range) ?? undefined;
    if (!row) return;
  }
  const isFormula = (i: number) => typeof formulas[i] === 'string' && String(formulas[i]).startsWith('=');
  const writes = [
    { c: cs, v: cells.fastStart },
    { c: ce, v: cells.fastEnd },
  ].filter((w) => !isFormula(w.c.index));
  await batchUpdateValues(sheetId, writes.map((w) => ({ range: `${tab(TRACKING_TAB)}!${w.c.letter}${row}`, values: [[w.v]] })));
}

const sameStart = (a: number, b: number) => Math.abs(a - b) < 1 / 1440;

async function sendFastOp(sheetId: string, model: Model, op: FastOp): Promise<void> {
  const name = await ensureFastsTab(sheetId, model);
  const matches = model.fasts.filter((f) => f.row > 0 && sameStart(f.start, op.start));
  // A start saved twice: an end or target goes to the running copy, not one already ended.
  const existing = (op.kind !== 'start' ? matches.find((f) => f.end == null) : undefined) ?? matches[0];
  const last = String.fromCharCode(64 + FAST_COLUMNS.length);
  if (op.kind === 'start') {
    if (existing) return;
    await append(sheetId, `${tab(name)}!A:${last}`, [fastToRow({ start: op.start, end: null, target: op.target, brokeWith: '', note: '', source: 'App', check: '', leaveOut: false })]);
    return;
  }
  if (op.kind === 'target') {
    const col = String.fromCharCode(65 + FAST_COLUMNS.indexOf('Target (h)'));
    if (existing) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!${col}${existing.row}`, values: [[op.target]] }]);
    return;
  }
  const f: Omit<Fast, 'row'> = { start: op.start, end: op.end, target: op.target ?? existing?.target ?? null, brokeWith: op.brokeWith, note: op.note, source: existing?.source || 'App', check: existing?.check ?? '', leaveOut: false, countAnyway: existing?.countAnyway };
  const updates = existing ? [{ range: `${tab(name)}!A${existing.row}:${last}${existing.row}`, values: [fastToRow(f)] }] : [];
  // Any other running copy of the same start is left out, so it can't keep a
  // second fast running from the old start time.
  for (const d of matches.filter((x) => x !== existing && x.end == null && !x.leaveOut)) {
    updates.push({ range: `${tab(name)}!A${d.row}:${last}${d.row}`, values: [fastToRow({ ...d, note: d.note || 'Start saved twice', leaveOut: true })] });
  }
  if (updates.length) await batchUpdateValues(sheetId, updates);
  if (!existing) await append(sheetId, `${tab(name)}!A:${last}`, [fastToRow(f)]);
  await writeTracking(sheetId, model, f);
}

/** Starts or ends a fast; queues it on this device when offline. Returns true when queued. */
export async function saveFastOp(sheetId: string, model: Model, op: FastOp, queueOnly = false): Promise<boolean> {
  const box = await pendingFastOps();
  if (queueOnly || !navigator.onLine || box.length) {
    await enqueue(FAST_OUTBOX_KEY, op);
    return true;
  }
  try {
    await sendFastOp(sheetId, model, op);
    return false;
  } catch (e) {
    if (e instanceof TypeError) {
      await enqueue(FAST_OUTBOX_KEY, op);
      return true;
    }
    throw e;
  }
}

/** Sends queued fast changes in order; returns how many were sent. */
export async function flushFastOps(sheetId: string, fetchModel: () => Promise<Model>): Promise<number> {
  const box = await pendingFastOps();
  let sent = 0;
  for (const op of box) {
    // Reload between ops so an end finds the row its start just added.
    await sendFastOp(sheetId, await fetchModel(), op);
    sent++;
    await dequeue(FAST_OUTBOX_KEY, op);
  }
  return sent;
}

/**
 * Saves an edited or added fast. Edits are marked in Source; a changed end
 * moves Fast start/end in Tracking to the new day.
 */
export async function saveFast(sheetId: string, model: Model, f: Omit<Fast, 'row'>, old?: Fast): Promise<void> {
  const name = await ensureFastsTab(sheetId, model);
  const last = String.fromCharCode(64 + FAST_COLUMNS.length);
  if (old && old.row > 0) {
    await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:${last}${old.row}`, values: [fastToRow(f)] }]);
  } else {
    await append(sheetId, `${tab(name)}!A:${last}`, [fastToRow(f)]);
  }
  if (f.end == null || f.leaveOut) return;
  const moved = old?.end != null && trackingCells(old)?.date !== trackingCells(f)?.date;
  if (moved) {
    const oldRow = model.byDate.get(trackingCells(old!)!.date);
    const cs = model.cols.fields.fastStart;
    const ce = model.cols.fields.fastEnd;
    if (oldRow && cs && ce) {
      const [r] = await batchGet(sheetId, [`${tab(TRACKING_TAB)}!${oldRow.row}:${oldRow.row}`], 'FORMULA');
      const vals = r.values?.[0] ?? [];
      const clear = [cs, ce].filter((c) => !(typeof vals[c.index] === 'string' && String(vals[c.index]).startsWith('=')));
      await batchUpdateValues(sheetId, clear.map((c) => ({ range: `${tab(TRACKING_TAB)}!${c.letter}${oldRow.row}`, values: [['']] })));
    }
  }
  await writeTracking(sheetId, model, f);
}


// ---- Sleep times tab ----

/** A bed or wake-up tap made on this device, queued until it reaches the sheet. */
export type SleepOp =
  | { kind: 'bed'; at: number }
  /** Lights out for the open bed tap `bed`; with no bed tap it counts as going to bed too. */
  | { kind: 'lights'; bed: number | null; at: number }
  /** `bed` is the open bed tap this wake-up closes, or null for a wake-up on its own. */
  | { kind: 'up'; bed: number | null; at: number };

const SLEEP_OUTBOX_KEY = 'hd.sleepOutbox';

export async function pendingSleepOps(): Promise<SleepOp[]> {
  return (await get<SleepOp[]>(SLEEP_OUTBOX_KEY).catch(() => undefined)) ?? [];
}

/** Taps with this device's queued ones applied, so they show offline too. */
export function withPendingSleep(taps: SleepTap[], ops: SleepOp[]): SleepTap[] {
  const out = taps.map((t) => ({ ...t }));
  for (const op of ops) {
    if (op.kind === 'bed') {
      if (!out.some((t) => t.bed != null && sameStart(t.bed, op.at))) out.push({ bed: op.at, up: null, source: 'App', note: '', row: 0 });
      continue;
    }
    if (op.kind === 'lights') {
      const t = op.bed != null ? out.find((x) => x.bed != null && sameStart(x.bed, op.bed!)) : undefined;
      if (t) t.lights = op.at;
      else if (!out.some((x) => x.bed != null && sameStart(x.bed, op.at))) out.push({ bed: op.at, up: null, lights: op.at, source: 'App', note: '', row: 0 });
      continue;
    }
    const t = op.bed != null ? out.find((x) => x.bed != null && sameStart(x.bed, op.bed!)) : undefined;
    if (t) t.up = op.at;
    else out.push({ bed: op.bed, up: op.at, source: 'App', note: '', row: 0 });
  }
  return out.sort((a, b) => (a.bed ?? a.up ?? 0) - (b.bed ?? b.up ?? 0));
}

async function sendSleepOp(sheetId: string, model: Model, op: SleepOp): Promise<void> {
  const name = model.settings.tabs.sleepTimes;
  if (!model.snapshot.tabs.includes(name)) {
    const tabs = await sheetTitles(sheetId);
    if (!tabs.includes(name)) {
      await addTab(sheetId, name);
      await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1`, values: [[...SLEEP_COLUMNS]] }]);
    }
  }
  const last = String.fromCharCode(64 + SLEEP_COLUMNS.length);
  await ensureSleepHeader(sheetId, model);
  if (op.kind === 'bed') {
    if (model.sleepTaps.some((t) => t.row > 0 && t.bed != null && sameStart(t.bed, op.at))) return;
    await append(sheetId, `${tab(name)}!A:${last}`, [sleepToRow({ bed: op.at, up: null, source: 'App', note: '' })]);
    return;
  }
  if (op.kind === 'lights') {
    const bedTap = op.bed != null ? model.sleepTaps.find((t) => t.row > 0 && t.bed != null && sameStart(t.bed, op.bed!)) : undefined;
    if (bedTap) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${bedTap.row}:${last}${bedTap.row}`, values: [sleepToRow({ ...bedTap, lights: op.at })] }]);
    else if (!model.sleepTaps.some((t) => t.row > 0 && t.bed != null && sameStart(t.bed, op.at))) await append(sheetId, `${tab(name)}!A:${last}`, [sleepToRow({ bed: op.at, up: null, lights: op.at, source: 'App', note: '' })]);
    return;
  }
  const open = op.bed != null ? model.sleepTaps.find((t) => t.row > 0 && t.bed != null && sameStart(t.bed, op.bed!)) : undefined;
  if (open) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${open.row}:${last}${open.row}`, values: [sleepToRow({ ...open, up: op.at })] }]);
  else await append(sheetId, `${tab(name)}!A:${last}`, [sleepToRow({ bed: op.bed, up: op.at, source: 'App', note: '' })]);
}

/** Tabs made before Lights out get its header once (columns are only ever added at the end). */
async function ensureSleepHeader(sheetId: string, model: Model): Promise<void> {
  const head = (model.snapshot.sleepRows?.[0] ?? []).map((h) => String(h ?? '').trim());
  if (!head.length || head.includes('Lights out')) return;
  const col = String.fromCharCode(65 + Math.max(head.length, SLEEP_COLUMNS.length - 1));
  if (head.length !== SLEEP_COLUMNS.length - 1) {
    // Someone added their own columns: only write the header if F is free.
    if (head.length > SLEEP_COLUMNS.length - 1) return;
  }
  await batchUpdateValues(sheetId, [{ range: `${tab(model.settings.tabs.sleepTimes)}!${col}1`, values: [['Lights out']] }]);
  model.snapshot.sleepRows![0] = [...head, 'Lights out'];
}

/** Saves a bed or wake-up tap; queues it on this device when offline. Returns true when queued. */
export async function saveSleepOp(sheetId: string, model: Model, op: SleepOp, queueOnly = false): Promise<boolean> {
  const box = await pendingSleepOps();
  if (queueOnly || !navigator.onLine || box.length) {
    await enqueue(SLEEP_OUTBOX_KEY, op);
    return true;
  }
  try {
    await sendSleepOp(sheetId, model, op);
    return false;
  } catch (e) {
    if (e instanceof TypeError) {
      await enqueue(SLEEP_OUTBOX_KEY, op);
      return true;
    }
    throw e;
  }
}

/** Sends queued taps in order; returns how many were sent. */
export async function flushSleepOps(sheetId: string, fetchModel: () => Promise<Model>): Promise<number> {
  const box = await pendingSleepOps();
  let sent = 0;
  for (const op of box) {
    await sendSleepOp(sheetId, await fetchModel(), op);
    sent++;
    await dequeue(SLEEP_OUTBOX_KEY, op);
  }
  return sent;
}

/** The bed tap still waiting for a wake-up, if any. */
export const openBedTap = (model: Model, now = nowSerial()) => openBed(model.sleepTaps, now);

/** Saves an edited bed/up tap (old given) or adds one for a night that has none. */
export async function saveSleepTap(sheetId: string, model: Model, t: Omit<SleepTap, 'row'>, old?: SleepTap): Promise<void> {
  const name = model.settings.tabs.sleepTimes;
  if (!model.snapshot.tabs.includes(name)) {
    const tabs = await sheetTitles(sheetId);
    if (!tabs.includes(name)) {
      await addTab(sheetId, name);
      await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1`, values: [[...SLEEP_COLUMNS]] }]);
    }
  }
  const last = String.fromCharCode(64 + SLEEP_COLUMNS.length);
  await ensureSleepHeader(sheetId, model);
  if (old && old.row > 0) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:${last}${old.row}`, values: [sleepToRow(t)] }]);
  else await append(sheetId, `${tab(name)}!A:${last}`, [sleepToRow(t)]);
}

// ---- drinks ----

/** Fills in caffeine and alcohol for rows that don't have them yet, from the numbers in Settings. */
export function withDrinkFigures(drinks: Drink[], rules: DrinkRules): Drink[] {
  return drinks.map((d) => (d.caffeine != null && d.alcohol != null ? d : {
    ...d,
    caffeine: d.caffeine ?? caffeineOf(d.name, d.ml, rules),
    alcohol: d.alcohol ?? stdDrinksOf(d.name, d.ml, rules),
  }));
}

const DRINK_OUTBOX_KEY = 'hd.drinkOutbox';

export async function pendingDrinkOps(): Promise<DrinkOp[]> {
  return (await get<DrinkOp[]>(DRINK_OUTBOX_KEY).catch(() => undefined)) ?? [];
}

const sameDrink = (x: Pick<Drink, 'date' | 'time' | 'name' | 'ml'>, d: NewDrink) =>
  x.date === d.date && (x.time ?? '') === d.time && drinkKey(x.name) === drinkKey(d.name) && x.ml === d.ml;

function asDrink(d: NewDrink, rules: DrinkRules): Drink {
  const kind = d.name === 'Water' || d.name === 'Coffee' || d.name === 'Tea' ? d.name : 'Other';
  return { date: d.date, time: d.time, kind, ml: d.ml, name: d.name, row: 0, caffeine: caffeineOf(d.name, d.ml, rules), alcohol: stdDrinksOf(d.name, d.ml, rules), source: 'App' };
}

/** Drinks with this device's queued changes applied, so they show at once and offline. */
export function withPendingDrinks(drinks: Drink[], ops: DrinkOp[], rules: DrinkRules): Drink[] {
  let out = [...drinks];
  const drop = (d: NewDrink) => {
    // The latest matching row goes (an app row first), never more than one.
    let i = -1;
    for (let j = out.length - 1; j >= 0; j--) if (sameDrink(out[j], d) && (i < 0 || (out[j].source === 'App' && out[i].source !== 'App'))) i = j;
    if (i >= 0) out = [...out.slice(0, i), ...out.slice(i + 1)];
  };
  for (const op of ops) {
    if (op.kind === 'add') out.push(asDrink(op.drink, rules));
    else if (op.kind === 'remove') drop(op.drink);
    else { drop(op.old); out.push(asDrink(op.drink, rules)); }
  }
  return out.sort((a, b) => (a.date + (a.time ?? '') < b.date + (b.time ?? '') ? -1 : a.date + (a.time ?? '') > b.date + (b.time ?? '') ? 1 : 0));
}

/** Adds the Caffeine, Alcohol and Source headers when the tab only has the import's five. */
async function ensureDrinkTab(sheetId: string, model: Model): Promise<string> {
  const name = model.settings.tabs.drinks;
  const created = await ensureTab(sheetId, model, name, DRINK_COLUMNS);
  if (created) return name;
  const head = (model.snapshot.drinkRows?.[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  const missing = DRINK_COLUMNS.map((h, i) => [h, i] as const).filter(([h]) => !head.includes(h.toLowerCase()));
  if (missing.length) {
    // The import made the tab only five columns wide.
    await ensureColumns(sheetId, name, DRINK_COLUMNS.length);
    await batchUpdateValues(sheetId, missing.map(([h, i]) => ({ range: `${tab(name)}!${columnLetter(i)}1`, values: [[h]] })));
  }
  return name;
}

async function sendDrinkOp(sheetId: string, model: Model, op: DrinkOp): Promise<void> {
  const name = await ensureDrinkTab(sheetId, model);
  const last = columnLetter(DRINK_COLUMNS.length - 1);
  const rules = model.settings.drinks;
  const find = (d: NewDrink) => {
    const rows = model.food.drinks.filter((x) => x.row > 0 && sameDrink(x, d));
    return rows.find((x) => x.source === 'App') ?? rows[rows.length - 1];
  };
  if (op.kind === 'add') {
    await append(sheetId, `${tab(name)}!A:${last}`, [drinkRow(op.drink, rules)]);
    return;
  }
  const old = find(op.kind === 'edit' ? op.old : op.drink);
  if (op.kind === 'remove') {
    // With what's in columns you added yourself.
    const wide = Math.max(DRINK_COLUMNS.length, model.snapshot.drinkRows?.[0]?.length ?? 0);
    if (old) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:${columnLetter(wide - 1)}${old.row}`, values: [Array.from({ length: wide }, () => '')] }]);
    return;
  }
  if (old) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:${last}${old.row}`, values: [drinkRow(op.drink, rules)] }]);
  else await append(sheetId, `${tab(name)}!A:${last}`, [drinkRow(op.drink, rules)]);
}

/** Queues a drink change on this device (it is sent by flushDrinkOps). */
export async function saveDrinkOp(op: DrinkOp): Promise<void> {
  await enqueue(DRINK_OUTBOX_KEY, op);
}

/** Sends queued drink changes in order; returns how many were sent. */
export async function flushDrinkOps(sheetId: string, fetchModel: () => Promise<Model>): Promise<number> {
  const box = await pendingDrinkOps();
  let sent = 0;
  for (const op of box) {
    await sendDrinkOp(sheetId, await fetchModel(), op);
    sent++;
    await dequeue(DRINK_OUTBOX_KEY, op);
  }
  return sent;
}

/**
 * Caffeine and alcohol for drinks that have none written yet (imported rows),
 * as whole-column writes. Empty when every row already has both.
 */
export function drinkBackfill(model: Model): { range: string; values: unknown[][] }[] {
  const rows = model.snapshot.drinkRows ?? [];
  if (rows.length < 2) return [];
  const head = (rows[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  const at = (h: string) => head.indexOf(h.toLowerCase());
  const iDrink = at('Drink');
  const iMl = at('Volume (ml)');
  if (iDrink < 0 || iMl < 0) return [];
  // Header cells may still be missing; the new columns then go where DRINK_COLUMNS puts them.
  const iCaf = at('Caffeine (mg)') >= 0 ? at('Caffeine (mg)') : 5;
  const iAlc = at('Alcohol (std drinks)') >= 0 ? at('Alcohol (std drinks)') : 6;
  if (iCaf !== 5 || iAlc !== 6) return []; // moved by hand: leave it alone
  const rules = model.settings.drinks;
  const cell = (r: unknown[], i: number) => (r?.[i] == null ? '' : String(r[i]).trim());
  let any = head[5] !== 'caffeine (mg)' || head[6] !== 'alcohol (std drinks)';
  const values: unknown[][] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const drink = cell(r, iDrink);
    const ml = Number(cell(r, iMl));
    if (!drink || !Number.isFinite(ml) || cell(r, iMl) === '') {
      values.push([cell(r, iCaf), cell(r, iAlc)]);
      continue;
    }
    const caf = cell(r, iCaf);
    const alc = cell(r, iAlc);
    if (caf === '' || alc === '') any = true;
    values.push([caf === '' ? caffeineOf(drink, ml, rules) : caf, alc === '' ? stdDrinksOf(drink, ml, rules) : alc]);
  }
  if (!any) return [];
  const name = model.settings.tabs.drinks;
  return [{ range: `${tab(name)}!F1:G${rows.length}`, values: [['Caffeine (mg)', 'Alcohol (std drinks)'], ...values] }];
}

/**
 * Tracking rows where Fast start / Fast end hold a short fast although a
 * counted fast ended that day (written by an older phone app, or before short
 * fasts were left out). Each gets the day's longest counted fast instead.
 * Only cells that match a short fast exactly are changed, so typed values stay.
 */
export function trackingFastRepairs(model: Model, today: IsoDate = todayIso(), days = 21): { range: string; values: string[][] }[] {
  const cs = model.cols.fields.fastStart;
  const ce = model.cols.fields.fastEnd;
  if (!cs || !ce) return [];
  const from = addDays(today, -days);
  const counted = new Map<IsoDate, Fast>();
  const shorts = new Map<IsoDate, Fast[]>();
  for (const f of model.fasts) {
    if (f.end == null || f.leaveOut) continue;
    const date = trackingCells(f)!.date;
    if (date < from) continue;
    if (f.short) shorts.set(date, [...(shorts.get(date) ?? []), f]);
    else if (!counted.has(date) || fastLength(f) > fastLength(counted.get(date)!)) counted.set(date, f);
  }
  const out: { range: string; values: string[][] }[] = [];
  for (const [date, list] of shorts) {
    const good = counted.get(date);
    const row = model.byDate.get(date);
    if (!good || !row) continue;
    const s = toMin(row.f.fastStart);
    const e = toMin(row.f.fastEnd);
    if (!list.some((f) => toMin(timeOf(f.start)) === s && toMin(timeOf(f.end!)) === e)) continue;
    const cells = trackingCells(good)!;
    out.push({ range: `${tab(TRACKING_TAB)}!${cs.letter}${row.row}`, values: [[cells.fastStart]] });
    out.push({ range: `${tab(TRACKING_TAB)}!${ce.letter}${row.row}`, values: [[cells.fastEnd]] });
  }
  return out;
}

/** Puts the day's counted fast back in Tracking where a short fast replaced it; true when it wrote. */
export async function saveTrackingFastRepairs(sheetId: string, model: Model): Promise<boolean> {
  const writes = trackingFastRepairs(model);
  if (!writes.length) return false;
  await batchUpdateValues(sheetId, writes);
  return true;
}

export async function saveDrinkBackfill(sheetId: string, model: Model): Promise<boolean> {
  const writes = drinkBackfill(model);
  if (!writes.length) return false;
  await ensureColumns(sheetId, model.settings.tabs.drinks, DRINK_COLUMNS.length);
  await batchUpdateValues(sheetId, writes);
  return true;
}

/** Adds the drinks from a water-app export that aren't in the drinks tab yet, and puts the tab in date order. */
export async function importDrinks(sheetId: string, model: Model, imported: ImportedDrink[]): Promise<DrinkMerge> {
  const name = await ensureDrinkTab(sheetId, model);
  const [cur] = await batchGet(sheetId, [`${tab(name)}!A1:H`]);
  const old = cur.values ?? [];
  const merged = mergeDrinks(old, imported, model.settings.drinks);
  if (!merged.added.length) return merged;
  // Columns you added yourself stay with their rows: the new drinks go below, which is just as good.
  if ((model.snapshot.drinkRows?.[0]?.length ?? 0) > DRINK_COLUMNS.length) {
    for (let i = 0; i < merged.fresh.length; i += 5000) await append(sheetId, `${tab(name)}!A:H`, merged.fresh.slice(i, i + 5000));
    return merged;
  }
  const total = merged.rows.length + 1;
  const height = Math.max(total, old.length);
  await ensureColumns(sheetId, name, DRINK_COLUMNS.length, height + 10);
  const blank = DRINK_COLUMNS.map(() => '');
  const values = [[...DRINK_COLUMNS], ...merged.rows, ...Array.from({ length: height - total }, () => blank)];
  // Written in blocks so one request stays a sensible size.
  for (let i = 0; i < values.length; i += 5000) {
    const part = values.slice(i, i + 5000);
    await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${i + 1}:H${i + part.length}`, values: part }]);
  }
  return merged;
}

// ---- supplements ----

/** A supplement tick or untick made on this device, queued until it reaches the Supplement log. */
export type SuppOp =
  | { kind: 'take'; take: Omit<SuppTake, 'row'> }
  /** Removes the log row for this date, supplement and slot ('' = every slot). */
  | { kind: 'untake'; date: IsoDate; name: string; slot: string }
  /**
   * A bottle tick: removes this date and slot's rows for every name in `clear`,
   * then writes `takes` (one row per supplement the bottle holds). An empty
   * `takes` unticks the bottle.
   */
  /**
   * Replaces a bottle tick in one slot. With `bottles`, it removes that slot's
   * rows from those bottles plus rows without a bottle for the `clear` names,
   * so takes from other bottles stay. Without it (older queued ticks), it
   * removes every row for the `clear` names and the new takes' names.
   */
  | { kind: 'takes'; date: IsoDate; slot: string; clear: string[]; bottles?: string[]; takes: Omit<SuppTake, 'row'>[] }
  /**
   * A correction from the "Last 2 days" list: the rows matching `old` (by date,
   * time, supplement, slot and bottle) are replaced by `takes`; empty `takes`
   * deletes them. `date` is the day the change is shown on; `id` keeps two
   * identical fixes (deleting both copies of a double save) apart.
   */
  | { kind: 'edit'; id: string; date: IsoDate; old: Omit<SuppTake, 'row'>[]; takes: Omit<SuppTake, 'row'>[] };

/** True when a log row is the same take as `o` (rows carry no id, so this is by content). */
export function sameRow(t: Omit<SuppTake, 'row'>, o: Omit<SuppTake, 'row'>): boolean {
  return t.date === o.date && t.time === o.time && keyOf(t.name) === keyOf(o.name) && t.slot === o.slot && keyOf(t.bottle ?? '') === keyOf(o.bottle ?? '');
}

/** The rows an 'edit' op replaces: one log row per entry of `old`, so a take logged twice can be fixed one at a time. */
function editRows(log: SuppTake[], old: Omit<SuppTake, 'row'>[]): SuppTake[] {
  const left = [...log];
  const out: SuppTake[] = [];
  for (const o of old) {
    const at = left.findIndex((t) => sameRow(t, o));
    if (at >= 0) out.push(left.splice(at, 1)[0]);
  }
  return out;
}

/** The log rows a 'takes' op replaces. */
export function takesReplaced(op: Extract<SuppOp, { kind: 'takes' }>): (t: SuppTake) => boolean {
  const names = new Set(op.clear.map(keyOf));
  if (op.bottles) {
    const bottles = new Set(op.bottles.map(keyOf));
    return (t) => t.date === op.date && t.slot === op.slot && (t.bottle ? bottles.has(keyOf(t.bottle)) : names.has(keyOf(t.name)));
  }
  for (const t of op.takes) names.add(keyOf(t.name));
  return (t) => t.date === op.date && t.slot === op.slot && names.has(keyOf(t.name));
}

const SUPP_OUTBOX_KEY = 'hd.suppOutbox';

export async function pendingSuppOps(): Promise<SuppOp[]> {
  return (await get<SuppOp[]>(SUPP_OUTBOX_KEY).catch(() => undefined)) ?? [];
}

const sameTake = (t: Pick<SuppTake, 'date' | 'name' | 'slot'>, date: IsoDate, name: string, slot: string) =>
  t.date === date && keyOf(t.name) === keyOf(name) && (slot === '' || t.slot === slot);

/** Queued ops plus the ones still on screen, each once (a tap is in both while it is sent). */
export function uniqueOps(ops: SuppOp[]): SuppOp[] {
  const seen = new Set<string>();
  return ops.filter((o) => { const k = JSON.stringify(o); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** The log with this device's queued ticks applied, so they show offline too. */
export function withPendingSupps(log: SuppTake[], ops: SuppOp[]): SuppTake[] {
  let out = [...log];
  for (const op of ops) {
    if (op.kind === 'take') {
      out = out.filter((t) => t.bottle || !sameTake(t, op.take.date, op.take.name, op.take.slot));
      out.push({ ...op.take, row: 0 });
    } else if (op.kind === 'takes') {
      const gone = takesReplaced(op);
      out = out.filter((t) => !gone(t));
      out.push(...op.takes.map((t) => ({ ...t, row: 0 })));
    } else if (op.kind === 'edit') {
      const gone = new Set(editRows(out, op.old));
      out = out.filter((t) => !gone.has(t));
      out.push(...op.takes.map((t) => ({ ...t, row: 0 })));
    } else out = out.filter((t) => !sameTake(t, op.date, op.name, op.slot));
  }
  return out;
}

async function ensureTab(sheetId: string, model: Model, name: string, header: readonly string[]): Promise<boolean> {
  if (model.snapshot.tabs.includes(name)) return false;
  const tabs = await sheetTitles(sheetId);
  if (tabs.includes(name)) return false;
  await addTab(sheetId, name);
  await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1`, values: [[...header]] }]);
  return true;
}

async function sendSuppOp(sheetId: string, model: Model, op: SuppOp): Promise<void> {
  const name = model.settings.tabs.suppLog;
  const created = await ensureTab(sheetId, model, name, SUPP_LOG_COLUMNS);
  const last = columnLetter(SUPP_LOG_COLUMNS.length - 1);
  // Logs made before bottles existed have no Bottle header yet: add it.
  const head = (model.snapshot.suppLogRows?.[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  if (!created && head.length && !head.includes('bottle')) {
    await batchUpdateValues(sheetId, [{ range: `${tab(name)}!${last}1`, values: [['Bottle']] }]);
  }
  // Read the log again just before writing: rows are found by what they hold,
  // and their row numbers must be today's, not those of the copy the app last
  // downloaded (an earlier tap may have added a row, or rows edited by hand).
  const [got] = created ? [{ values: [] as unknown[][] }] : await batchGet(sheetId, [`${tab(name)}!A1:${last}`]);
  const log = parseSuppLog(got?.values ?? []);
  if (op.kind === 'edit') {
    const old = editRows(log, op.old);
    const writes: { range: string; values: unknown[][] }[] = [];
    const appends: unknown[][] = [];
    op.takes.forEach((t, i) => {
      const row = old[i];
      if (row) writes.push({ range: `${tab(name)}!A${row.row}:${last}${row.row}`, values: [takeToRow(t)] });
      else appends.push(takeToRow(t));
    });
    for (const x of old.slice(op.takes.length)) writes.push({ range: `${tab(name)}!A${x.row}:${last}${x.row}`, values: [BLANK_LOG_ROW] });
    if (writes.length) await batchUpdateValues(sheetId, writes);
    if (appends.length) await append(sheetId, `${tab(name)}!A:${last}`, appends);
    return;
  }
  if (op.kind === 'takes') {
    const old = log.filter(takesReplaced(op));
    const writes: { range: string; values: unknown[][] }[] = [];
    const appends: unknown[][] = [];
    const free = [...old];
    for (const t of op.takes) {
      const at = free.findIndex((x) => keyOf(x.name) === keyOf(t.name));
      const row = at >= 0 ? free.splice(at, 1)[0] : undefined;
      if (row) writes.push({ range: `${tab(name)}!A${row.row}:${last}${row.row}`, values: [takeToRow(t)] });
      else appends.push(takeToRow(t));
    }
    for (const x of free) writes.push({ range: `${tab(name)}!A${x.row}:${last}${x.row}`, values: [BLANK_LOG_ROW] });
    if (writes.length) await batchUpdateValues(sheetId, writes);
    if (appends.length) await append(sheetId, `${tab(name)}!A:${last}`, appends);
    return;
  }
  if (op.kind === 'take') {
    const t = op.take;
    // A plain take replaces a plain take only: a bottle's row for the same supplement stays.
    const old = log.find((x) => !x.bottle && sameTake(x, t.date, t.name, t.slot));
    if (old) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A${old.row}:${last}${old.row}`, values: [takeToRow(t)] }]);
    else await append(sheetId, `${tab(name)}!A:${last}`, [takeToRow(t)]);
    return;
  }
  const rows = log.filter((x) => sameTake(x, op.date, op.name, op.slot));
  if (rows.length) await batchUpdateValues(sheetId, rows.map((x) => ({ range: `${tab(name)}!A${x.row}:${last}${x.row}`, values: [BLANK_LOG_ROW] })));
}

/** Saves a tick or untick to the Supplement log; queues it on this device when offline. Returns true when queued. */
export async function saveSuppOp(sheetId: string, model: Model, op: SuppOp, queueOnly = false): Promise<boolean> {
  const box = await pendingSuppOps();
  if (queueOnly || !navigator.onLine || box.length) {
    await enqueue(SUPP_OUTBOX_KEY, op);
    return true;
  }
  try {
    await sendSuppOp(sheetId, model, op);
    return false;
  } catch (e) {
    if (e instanceof TypeError) {
      await enqueue(SUPP_OUTBOX_KEY, op);
      return true;
    }
    throw e;
  }
}

/** Sends queued ticks in order; returns how many were sent. */
export async function flushSuppOps(sheetId: string, fetchModel: () => Promise<Model>): Promise<number> {
  const box = await pendingSuppOps();
  if (!box.length) return 0;
  // Each send reads the log tab itself, so one copy of the sheet serves them all.
  const model = await fetchModel();
  let sent = 0;
  for (const op of box) {
    await sendSuppOp(sheetId, model, op);
    sent++;
    await dequeue(SUPP_OUTBOX_KEY, op);
  }
  return sent;
}

export type SuppChange = Partial<Omit<SuppSetting, 'name' | 'row'>> & { name: string };

/**
 * Saves status, usual amount or pill size changes to the Supplement list tab.
 * The first save writes every supplement (with its starting status), so the tab
 * shows the whole list; later saves update rows in place or add new ones.
 */
/** Status and amount changes shown straight away, before the sheet write comes back. */
export function withSuppChanges(items: SuppItem[], changes: SuppChange[]): SuppItem[] {
  if (!changes.length) return items;
  const by = new Map<string, SuppChange>();
  for (const c of changes) by.set(keyOf(c.name), { ...by.get(keyOf(c.name)), ...c });
  return items.map((it) => {
    const c = by.get(it.key);
    if (!c) return it;
    return {
      ...it,
      status: c.status ?? it.status,
      usual: c.usual !== undefined ? c.usual : it.usual,
      unit: c.unit ?? it.unit,
      pill: c.pill !== undefined ? c.pill : it.pill,
      ...(c.timing ? parseSlots(c.timing) : {}),
    };
  });
}

/** Tracking x marks shown straight away, before the sheet write comes back. */
export function withXMarks<T extends { days: DayRow[]; byDate: Map<IsoDate, DayRow> }>(m: T, marks: { date: IsoDate; column: string; on: boolean }[]): T {
  if (!marks.length) return m;
  const byDate = new Map(m.byDate);
  for (const x of marks) {
    const d = byDate.get(x.date);
    if (d) byDate.set(x.date, { ...d, supps: { ...d.supps, [x.column]: x.on } });
  }
  return { ...m, byDate, days: m.days.map((d) => byDate.get(d.date) ?? d) };
}

export async function saveSuppSettings(sheetId: string, model: Model, changes: SuppChange[]): Promise<void> {
  const name = model.settings.tabs.suppList;
  const created = await ensureTab(sheetId, model, name, SUPP_LIST_COLUMNS);
  const last = columnLetter(SUPP_LIST_COLUMNS.length - 1);
  const today = todayIso();
  const by = new Map(changes.map((c) => [keyOf(c.name), c]));
  const list = created ? [] : model.supps.list;
  const listBy = new Map(list.map((s) => [keyOf(s.name), s]));
  const writes: { range: string; values: unknown[][] }[] = [];
  const appends: unknown[][] = [];
  const rowFor = (it: SuppItem, s: SuppSetting | undefined, c: SuppChange | undefined): Omit<SuppSetting, 'row'> => {
    const base: Omit<SuppSetting, 'row'> = s ?? { name: it.name, status: it.status, usual: it.usual, unit: it.unit, pill: it.pill, howOften: '', timing: '', changedOn: today, note: it.plan ? '' : 'Not on the plan' };
    return c ? { ...base, ...c, name: base.name, changedOn: today } : base;
  };
  for (const it of model.supps.items) {
    const s = listBy.get(it.key);
    const c = by.get(it.key);
    if (s) {
      if (c) writes.push({ range: `${tab(name)}!A${s.row}:${last}${s.row}`, values: [settingToRow(rowFor(it, s, c))] });
    } else if (c || !list.length) appends.push(settingToRow(rowFor(it, undefined, c)));
  }
  if (writes.length) await batchUpdateValues(sheetId, writes);
  if (appends.length) {
    if (!list.length) await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A2:${last}${appends.length + 1}`, values: appends }]);
    else await append(sheetId, `${tab(name)}!A:${last}`, appends);
  }
}

// ---- bottles ----

/**
 * Adds a bottle (one row per ingredient) to the Supplement bottles tab, creating
 * the tab the first time; with `old`, rewrites that bottle's rows in place,
 * adding rows for new ingredients and clearing rows no longer needed.
 */
export async function saveBottle(sheetId: string, model: Model, b: Omit<Bottle, 'id' | 'rows'>, old?: Bottle): Promise<void> {
  const name = model.settings.tabs.suppBottles;
  const created = await ensureTab(sheetId, model, name, BOTTLE_COLUMNS);
  const last = columnLetter(BOTTLE_COLUMNS.length - 1);
  // Tabs made before newer columns (Expires, Cost, Link) get the full header; columns are only ever added at the end.
  const head = (model.snapshot.bottleRows?.[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  if (!created && head.length && BOTTLE_COLUMNS.some((c) => !head.includes(c.toLowerCase()))) {
    await batchUpdateValues(sheetId, [{ range: `${tab(name)}!A1:${last}1`, values: [[...BOTTLE_COLUMNS]] }]);
  }
  const rows = bottleToRows(b);
  const at = old?.rows ?? [];
  const writes = at.map((r, i) => ({ range: `${tab(name)}!A${r}:${last}${r}`, values: [rows[i] ?? BOTTLE_COLUMNS.map(() => '')] }));
  if (writes.length) await batchUpdateValues(sheetId, writes);
  if (rows.length > at.length) await append(sheetId, `${tab(name)}!A:${last}`, rows.slice(at.length));
}

/** Marks a bottle finished (or open again with `date` null) on each of its rows. */
export async function finishBottle(sheetId: string, model: Model, b: Bottle, date: IsoDate | null): Promise<void> {
  const name = model.settings.tabs.suppBottles;
  const col = columnLetter(BOTTLE_COLUMNS.indexOf('Finished'));
  if (!b.rows.length) return;
  await batchUpdateValues(sheetId, b.rows.map((r) => ({ range: `${tab(name)}!${col}${r}`, values: [[date ?? '']] })));
}

/** Supplements you can test as habits: Tracking columns plus those that only come from a mixed bottle. */
export function suppHabitNames(model: Pick<Model, 'cols' | 'supps'>): string[] {
  const names = model.cols.supplements.map((c) => c.name);
  const have = new Set(names.map(keyOf));
  for (const it of model.supps.items) if (it.viaBottle && !have.has(it.key)) names.push(it.name);
  return names;
}
