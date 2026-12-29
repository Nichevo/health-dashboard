import { isIsoDate, serialToIso, type IsoDate } from './dates';
import { NOTICE, noticeKey } from '../calc/effect';
import { CHECK_ITEMS, DEFAULT_CHECK_ITEMS, DEFAULT_TAGS, DEFAULT_WHEN } from './checkins';
import { DEFAULT_ABV, DEFAULT_BUTTONS, DEFAULT_CAFFEINE, drinkRules, type DrinkRules } from './drinks';

// Personal settings live in a "Settings" tab in the user's own sheet, never in
// this code. Each row is: key | value | note.

export const SETTINGS_TAB = 'Settings';

export interface Settings {
  heightM?: number;
  goalKg?: number;
  goalPaceKgPerWeek: number;
  journeyStart?: IsoDate;
  ketoRestart?: IsoDate;
  walkTargetMin: number;
  stepsTarget: number;
  supplementGroup: string;
  /** Sleep, activity and heart-rate tiles compare with this period. */
  baselineStart?: IsoDate;
  baselineEnd?: IsoDate;
  /** Every keto start, oldest first, including the latest restart. */
  ketoStarts: IsoDate[];
  bpLimitSys: number;
  bpLimitDia: number;
  bpBaselineStart?: IsoDate;
  bpBaselineEnd?: IsoDate;
  bpMorningsPerWeek: number;
  /** When to measure BP, e.g. "Sunday; first full week of the month" (see calc/bp parseBpPlan). */
  bpSchedule: string;
  /** From this date supplements are ticked carefully: before it, a blank isn't read as "not taken". */
  suppCarefulFrom: IsoDate;
  fastGoalHours: number;
  /** Misses a week (Monday to Sunday) that still keep a fasting streak going. */
  fastMissesPerWeek: number;
  /** Fasts shorter than this are kept but don't count (a short one before a longer fast). */
  fastShortHours: number;
  netCarbsLimit: number;
  bigDayKcal: number;
  /** Up to 3 goal kinds, comma separated (see calc/goals). */
  goals?: string;
  sleepGoalHours: number;
  strengthDaysGoal: number;
  /** Days a week at a strength level for a good week. */
  strengthGoodDays: number;
  /** Drinks: goal, quick buttons, caffeine and alcohol per drink. */
  drinks: DrinkRules;
  /** Tab names, in case they're renamed in the sheet. */
  tabs: {
    ouraDaily: string;
    ouraWorkouts: string;
    history: string;
    roadmap: string;
    lifeEvents: string;
    fasts: string;
    sleepTimes: string;
    suppList: string;
    suppLog: string;
    suppBottles: string;
    glucose: string;
    glucoseReadings: string;
    foodDaily: string;
    foodEntries: string;
    foodFeed: string;
    foodScores: string;
    portions: string;
    drinks: string;
    plan: string;
    reviews: string;
    labs: string;
    timeSpent: string;
    moods: string;
    checkins: string;
    experiments: string;
    exerciseLevels: string;
    exerciseLog: string;
    targets: string;
    rewards: string;
  };
  /** Morning check-in items and day tags, comma separated (see data/checkins). */
  checkinItems?: string;
  checkinTags?: string;
  /** Which part of the day each check-in question is asked (see data/checkins parseWhen). */
  checkinWhen?: string;
  /** For seasons: 'south' (summer is Dec-Feb) or 'north'. */
  hemisphere: 'south' | 'north';
  /** Status page: days after which each feed counts as due (manual) or behind (automatic). */
  due: { weight: number; food: number; ketosis: number; measures: number; oura: number; drinks: number; supplements: number };
  /** Overrides for TRACKING_FIELDS: field key -> "Header" or "Group › Header". */
  columns: Record<string, string>;
  /** Everything else, kept so unknown keys survive a round trip. */
  raw: Record<string, string>;
}

export interface SettingSpec {
  key: string;
  label: string;
  note: string;
  kind: 'number' | 'date' | 'text';
  default?: string;
  section: string;
}

/** The measures whose "smallest change you'd notice" is listed in Settings (others keep their default). */
const NOTICE_SHOWN = ['sleep_hours_night', 'sleep_score_night', 'hrv_night', 'lowest_hr_night', 'awake_night', 'readiness_next', 'stress_same', 'daytime_hr_same', 'steps_same', 'weight_change_3', 'ketosis_next', 'net_carbs_same', 'kcal_same', 'fast_hours_same', 'latency_night', 'steps_next', 'bp_am_sys_next', 'glucose_avg_same', 'glucose_in_range_same'];

/** Rows the app creates in a new Settings tab. Personal values start empty. */
export const SETTING_SPECS: SettingSpec[] = [
  { section: 'Body and goal', key: 'height_m', label: 'Height (m)', note: 'Used for BMI', kind: 'number' },
  { section: 'Body and goal', key: 'goal_kg', label: 'Goal weight (kg)', note: 'Goal line and "to go" tile', kind: 'number' },
  { section: 'Body and goal', key: 'goal_pace_kg_week', label: 'Goal pace (kg/week)', note: 'Projected goal date', kind: 'number', default: '0.5' },
  { section: 'Key dates', key: 'journey_start', label: 'Journey start', note: 'First day of the current journey', kind: 'date' },
  { section: 'Key dates', key: 'keto_restart', label: 'Latest restart', note: 'Restart comparisons and tests count from here', kind: 'date' },
  { section: 'Key dates', key: 'keto_starts', label: 'Earlier keto starts', note: 'Dates separated by commas, e.g. 1/03/2020, 6/10/2025. Heart rate compares each start', kind: 'text' },
  { section: 'Key dates', key: 'baseline_start', label: 'Comparison baseline from', note: 'Sleep, activity and heart-rate tiles compare with this period', kind: 'date' },
  { section: 'Key dates', key: 'baseline_end', label: 'Comparison baseline to', note: 'Last day of the baseline period', kind: 'date' },
  { section: 'Daily targets', key: 'walk_target_min', label: 'Walking target (min/day)', note: 'Activity targets', kind: 'number', default: '45' },
  { section: 'Goals', key: 'goals', label: 'Your goals (up to 3)', note: 'Comma separated, from: weight, walking, steps, sleep, fast, strength, carbs. Shown on Today and in the Sunday review', kind: 'text', default: 'weight, walking, sleep' },
  { section: 'Goals', key: 'sleep_goal_hours', label: 'Sleep goal (hours asleep)', note: 'Sleep goal', kind: 'number', default: '7' },
  { section: 'Exercise levels', key: 'strength_good_days', label: 'Strength: days a week for a good week', note: '3 good weeks in a row steps a level up. Step, max and weights per exercise are set on the Exercise tab', kind: 'number', default: '3' },
  { section: 'Goals', key: 'strength_days_goal', label: 'Strength days a week', note: 'Strength goal', kind: 'number', default: '4' },
  { section: 'Check-in', key: 'checkin_items', label: 'Check-in items', note: `Comma separated. Known: ${CHECK_ITEMS.map((x) => x.label.replace(' (Bristol)', '')).join(', ')}. Others are asked 1-5`, kind: 'text', default: DEFAULT_CHECK_ITEMS },
  { section: 'Check-in', key: 'checkin_when', label: 'When each question is asked', note: 'Wake up, mid-morning, midday or evening (or several, joined with +), separated by semicolons. Mid-morning shows on Today from 9:00, midday from 11:00, evening from 17:00. A question moved to another part gets its own column, so earlier answers stay apart. "Allergy: off" or "Night water: off" stops that question', kind: 'text', default: DEFAULT_WHEN },
  { section: 'Check-in', key: 'checkin_tags', label: 'Day tags', note: 'Comma separated, tapped in the check-in and read as habits in Findings', kind: 'text', default: DEFAULT_TAGS },
  { section: 'Check-in', key: 'hemisphere', label: 'Hemisphere (north or south)', note: 'Which months count as summer and winter on the Patterns page', kind: 'text', default: 'south' },
  { section: 'Daily targets', key: 'steps_target', label: 'Steps target (per day)', note: 'Activity targets', kind: 'number', default: '8000' },
  { section: 'Blood pressure', key: 'bp_limit_sys', label: 'Home limit, top number', note: 'Readings at or above this are flagged', kind: 'number', default: '135' },
  { section: 'Blood pressure', key: 'bp_limit_dia', label: 'Home limit, bottom number', note: 'Readings at or above this are flagged', kind: 'number', default: '85' },
  { section: 'Blood pressure', key: 'bp_baseline_start', label: 'Baseline week from', note: 'First day of the BP baseline', kind: 'date' },
  { section: 'Blood pressure', key: 'bp_baseline_end', label: 'Baseline week to', note: 'Last day of the BP baseline', kind: 'date' },
  { section: 'Blood pressure', key: 'bp_schedule', label: 'When to measure', note: 'Weekdays and/or "first full week of the month" (every morning that Monday to Sunday), separated by semicolons. Or "3 a week" for any 3 mornings', kind: 'text', default: 'Sunday; first full week of the month' },
  { section: 'Status reminders', key: 'due_weight_days', label: 'Weigh-in every (days)', note: 'Status shows it as due after this many days', kind: 'number', default: '1' },
  { section: 'Food', key: 'fast_short_hours', label: 'Short fast: under (hours)', note: 'A fast ended before this is kept as a short fast but not counted in daily hours, streaks, averages or Tracking', kind: 'number', default: '6' },
  { section: 'Status reminders', key: 'due_ketosis_days', label: 'Ketosis reading every (days)', note: 'Status shows it as due after this many days', kind: 'number', default: '2' },
  { section: 'Status reminders', key: 'due_measures_days', label: 'Body measures every (days)', note: 'Body fat and other scale measures', kind: 'number', default: '31' },
  { section: 'Status reminders', key: 'due_food_days', label: 'Food data behind after (days)', note: 'Calories come in automatically; flagged once this far behind', kind: 'number', default: '2' },
  { section: 'Status reminders', key: 'due_oura_days', label: 'Oura data behind after (days)', note: 'Flagged once the Oura tabs are this far behind', kind: 'number', default: '2' },
  { section: 'Status reminders', key: 'due_drinks_days', label: 'Drinks data behind after (days)', note: 'Flagged once no drinks are logged for this many days', kind: 'number', default: '2' },
  { section: 'Status reminders', key: 'due_supplements_days', label: 'Supplements marked every (days)', note: 'Status shows it as due after this many days with nothing marked', kind: 'number', default: '2' },
  { section: 'Drinks', key: 'drink_goal_l', label: 'Daily drinks goal (litres)', note: 'Track and Today show how far along you are', kind: 'number', default: '3.3' },
  { section: 'Drinks', key: 'drink_buttons', label: 'Quick buttons', note: 'Comma separated, drink and ml, e.g. Water 300, Coffee 500. Up to 6', kind: 'text', default: DEFAULT_BUTTONS },
  { section: 'Drinks', key: 'coffee_cutoff', label: 'Last coffee by (HH:MM)', note: 'Today reminds you from 2 hours before', kind: 'text', default: '15:00' },
  { section: 'Drinks', key: 'caffeine_bedtime', label: 'Usual bedtime (HH:MM)', note: 'For caffeine still active at bedtime', kind: 'text', default: '22:30' },
  { section: 'Drinks', key: 'drink_caffeine', label: 'Caffeine, mg per 100 ml', note: 'Comma separated, drink and mg. Brewed coffee is about 40, instant about 25', kind: 'text', default: DEFAULT_CAFFEINE },
  { section: 'Drinks', key: 'drink_abv', label: 'Alcohol, % by volume', note: 'Comma separated, drink and %. Standard drinks are worked out from this (10 g of alcohol each)', kind: 'text', default: DEFAULT_ABV },
  { section: 'Phone reminders', key: 'remind_fast', label: 'Fast target reached', note: 'Android app: on or off. Goes off once per fast', kind: 'text', default: 'on' },
  { section: 'Phone reminders', key: 'remind_supps', label: 'Supplements due at', note: 'Android app: times, e.g. on 08:30, 18:00. Start with off to turn it off. Skipped if supplements were ticked in the 3 hours before', kind: 'text', default: 'on 08:30, 18:00' },
  { section: 'Phone reminders', key: 'remind_water', label: 'Water pace checks at', note: 'Android app: only goes off when a glass or more behind your usual pace', kind: 'text', default: 'on 11:00, 15:00, 19:00' },
  { section: 'Phone reminders', key: 'remind_bed', label: 'Bedtime reminder', note: 'Android app: e.g. on 21:30, or off', kind: 'text', default: 'off 21:30' },
  { section: 'Phone reminders', key: 'quiet_hours', label: 'Quiet hours', note: 'Android app: no reminders between these times, e.g. on 22:00-07:00', kind: 'text', default: 'on 22:00-07:00' },
  { section: 'Food', key: 'fast_goal_hours', label: 'Fasting goal (hours)', note: 'Fast tab, Fasting page and Today', kind: 'number', default: '18' },
  { section: 'Food', key: 'fast_streak_misses', label: 'Fasting streak: misses allowed a week', note: 'A streak keeps going through this many short days a week (Monday to Sunday)', kind: 'number', default: '1' },
  { section: 'Food', key: 'net_carbs_limit', label: 'Net carbs line (g/day)', note: 'Dashed line on the Food page', kind: 'number', default: '50' },
  { section: 'Food', key: 'big_day_kcal', label: 'Big day (kcal from container foods)', note: 'Portions page', kind: 'number', default: '600' },
  ...NOTICE_SHOWN.map((id): SettingSpec => ({ section: "Tests: smallest change you'd notice", key: noticeKey(id), label: `${NOTICE[id].label}${NOTICE[id].unit ? ` (${NOTICE[id].unit})` : ''}`, note: 'Findings and tests say how sure a gap is at least this big', kind: 'number', default: String(NOTICE[id].value) })),
  { section: 'Tests', key: 'supp_careful_from', label: 'Supplements logged carefully from', note: 'Before this date a supplement left blank counts as "don\'t know" in Findings, not "not taken", because ticking was patchier then. Ticks before it still count as taken', kind: 'date', default: '2026-11-19' },
  { section: 'Sheet layout', key: 'supplement_group', label: 'Supplement group label', note: 'Row-1 label over the supplement columns in Tracking', kind: 'text', default: 'Vits' },
];

/** Parses a comma- or semicolon-separated list of dates, oldest first. */
export function parseDateList(v: string | undefined): IsoDate[] {
  if (!v) return [];
  const out = v.split(/[,;]/).map((s) => date(s)).filter((d): d is IsoDate => !!d);
  return [...new Set(out)].sort();
}

function num(v: string | undefined): number | undefined {
  if (v == null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function pos(v: string | undefined): number | undefined {
  const n = num(v);
  return n != null && n > 0 ? n : undefined;
}

/** Reads a date setting however the sheet holds it: ISO text, a date cell, or d/m/yyyy. */
export function date(v: string | undefined): IsoDate | undefined {
  if (!v) return undefined;
  const t = v.trim();
  if (isIsoDate(t)) return t;
  if (/^\d+(\.\d+)?$/.test(t)) return serialToIso(Number(t)); // a date cell read unformatted
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // d/m/yyyy
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

export function parseSettings(rows: unknown[][]): Settings {
  const raw: Record<string, string> = {};
  for (const r of rows) {
    const key = String(r?.[0] ?? '').trim();
    if (!key || key.toLowerCase() === 'key') continue;
    raw[key] = String(r?.[1] ?? '').trim();
  }
  const columns: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (k.startsWith('column.') && v) columns[k.slice(7)] = v;
  return {
    heightM: num(raw.height_m),
    goalKg: num(raw.goal_kg),
    goalPaceKgPerWeek: num(raw.goal_pace_kg_week) ?? 0.5,
    journeyStart: date(raw.journey_start),
    ketoRestart: date(raw.keto_restart),
    walkTargetMin: num(raw.walk_target_min) ?? 45,
    stepsTarget: num(raw.steps_target) ?? 8000,
    supplementGroup: raw.supplement_group || 'Vits',
    suppCarefulFrom: date(raw.supp_careful_from) ?? '2026-11-19',
    baselineStart: date(raw.baseline_start),
    baselineEnd: date(raw.baseline_end),
    ketoStarts: [...new Set([...parseDateList(raw.keto_starts), ...(date(raw.keto_restart) ? [date(raw.keto_restart)!] : [])])].sort(),
    bpLimitSys: num(raw.bp_limit_sys) ?? 135,
    bpLimitDia: num(raw.bp_limit_dia) ?? 85,
    bpBaselineStart: date(raw.bp_baseline_start),
    bpBaselineEnd: date(raw.bp_baseline_end),
    bpMorningsPerWeek: num(raw.bp_mornings_per_week) ?? 3,
    bpSchedule: raw.bp_schedule || 'Sunday; first full week of the month',
    fastGoalHours: pos(raw.fast_goal_hours) ?? 18,
    fastMissesPerWeek: Math.max(0, Math.floor(num(raw.fast_streak_misses) ?? 1)),
    fastShortHours: Math.max(0, num(raw.fast_short_hours) ?? 6),
    netCarbsLimit: pos(raw.net_carbs_limit) ?? 50,
    bigDayKcal: pos(raw.big_day_kcal) ?? 600,
    goals: raw.goals || undefined,
    sleepGoalHours: pos(raw.sleep_goal_hours) ?? 7,
    strengthDaysGoal: pos(raw.strength_days_goal) ?? 4,
    drinks: drinkRules(raw),
    strengthGoodDays: Math.min(7, Math.max(1, Math.round(pos(raw.strength_good_days) ?? 3))),
    tabs: {
      ouraDaily: raw['tab.oura_daily'] || 'Oura Daily',
      ouraWorkouts: raw['tab.oura_workouts'] || 'Oura Workouts',
      history: raw['tab.history'] || 'History',
      roadmap: raw['tab.roadmap'] || 'Roadmap',
      lifeEvents: raw['tab.life_events'] || 'Life events',
      fasts: raw['tab.fasts'] || 'Fasts',
      sleepTimes: raw['tab.sleep_times'] || 'Sleep times',
      suppList: raw['tab.supplement_list'] || 'Supplement list',
      suppLog: raw['tab.supplement_log'] || 'Supplement log',
      suppBottles: raw['tab.supplement_bottles'] || 'Supplement bottles',
      glucose: raw['tab.glucose'] || 'Ottai Glucose',
      glucoseReadings: raw['tab.glucose_readings'] || 'Glucose readings',
      foodDaily: raw['tab.fatsecret_daily'] || 'FatSecret Daily',
      foodEntries: raw['tab.fatsecret_entries'] || 'FatSecret Entries',
      foodFeed: raw['tab.food_feed'] || 'Dashboard feed',
      foodScores: raw['tab.food_scores'] || 'Food scores',
      portions: raw['tab.portions'] || 'Portion feed',
      drinks: raw['tab.drinks'] || 'My Water',
      plan: raw['tab.plan'] || 'Plan',
      reviews: raw['tab.reviews'] || 'Reviews',
      labs: raw['tab.labs'] || 'Labs',
      timeSpent: raw['tab.time_spent'] || 'Time spent',
      moods: raw['tab.lifehelper_mood'] || 'LifeHelper mood',
      checkins: raw['tab.checkins'] || 'Check-ins',
      experiments: raw['tab.experiments'] || 'Experiments',
      exerciseLevels: raw['tab.exercise_levels'] || 'Exercise levels',
      exerciseLog: raw['tab.exercise_log'] || 'Exercise log',
      targets: raw['tab.targets'] || 'Targets',
      rewards: raw['tab.rewards'] || 'Reward Centre',
    },
    checkinItems: raw.checkin_items || undefined,
    checkinTags: raw.checkin_tags || undefined,
    checkinWhen: raw.checkin_when || undefined,
    hemisphere: /^n/i.test(raw.hemisphere ?? '') ? 'north' : 'south',
    due: {
      weight: pos(raw.due_weight_days) ?? 1,
      food: pos(raw.due_food_days) ?? 2,
      ketosis: pos(raw.due_ketosis_days) ?? 2,
      measures: pos(raw.due_measures_days) ?? 31,
      oura: pos(raw.due_oura_days) ?? 2,
      drinks: pos(raw.due_drinks_days) ?? 2,
      supplements: pos(raw.due_supplements_days) ?? 2,
    },
    columns,
    raw,
  };
}

export function defaultSettingsRows(): string[][] {
  return [['key', 'value', 'note'], ...SETTING_SPECS.map((s) => [s.key, s.default ?? '', s.note])];
}
