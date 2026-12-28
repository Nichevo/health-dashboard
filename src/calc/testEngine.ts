import { MOOD_FIELD } from '../data/moods';
import { TIME_FIELD } from '../data/timeSpent';
import { addDays, todayIso, type IsoDate } from '../data/dates';
import { DEFAULT_EXERCISES, TRACKING_FIELDS } from '../data/fields';
import { didStrength, type DayRow } from '../data/tracking';
import type { Rule, TestDef } from '../data/tests';
import { mean, stdev } from './stats';
import { inflation } from './effect';
import { CHECK_ITEMS } from '../data/checkins';

// Evaluates "compare" self-tests: test days vs comparison days on one outcome.
// Sources and outcomes are addressed by id so the Tests tab stays plain text:
//   field:<key>  a Tracking field (weight, ketosis, fastHours...)
//   supp:<name>  a supplement column (marked = taken)
//   ex:<key>     a strength exercise's Actual column

export interface OutcomeDef {
  id: string;
  label: string;
  better: 'higher' | 'lower';
  /** Value for a test day, or null when not yet available. */
  value: (byDate: Map<IsoDate, DayRow>, date: IsoDate) => number | null;
  unit?: string;
}

const numAt = (byDate: Map<IsoDate, DayRow>, date: IsoDate, key: string): number | null => {
  const v = byDate.get(date)?.f[key];
  return typeof v === 'number' ? v : null;
};

const change = (key: string, days: number) => (b: Map<IsoDate, DayRow>, d: IsoDate) => {
  const a = numAt(b, d, key);
  const z = numAt(b, addDays(d, days), key);
  return a != null && z != null ? z - a : null;
};

export const MOOD_OUTCOME = 'lifehelper_mood_same';

export const OUTCOMES: OutcomeDef[] = [
  { id: 'weight_change_next', label: 'Weight change to next morning', better: 'lower', unit: 'kg', value: change('weight', 1) },
  { id: 'weight_change_3', label: 'Weight change to 3 mornings later', better: 'lower', unit: 'kg', value: change('weight', 3) },
  { id: 'ketosis_next', label: 'Ketosis next morning', better: 'higher', value: (b, d) => numAt(b, addDays(d, 1), 'ketosis') },
  { id: 'ketosis_2', label: 'Ketosis 2 mornings later', better: 'higher', value: (b, d) => numAt(b, addDays(d, 2), 'ketosis') },
  { id: 'ketosis_ppm_next', label: 'Ketosis ppm next morning', better: 'higher', unit: 'ppm', value: (b, d) => numAt(b, addDays(d, 1), 'ketosisPpm') },
  { id: 'ketosis_same', label: 'Ketosis that day', better: 'higher', value: (b, d) => numAt(b, d, 'ketosis') },
  { id: 'calories_same', label: 'Calories that day', better: 'lower', unit: 'kcal', value: (b, d) => numAt(b, d, 'calories') },
  { id: 'bp_am_sys_next', label: 'Morning systolic next day', better: 'lower', value: (b, d) => numAt(b, addDays(d, 1), 'bpAmSys') },
  { id: 'fast_hours_same', label: 'Fast length that day', better: 'higher', unit: 'h', value: (b, d) => numAt(b, d, 'fast.hours') },
  // From the Oura tabs (merged into each day as oura.*). Oura dates a night by
  // the morning it ends, so "that night" is the next date's row.
  { id: 'sleep_score_night', label: 'Sleep score that night', better: 'higher', value: (b, d) => numAt(b, addDays(d, 1), 'oura.sleepScore') },
  { id: 'sleep_hours_night', label: 'Hours asleep that night', better: 'higher', unit: 'h', value: (b, d) => numAt(b, addDays(d, 1), 'oura.sleepHours') },
  { id: 'hrv_night', label: 'HRV that night', better: 'higher', unit: 'ms', value: (b, d) => numAt(b, addDays(d, 1), 'oura.hrv') },
  { id: 'lowest_hr_night', label: 'Lowest heart rate that night', better: 'lower', unit: 'bpm', value: (b, d) => numAt(b, addDays(d, 1), 'oura.lowestHr') },
  { id: 'awake_night', label: 'Minutes awake that night', better: 'lower', unit: 'min', value: (b, d) => numAt(b, addDays(d, 1), 'oura.awakeMin') },
  { id: 'latency_night', label: 'Time to fall asleep that night', better: 'lower', unit: 'min', value: (b, d) => numAt(b, addDays(d, 1), 'oura.latencyMin') },
  { id: 'readiness_next', label: 'Readiness next morning', better: 'higher', value: (b, d) => numAt(b, addDays(d, 1), 'oura.readiness') },
  { id: 'stress_same', label: 'High-stress minutes that day', better: 'lower', unit: 'min', value: (b, d) => numAt(b, d, 'oura.stressMin') },
  { id: 'daytime_hr_same', label: 'Daytime heart rate that day', better: 'lower', unit: 'bpm', value: (b, d) => numAt(b, d, 'oura.daytimeHr') },
  { id: 'steps_same', label: 'Steps that day', better: 'higher', value: (b, d) => numAt(b, d, 'oura.steps') },
  { id: 'steps_next', label: 'Steps next day', better: 'higher', value: (b, d) => numAt(b, addDays(d, 1), 'oura.steps') },
  { id: 'walk_same', label: 'Walking minutes that day', better: 'higher', unit: 'min', value: (b, d) => numAt(b, d, 'oura.walkMin') },
  // From the food tabs (merged into each day as food.* and drink.*).
  { id: 'net_carbs_same', label: 'Net carbs that day', better: 'lower', unit: 'g', value: (b, d) => numAt(b, d, 'food.netCarbs') },
  { id: 'caffeine_same', label: 'Caffeine that day', better: 'lower', unit: 'mg', value: (b, d) => numAt(b, d, 'drink.caffeineMg') },
  { id: 'caffeine_next', label: 'Caffeine next day', better: 'lower', unit: 'mg', value: (b, d) => numAt(b, addDays(d, 1), 'drink.caffeineMg') },
  { id: 'caffeine_bed_same', label: 'Caffeine still active at bedtime', better: 'lower', unit: 'mg', value: (b, d) => numAt(b, d, 'drink.caffeineBed') },
  { id: 'alcohol_same', label: 'Alcohol that day (standard drinks)', better: 'lower', value: (b, d) => numAt(b, d, 'drink.alcohol') },
  { id: 'histamine_same', label: 'Histamine points that day', better: 'lower', value: (b, d) => numAt(b, d, 'histamine') },
  { id: 'fodmap_same', label: 'FODMAP points that day', better: 'lower', value: (b, d) => numAt(b, d, 'fodmap') },
  { id: 'kcal_same', label: 'Calories that day (FatSecret)', better: 'lower', unit: 'kcal', value: (b, d) => numAt(b, d, 'food.kcal') },
  { id: 'container_kcal_same', label: 'Container-food calories that day', better: 'lower', unit: 'kcal', value: (b, d) => numAt(b, d, 'food.containerKcal') },
  // From the Ottai Glucose tab (glucose.*). Day figures are Full days only.
  { id: 'glucose_avg_same', label: 'Average glucose that day', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.avg') },
  { id: 'glucose_high_same', label: 'Highest glucose that day', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.high') },
  { id: 'glucose_low_same', label: 'Lowest glucose that day', better: 'higher', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.low') },
  { id: 'glucose_in_range_same', label: 'Time in range (3.9–7.8) that day', better: 'higher', unit: '%', value: (b, d) => numAt(b, d, 'glucose.inRange') },
  { id: 'glucose_breakfast_rise', label: 'Glucose rise after breakfast', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.breakfastRise') },
  { id: 'glucose_lunch_rise', label: 'Glucose rise after lunch', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.lunchRise') },
  { id: 'glucose_dinner_rise', label: 'Glucose rise after dinner', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.dinnerRise') },
  { id: 'glucose_snack_rise', label: 'Glucose rise after a snack', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.snackRise') },
  { id: 'glucose_lunch_peak', label: 'Glucose peak after lunch', better: 'lower', unit: 'mmol/L', value: (b, d) => numAt(b, d, 'glucose.lunchPeak') },
  // From the check-ins (checkFor.*): each answer sits on the day it is about. A morning
  // answer is about the day and night before, a midday or evening one about that day.
  ...CHECK_ITEMS.map((it): OutcomeDef => it.key === 'stool'
    ? { id: 'check_stool_next', label: 'Stool, how far from type 4 (check-in for that day)', better: 'lower', value: (b, d) => numAt(b, d, 'checkFor.stoolOff') }
    : { id: `check_${it.key}_next`, label: `${it.label} (check-in for that day)`, better: it.better === 'lower' ? 'lower' : 'higher', value: (b, d) => numAt(b, d, `checkFor.${it.key}`) }),
  // From LifeHelper, on the day itself. The check-ins here ask about mood too: that's check_mood_next.
  { id: MOOD_OUTCOME, label: 'Mood that day (LifeHelper)', better: 'higher', value: (b, d) => numAt(b, d, MOOD_FIELD) },
];

/** Check-in outcomes, read against habits like the other daily outcomes. */
export const CHECK_OUTCOMES = CHECK_ITEMS.map((it) => `check_${it.key}_next`);

/** Outcomes that only make sense on CGM days; left out of side effects unless the test is about glucose. */
export const GLUCOSE_OUTCOMES = new Set(OUTCOMES.filter((o) => o.id.startsWith('glucose_')).map((o) => o.id));

/** Outcomes still to come in later phases; listed so tests can be planned now. */
export const COMING_OUTCOMES: string[] = [];

/** Oura values merged into each Tracking day, usable as test sources too. */
export const OURA_SOURCES: { key: string; label: string }[] = [
  { key: 'oura.walkMin', label: 'Walking minutes (Oura)' },
  { key: 'oura.steps', label: 'Steps (Oura)' },
  { key: 'oura.eveningWalk', label: 'Evening walk from 17:00 (Oura)' },
  { key: 'oura.sleepScore', label: 'Sleep score, night before (Oura)' },
  { key: 'oura.stressMin', label: 'High-stress minutes (Oura)' },
  { key: 'oura.doze', label: 'Evening doze before that night (Oura)' },
  { key: 'oura.wakeOffMin', label: 'Wake time, minutes off your usual (Oura)' },
  { key: 'oura.tempDev', label: 'Skin temperature vs normal, °C (Oura)' },
  { key: 'oura.bedEve', label: 'Bedtime that evening, minutes after noon (Oura)' },
];

/** Food and drink values merged into each Tracking day, usable as test sources. */
export const FOOD_SOURCES: { key: string; label: string; kind: 'flag' | 'number' | 'time' }[] = [
  { key: 'food.netCarbs', label: 'Net carbs (FatSecret)', kind: 'number' },
  { key: 'food.containerKcal', label: 'Container-food calories', kind: 'number' },
  { key: 'food.bigDay', label: 'Big container day', kind: 'flag' },
  { key: 'drink.coffeeMl', label: 'Coffee ml (My Water)', kind: 'number' },
  { key: 'drink.lateMl', label: 'Drinks after 8 pm, ml (My Water)', kind: 'number' },
  { key: 'drink.lastCoffee', label: 'Last coffee time (My Water)', kind: 'time' },
  { key: 'drink.lateTeaMl', label: 'Tea from 7 pm, ml (My Water)', kind: 'number' },
  { key: 'drink.caffeineMg', label: 'Caffeine, mg (drinks)', kind: 'number' },
  { key: 'drink.caffeineBed', label: 'Caffeine still active at bedtime, mg', kind: 'number' },
  { key: 'drink.alcohol', label: 'Alcohol, standard drinks', kind: 'number' },
  { key: 'drink.alcoholDay', label: 'Alcohol day', kind: 'flag' },
  { key: 'drink.goal', label: 'Reached drinks goal', kind: 'flag' },
  { key: 'food.wentBack', label: 'Went back for a second serving', kind: 'flag' },
  { key: 'food.overUsual', label: 'A portion over 1.5× usual', kind: 'flag' },
  { key: 'food.creamKcal', label: 'Cream coffee kcal', kind: 'number' },
  { key: 'fast.hours', label: 'Fast hours', kind: 'number' },
  { key: 'day.biteToBed', label: 'Last bite to bed, hours', kind: 'number' },
  { key: 'day.eatHours', label: 'Eating window, hours (first to last meal)', kind: 'number' },
  { key: 'day.bedToLights', label: 'In bed before lights out, minutes', kind: 'number' },
  { key: 'glucose.avg', label: 'Average glucose (CGM)', kind: 'number' },
  { key: 'glucose.high', label: 'Highest glucose (CGM)', kind: 'number' },
];

export interface SourceOption {
  id: string;
  label: string;
  kind: 'flag' | 'number' | 'time';
}

/** What a group of time is called: `time.Work` as "Time spent on Work, minutes". */
export const timeLabel = (group: string) => `Time spent on ${group}, minutes`;

export function sourceOptions(supplements: string[], tags: string[] = [], timeGroups: string[] = []): SourceOption[] {
  return [
    ...supplements.map((s) => ({ id: `supp:${s}`, label: s, kind: 'flag' as const })),
    ...tags.map((t) => ({ id: `field:tag.${t.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`, label: `Day tag: ${t}`, kind: 'flag' as const })),
    { id: 'ex:any', label: 'Any strength exercise done', kind: 'flag' as const },
    ...DEFAULT_EXERCISES.map((e) => ({ id: `ex:${e.key}`, label: `${e.label} done`, kind: 'flag' as const })),
    { id: 'dow:weekend', label: 'Weekend (Saturday or Sunday)', kind: 'flag' as const },
    ...TRACKING_FIELDS.filter((f) => f.kind !== 'text').map((f) => ({ id: `field:${f.key}`, label: f.label, kind: f.kind === 'time' ? ('time' as const) : ('number' as const) })),
    ...OURA_SOURCES.map((o) => ({ id: `field:${o.key}`, label: o.label, kind: o.key === 'oura.eveningWalk' || o.key === 'oura.doze' ? ('flag' as const) : ('number' as const) })),
    ...FOOD_SOURCES.map((o) => ({ id: `field:${o.key}`, label: o.label, kind: o.kind })),
    ...timeGroups.map((g) => ({ id: `field:${TIME_FIELD}${g}`, label: timeLabel(g), kind: 'number' as const })),
  ];
}

const toMinutes = (t: string) => {
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const ABSENT_IS_NO = new Set(['oura.eveningWalk']);

/** "2026-11-15, 2026-11-17" → ISO dates. */
export const dateList = (v: string): IsoDate[] => v.split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));

/**
 * Comparison days limited to a date range, from the compare column:
 * "from 2026-05-27 to 2026-06-09". Only the comparison side is limited, so
 * a test day can be set against an earlier stretch (e.g. a past sensor).
 */
export function compareDates(compare: string): { from: IsoDate; to: IsoDate } | null {
  const m = compare.trim().toLowerCase().match(/^from\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})$/);
  return m ? { from: m[1], to: m[2] } : null;
}

/**
 * A comparison limit from the Tests tab's compare column, e.g. "below 100":
 * days outside it are left out on both sides.
 */
export function compareFilter(compare: string): { rule: Rule; value: string } | null {
  const m = compare.trim().toLowerCase().match(/^(below|at_least|at least|before|after)\s+(\S+)$/);
  if (!m) return null;
  const rule = ({ below: 'below', at_least: 'at_least', 'at least': 'at_least', before: 'before_time', after: 'after_time' } as const)[m[1] as 'below'];
  return { rule, value: m[2] };
}

/** What's wrong with a rule's value, or null. An empty value would read as 0 and match every day. */
export function valueProblem(rule: Rule | '', value: string): string | null {
  if (rule === 'at_least' || rule === 'below') return value.trim() !== '' && Number.isFinite(Number(value)) ? null : 'Enter a number for the rule.';
  if (rule === 'before_time' || rule === 'after_time') return toMinutes(value) != null ? null : 'Enter the time as HH:MM, e.g. 19:00.';
  return null;
}

/** Is `day` a test day? null = can't tell (no data for the source that day). */
export function matches(day: DayRow | undefined, source: string, rule: Rule | '', value: string): boolean | null {
  if (!day) return null;
  const [kind, key] = [source.slice(0, source.indexOf(':')), source.slice(source.indexOf(':') + 1)];
  if (kind === 'supp') return day.supps[key] ?? null;
  if (kind === 'ex') return key === 'any' ? didStrength(day) : (day.ex[key]?.actual ?? 0) > 0;
  // Day of the week: "dow:weekend" is Saturday and Sunday.
  if (kind === 'dow') return key === 'weekend' ? [0, 6].includes(new Date(`${day.date}T12:00:00Z`).getUTCDay()) : null;
  // Planned days: "days:<what>" with rule on_dates and a list of dates.
  if (kind === 'days') return dateList(value).includes(day.date);
  const v = day.f[key];
  // Most missing values mean "no data that day"; an evening walk is the exception.
  if (v == null) return rule === 'marked' && ABSENT_IS_NO.has(key) ? false : null;
  switch (rule) {
    case 'marked': return v !== 0;
    case 'at_least': return typeof v === 'number' && v >= Number(value);
    case 'below': return typeof v === 'number' && v < Number(value);
    case 'before_time':
    case 'after_time': {
      const a = typeof v === 'string' ? toMinutes(v) : null;
      const b = toMinutes(value);
      if (a == null || b == null) return null;
      return rule === 'before_time' ? a < b : a > b;
    }
    default: return null;
  }
}

export type Verdict = 'not_started' | 'collecting' | 'early' | 'clear' | 'leaning' | 'none';

export interface Result {
  test: number[];
  comparison: number[];
  testMean: number | null;
  compMean: number | null;
  gap: number | null; // test minus comparison
  se: number | null;
  z: number | null;
  verdict: Verdict;
  /** Which side looks better: 'test', 'comparison' or null. */
  better: 'test' | 'comparison' | null;
  /** Running gap as days were added (for "how the answer firmed up"). */
  running: { date: IsoDate; gap: number; lo: number; hi: number }[];
  /** A short planned test, read by whether the two sides overlap. */
  small?: boolean;
  /** How many of the other days come from before the test started. */
  before?: number;
  /** How many of the other days come from after the test ended. */
  after?: number;
  /** How much wider similar days made the uncertainty (1 = not at all), and the separate days the data is worth. */
  inflation: number;
  worth: number;
}

function stats(test: number[], comp: number[]) {
  const tm = mean(test);
  const cm = mean(comp);
  const gap = tm != null && cm != null ? tm - cm : null;
  const ts = stdev(test);
  const cs = stdev(comp);
  const se = ts != null && cs != null ? Math.sqrt((ts * ts) / test.length + (cs * cs) / comp.length) : null;
  return { tm, cm, gap, se, z: gap != null && se ? gap / se : null };
}

export function evaluate(t: Pick<TestDef, 'testSource' | 'testRule' | 'testValue' | 'outcome' | 'start' | 'end' | 'daysEachSide' | 'better'> & { compare?: string }, byDate: Map<IsoDate, DayRow>, today = todayIso(), opts: { after?: boolean; running?: boolean } = {}): Result {
  const outcome = OUTCOMES.find((o) => o.id === t.outcome);
  const empty: Result = { test: [], comparison: [], testMean: null, compMean: null, gap: null, se: null, z: null, verdict: 'not_started', better: null, running: [], inflation: 1, worth: 0 };
  if (!outcome || !t.start || t.start > today) return empty;
  const end = t.end && t.end < today ? t.end : today;
  const test: number[] = [];
  const comp: number[] = [];
  const running: Result['running'] = [];
  // In date order, so the echo from day to day can be measured.
  const ordM: (boolean | null)[] = [];
  const ordV: (number | null)[] = [];
  const limit = compareFilter(t.compare ?? '');
  const range = compareDates(t.compare ?? '');
  for (let d = t.start; d <= end; d = addDays(d, 1)) {
    const m = matches(byDate.get(d), t.testSource, t.testRule, t.testValue);
    if (m == null) continue;
    if (limit && matches(byDate.get(d), t.testSource, limit.rule, limit.value) !== true) continue;
    if (!m && range && (d < range.from || d > range.to)) continue;
    const v = outcome.value(byDate, d);
    ordM.push(m);
    ordV.push(v);
    if (v == null) continue;
    (m ? test : comp).push(v);
    if (opts.running !== false && test.length >= 3 && comp.length >= 3) {
      const s = stats(test, comp);
      if (s.gap != null && s.se != null) running.push({ date: d, gap: s.gap, lo: s.gap - 2 * s.se, hi: s.gap + 2 * s.se });
    }
  }
  // A block test (say, electrolytes every day for a week) leaves almost no
  // "other days" inside its own dates, so borrow non-test days from just
  // before it started, up to 28 days back, then just after it ended, until
  // there are enough.
  const need0 = t.daysEachSide || 7;
  let before = 0;
  if (!range && !limit && comp.length < need0) {
    for (let k = 1; k <= 28 && comp.length < need0; k++) {
      const d = addDays(t.start, -k);
      const m = matches(byDate.get(d), t.testSource, t.testRule, t.testValue);
      if (m !== false) continue;
      const v = outcome.value(byDate, d);
      if (v == null) continue;
      comp.push(v);
      before++;
    }
  }
  // Still short and the test has ended: the days just after it count too.
  let after = 0;
  if (opts.after !== false && !range && !limit && comp.length < need0 && t.end && t.end < today) {
    for (let k = 1; k <= 28 && comp.length < need0; k++) {
      const d = addDays(t.end, k);
      if (d >= today) break;
      const m = matches(byDate.get(d), t.testSource, t.testRule, t.testValue);
      if (m !== false) continue;
      const v = outcome.value(byDate, d);
      if (v == null) continue;
      comp.push(v);
      after++;
    }
  }
  // Similar days count less: a block of test days next to a block of other days says less than days mixed at random.
  const infl = inflation(ordM, ordV);
  const s0 = stats(test, comp);
  const s = { ...s0, se: s0.se != null ? s0.se * Math.sqrt(infl) : null, z: s0.z != null ? s0.z / Math.sqrt(infl) : null };
  const worth = Math.round((test.length + comp.length) / infl);
  const want = t.better || outcome.better;
  let verdict: Verdict = test.length || comp.length ? 'collecting' : 'not_started';
  let better: Result['better'] = null;
  if (test.length >= 3 && comp.length >= 3) verdict = 'early';
  const need = t.daysEachSide || 7;
  // A short planned test (3 days or fewer a side) can't use the usual
  // uncertainty, so it only leans when every test day beats every other day.
  if (need <= 3 && test.length >= need && comp.length >= need) {
    const hi = (xs: number[]) => Math.max(...xs);
    const lo = (xs: number[]) => Math.min(...xs);
    const testHigher = lo(test) > hi(comp);
    const testLower = hi(test) < lo(comp);
    verdict = testHigher || testLower ? 'leaning' : 'none';
    if (verdict === 'leaning') better = testHigher === (want === 'higher') ? 'test' : 'comparison';
    return { test, comparison: comp, testMean: s.tm, compMean: s.cm, gap: s.gap, se: s.se, z: s.z, verdict, better, running, small: true, before, after, inflation: infl, worth };
  }
  if (test.length >= need && comp.length >= need && s.z != null) {
    const az = Math.abs(s.z);
    verdict = az >= 2 ? 'clear' : az >= 1 ? 'leaning' : 'none';
    if (verdict !== 'none' && s.gap != null) better = (s.gap > 0) === (want === 'higher') ? 'test' : 'comparison';
  }
  return { test, comparison: comp, testMean: s.tm, compMean: s.cm, gap: s.gap, se: s.se, z: s.z, verdict, better, running, before, after, inflation: infl, worth };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  not_started: 'Not started',
  collecting: 'Collecting',
  early: 'Early read',
  clear: 'Clear',
  leaning: 'Leaning',
  none: 'No clear difference',
};
