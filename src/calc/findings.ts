import { addDays, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { TIME_FIELD } from '../data/timeSpent';
import { isArchived, type Rule, type TestDef } from '../data/tests';
import { FINDING_METHOD, type FindingGroup, type FindingRecord } from '../data/findings';
import type { LifeEvent } from '../data/lifeEvents';
import { CHECK_OUTCOMES, MOOD_OUTCOME, OUTCOMES, matches, type OutcomeDef } from './testEngine';
import { IDEA_OUTCOMES, type IdeaSource } from './ideas';
import { mean, phi, stdev } from './stats';
import { acf, inflationOf, noticeFor, sizeOf, typicalSpread } from './effect';

// Findings: natural tests the app runs by itself. Every habit you log is
// checked against every outcome over all your years, the same way a test
// reads them, with three guards:
//  - trend-adjusted: each outcome is compared with your own previous 28 days,
//    so a slow drift (weight falling for months) doesn't make everything that
//    also changed over those months look like a cause;
//  - blank isn't "no": a supplement left blank on a day nothing was marked
//    doesn't count as skipped;
//  - similar days count less, and lucky pairs are pulled back (see effect.ts);
//  - size first: "Worth acting on" (group 'confirmed') needs an 80% chance the
//    gap is at least the smallest change you'd notice, holding in at least two
//    separate periods. Sure of some effect but probably too small to notice is
//    "Real but small".
// Days of a focused test on the same habit and outcome are read as their own
// period, so a focused test adds to what history showed.

/** Worth acting on: at least this sure the gap is big enough to notice. */
export const WORTH_NOTICE = 0.8;
/** Real but small: this sure of some effect, but under SMALL_NOTICE sure it's noticeable. */
export const SMALL_SURE = 0.95;
export const SMALL_NOTICE = 0.2;
export const BUILDING_SURE = 0.9;
const ERA_MIN = 10;
const PAIR_MIN = 15;
const FOCUS_MIN = 15;
const BASELINE_DAYS = 28;

export interface Habit extends IdeaSource {
  /** Optional second condition: a combination. */
  and?: { source: string; rule: Rule | ''; value: string; name: string };
  /** Outcomes to read it against, when not the usual set (body states read against that day and next morning). */
  outcomes?: string[];
}

/**
 * How a finding was read:
 *  - daily: a habit on a day vs days without it (trend-adjusted);
 *  - body: the same, starting from a state of your body (last night's sleep, HRV, a stressful day);
 *  - buildup: weeks of taking something regularly, read around each time you started or stopped;
 *  - later: a habit 2 or 3 days before, on days you didn't do it since (a delayed effect);
 *  - event: the 2 weeks after a life event (sick, travel, holiday…) against the 4 weeks before it.
 */
export type FindingKind = 'daily' | 'body' | 'buildup' | 'later' | 'event';
export const KIND_LABEL: Record<FindingKind, string> = { daily: 'Day to day', body: 'Your body', buildup: 'Build-up', later: 'Days later', event: 'Life events' };

export interface Era {
  label: string;
  from: IsoDate;
  to: IsoDate;
  gap: number | null;
  se: number | null;
  test: number;
  other: number;
  /** About how many separate days these are worth, once similar days count less. */
  worth: number;
}

export interface Finding {
  key: string;
  kind: FindingKind;
  habit: Habit;
  outcome: string;
  outcomeLabel: string;
  unit: string;
  better: 'higher' | 'lower';
  group: FindingGroup;
  /** 0.5 to 1: how sure, pooling every period. */
  sure: number;
  /** Habit days come out better on this outcome. */
  helps: boolean;
  /** Trend-adjusted gap, habit days minus other days, pooled, pulled back for luck. */
  gap: number;
  /** Uncertainty of `gap`, and its 80% likely range. */
  se: number;
  lo: number;
  hi: number;
  /** The gap before pulling back for luck, and its uncertainty. */
  rawGap: number;
  rawSe: number;
  /** The outcome's usual day-to-day spread (trend-adjusted), for comparing outcomes. */
  sd: number;
  /** The smallest change you'd notice in this outcome, and how sure the gap is at least that. */
  notice: number;
  pNotice: number;
  /** Separate days the data is worth, and how much wider similar days made the uncertainty. */
  worth: number;
  inflation: number;
  /** Plain averages on habit and other days, for reading. */
  testMean: number | null;
  otherMean: number | null;
  test: number;
  other: number;
  eras: Era[];
  change: 'same' | 'stronger' | 'weaker' | 'reversed' | null;
  /** For ordering: effect size times certainty. */
  score: number;
  /** Why a focused test is needed, for group 'focus'. */
  reason?: string;
}

const NO_SIZE = { se: 0, lo: 0, hi: 0, rawGap: 0, rawSe: 0, sd: 1, notice: 0, pNotice: 0, worth: 0, inflation: 1 };

export const habitKey = (h: Pick<Habit, 'source' | 'rule' | 'value' | 'and'>) =>
  `${h.source}|${h.rule}|${h.value}${h.and ? `&${h.and.source}|${h.and.rule}|${h.and.value}` : ''}`;
export const findingKey = (h: Habit, outcome: string) => `${habitKey(h)}>${outcome}`;

/** Every date from the first row to yesterday. */
function dateRange(byDate: Map<IsoDate, DayRow>, today: IsoDate): IsoDate[] {
  let first: IsoDate | null = null;
  for (const d of byDate.keys()) if (!first || d < first) first = d;
  if (!first) return [];
  const out: IsoDate[] = [];
  for (let d = first; d < today; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Whether any supplement was marked that day: if none, a blank isn't a "no". */
const suppsLogged = (d: DayRow | undefined) => !!d && Object.values(d.supps).some(Boolean);

/** One condition on one day: true, false, or null for unknown. */
export function habitOn(day: DayRow | undefined, source: string, rule: Rule | '', value: string): boolean | null {
  if (source.startsWith('supp:') && !suppsLogged(day)) return null;
  // Before careful logging began, a blank supplement is "don't know", not "no".
  if (source.startsWith('supp:') && day?.f['supps.unsure'] === 1 && !day.supps[source.slice(5)]) return null;
  return matches(day, source, rule, value);
}

export function habitSeries(dates: IsoDate[], byDate: Map<IsoDate, DayRow>, h: Habit): (boolean | null)[] {
  return dates.map((d) => {
    const day = byDate.get(d);
    const a = habitOn(day, h.source, h.rule, h.value);
    if (!h.and) return a;
    const b = habitOn(day, h.and.source, h.and.rule, h.and.value);
    if (a == null || b == null) return null;
    return a && b;
  });
}

/**
 * The outcome for each date, trend-adjusted: minus the average of the 28 days
 * before (at least 7 of them). Weight changes are already changes, so they're
 * left as they are.
 */
export function outcomeSeries(dates: IsoDate[], byDate: Map<IsoDate, DayRow>, o: OutcomeDef): { raw: (number | null)[]; adj: (number | null)[] } {
  const raw = dates.map((d) => o.value(byDate, d));
  if (o.id.startsWith('weight_change')) return { raw, adj: raw };
  const adj: (number | null)[] = [];
  let sum = 0;
  let n = 0;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    adj.push(v != null && n >= 7 ? v - sum / n : null);
    if (v != null) { sum += v; n++; }
    const old = i - BASELINE_DAYS >= 0 ? raw[i - BASELINE_DAYS] : null;
    if (old != null) { sum -= old; n--; }
  }
  return { raw, adj };
}

function welch(a: number[], b: number[]): { gap: number | null; se: number | null } {
  const ma = mean(a);
  const mb = mean(b);
  const sa = stdev(a);
  const sb = stdev(b);
  if (ma == null || mb == null || sa == null || sb == null) return { gap: null, se: null };
  return { gap: ma - mb, se: Math.sqrt((sa * sa) / a.length + (sb * sb) / b.length) };
}

function pool(eras: Era[]): { gap: number; z: number } | null {
  let w = 0;
  let wg = 0;
  for (const e of eras) {
    if (e.gap == null || !e.se || e.test < 5 || e.other < 5) continue;
    w += 1 / (e.se * e.se);
    wg += e.gap / (e.se * e.se);
  }
  if (!w) return null;
  const gap = wg / w;
  return { gap, z: gap * Math.sqrt(w) };
}

const zOf = (e?: Era) => (e && e.gap != null && e.se ? e.gap / e.se : null);
const enough = (e?: Era) => !!e && e.test >= ERA_MIN && e.other >= ERA_MIN;

function changeOf(a?: Era, b?: Era): Finding['change'] {
  if (!enough(a) || !enough(b) || a!.gap == null || b!.gap == null || !a!.se || !b!.se) return null;
  const za = zOf(a)!;
  const zb = zOf(b)!;
  if (Math.sign(a!.gap) !== Math.sign(b!.gap) && Math.abs(za) >= 1 && Math.abs(zb) >= 1) return 'reversed';
  const se = Math.sqrt(a!.se * a!.se + b!.se * b!.se);
  if (Math.abs(b!.gap - a!.gap) < 2 * se) return 'same';
  return Math.abs(b!.gap) > Math.abs(a!.gap) ? 'stronger' : 'weaker';
}

export interface Prepared {
  dates: IsoDate[];
  index: Map<IsoDate, number>;
  outcomes: Map<string, OutcomeSeries>;
  byDate: Map<IsoDate, DayRow>;
  today: IsoDate;
  /** Settings (for the smallest change you'd notice). */
  settings?: Record<string, string>;
  /** How big real gaps typically are, in units of each outcome's spread; set once every pair is read. */
  tau?: number;
}

export interface OutcomeSeries {
  def: OutcomeDef;
  raw: (number | null)[];
  adj: (number | null)[];
  /** How much each day echoes the days before, trend-adjusted and plain. */
  acf: number[];
  rawAcf: number[];
  sd: number;
  rawSd: number;
}

function series(def: OutcomeDef, dates: IsoDate[], byDate: Map<IsoDate, DayRow>): OutcomeSeries {
  const s = outcomeSeries(dates, byDate, def);
  const sdOf = (xs: (number | null)[]) => stdev(xs.filter((v): v is number => v != null)) || 1;
  return { def, ...s, acf: acf(s.adj), rawAcf: acf(s.raw), sd: sdOf(s.adj), rawSd: sdOf(s.raw) };
}

/** Works out each outcome's series once, for every finding to share. */
/**
 * Ideas' outcomes, delayed reads for weight and ketosis (effects can take 2 or
 * 3 days to show), and the rest of the day and next day: readiness, time to
 * fall asleep, daytime heart rate, next-day steps, what you ate, and glucose.
 */
export const DAILY_OUTCOMES = [...IDEA_OUTCOMES, 'weight_change_3', 'ketosis_2', 'readiness_next', 'latency_night', 'daytime_hr_same', 'steps_next', 'net_carbs_same', 'kcal_same', 'glucose_avg_same', 'glucose_in_range_same', ...CHECK_OUTCOMES, MOOD_OUTCOME];
/** What a habit 2 or 3 days before is read against. */
export const LATER_OUTCOMES = ['sleep_score_night', 'sleep_hours_night', 'hrv_night', 'lowest_hr_night', 'readiness_next', 'stress_same', 'weight_change_next', 'ketosis_next', 'check_eczema_next', 'check_digestion_next', 'check_stool_next', 'check_allergy_next'];
export const LAGS = [2, 3];
/** What the weeks after a life event are read against (plain values). */
export const EVENT_OUTCOMES = ['sleep_score_night', 'sleep_hours_night', 'hrv_night', 'lowest_hr_night', 'readiness_next', 'stress_same', 'steps_same'];
/** What a body state is read against: the rest of that day, that night and next morning. */
export const BODY_OUTCOMES = ['stress_same', 'daytime_hr_same', 'steps_same', 'walk_same', 'net_carbs_same', 'kcal_same', 'caffeine_same', 'caffeine_next', 'alcohol_same', 'sleep_score_night', 'sleep_hours_night', 'hrv_night', 'weight_change_next', 'ketosis_next', MOOD_OUTCOME];
/** What build-ups are read against: slow-moving measures, as plain values (not trend-adjusted). */
export const BUILDUP_OUTCOMES = ['sleep_score_night', 'sleep_hours_night', 'hrv_night', 'lowest_hr_night', 'awake_night', 'stress_same', 'readiness_next', 'ketosis_next', 'check_eczema_next', 'check_allergy_next'];
/** What an allergy day is read against: the rest of that day, that night and next morning, and how you felt. */
export const ALLERGY_DAY_OUTCOMES = [...BODY_OUTCOMES, 'lowest_hr_night', 'readiness_next', 'check_eczema_next', 'check_mood_next', 'check_energy_next', 'check_focus_next'];
export const FINDING_OUTCOMES = [...new Set([...DAILY_OUTCOMES, ...BODY_OUTCOMES, ...BUILDUP_OUTCOMES, ...LATER_OUTCOMES, ...EVENT_OUTCOMES])];

export function prepare(byDate: Map<IsoDate, DayRow>, today: IsoDate, outcomeIds = FINDING_OUTCOMES, settings?: Record<string, string>, tau?: number): Prepared {
  const dates = dateRange(byDate, today);
  const outcomes = new Map<string, OutcomeSeries>();
  for (const id of outcomeIds) {
    const def = OUTCOMES.find((o) => o.id === id);
    if (def) outcomes.set(id, series(def, dates, byDate));
  }
  return { dates, index: new Map(dates.map((d, i) => [d, i])), outcomes, byDate, today, settings, tau };
}

/** An outcome's series, worked out on first use. */
export function outcomeOf(p: Prepared, id: string): OutcomeSeries | undefined {
  const have = p.outcomes.get(id);
  if (have) return have;
  const def = OUTCOMES.find((x) => x.id === id);
  if (!def) return undefined;
  const s = series(def, p.dates, p.byDate);
  p.outcomes.set(id, s);
  return s;
}

/** A habit's echo from day to day (1 = done, 0 = not). */
export const habitAcf = (on: (boolean | null)[]) => acf(on.map((m) => (m == null ? null : m ? 1 : 0)));

/** One habit against one outcome. Focused tests on the same pair become their own period. */
/** A reading of one habit against one outcome, kept even when it isn't a finding (group null). */
export interface Effect extends Omit<Finding, 'group'> {
  group: FindingGroup | null;
}

export function readFinding(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], focused: { start: IsoDate; end: IsoDate }[] = [], hAcf = habitAcf(on)): Finding | null {
  const e = readEffect(p, h, outcomeId, on, focused, hAcf);
  return e && e.group ? (e as Finding) : null;
}

export function readEffect(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], focused: { start: IsoDate; end: IsoDate }[] = [], hAcf = habitAcf(on)): Effect | null {
  const o = outcomeOf(p, outcomeId);
  if (!o) return null;
  const cut = addDays(p.today, -365);
  const inFocus = (d: IsoDate) => focused.some((f) => d >= f.start && d <= f.end);
  const buckets: Record<'earlier' | 'recent' | 'focused', { t: number[]; c: number[]; from?: IsoDate; to?: IsoDate }> = { earlier: { t: [], c: [] }, recent: { t: [], c: [] }, focused: { t: [], c: [] } };
  const rawT: number[] = [];
  const rawC: number[] = [];
  p.dates.forEach((d, i) => {
    const m = on[i];
    const v = o.adj[i];
    if (m == null || v == null) return;
    const b = inFocus(d) ? buckets.focused : d < cut ? buckets.earlier : buckets.recent;
    (m ? b.t : b.c).push(v);
    b.from ??= d;
    b.to = d;
    const r = o.raw[i];
    if (r != null) (m ? rawT : rawC).push(r);
  });
  // Similar days count less: widen each period's uncertainty by how much the
  // habit and the outcome echo the days before.
  const infl = inflationOf(hAcf, o.acf);
  const era = (label: string, b: (typeof buckets)['earlier']): Era | null => {
    if (!b.t.length && !b.c.length) return null;
    const w = welch(b.t, b.c);
    return { label, from: b.from!, to: b.to!, gap: w.gap, se: w.se != null ? w.se * Math.sqrt(infl) : null, test: b.t.length, other: b.c.length, worth: Math.round((b.t.length + b.c.length) / infl) };
  };
  const eras = [era('Earlier years', buckets.earlier), era('Last 12 months', buckets.recent), era('Focused test', buckets.focused)].filter((e): e is Era => !!e);
  const test = eras.reduce((s, e) => s + e.test, 0);
  const other = eras.reduce((s, e) => s + e.other, 0);
  const base = { key: findingKey(h, outcomeId), kind: (isBodySource(h.source) ? 'body' : 'daily') as FindingKind, habit: h, outcome: outcomeId, outcomeLabel: o.def.label, unit: o.def.unit ?? '', better: o.def.better, test, other, eras, testMean: mean(rawT), otherMean: mean(rawC) };
  // A habit you (almost) always or never do can't be read from natural days.
  if (test < FOCUS_MIN || other < FOCUS_MIN) {
    // Only habits you nearly always do: one you never do yet isn't a finding.
    if (test + other < 60 || other >= FOCUS_MIN) return null;
    return { ...base, ...NO_SIZE, group: 'focus', sure: 0.5, helps: false, gap: 0, change: null, score: 0, reason: `You do it on ${pct(test, test + other)} of days, so there are only ${other} days without it to compare.` };
  }
  const pooled = pool(eras);
  if (!pooled) return null;
  const change = changeOf(eras.find((e) => e.label === 'Earlier years'), eras.find((e) => e.label === 'Last 12 months'));
  const e: Effect = {
    ...base, ...NO_SIZE, group: null, sure: 0.5, helps: false, gap: pooled.gap, change, score: 0,
    rawGap: pooled.gap, rawSe: Math.abs(pooled.gap / (pooled.z || 1e-9)), sd: o.sd, worth: Math.round((test + other) / infl), inflation: infl,
  };
  return settle(e, p);
}

/**
 * Size and group for a read, once it's known how big real gaps typically are
 * (p.tau): pull the gap back for luck, then how sure it's real, and how sure
 * it's big enough to notice.
 */
export function settle(e: Effect, p: Prepared): Effect {
  if (e.group === 'focus') return e;
  const notice = noticeFor(e.outcome, p.settings, e.sd);
  const size = sizeOf(e.rawGap, e.rawSe, notice, p.tau != null ? p.tau * e.sd : null);
  const helps = (size.gap > 0) === (e.better === 'higher');
  const score = (Math.abs(size.gap) / (e.sd || 1)) * (size.sure - 0.5) * 2 * (0.5 + size.pNotice);
  let group: FindingGroup | null = null;
  if (e.kind === 'buildup' || e.kind === 'event') {
    const agree = e.eras.filter((x) => Math.sign(x.gap ?? 0) === Math.sign(size.gap)).length;
    if (e.eras.length >= 3 && size.pNotice >= WORTH_NOTICE && agree / e.eras.length >= 2 / 3) group = 'confirmed';
    else if (size.sure >= SMALL_SURE && size.pNotice < SMALL_NOTICE) group = 'small';
    else if (size.sure >= BUILDING_SURE) group = 'building';
  } else {
    // Worth acting on: big enough to notice, and at least two periods with enough days agree.
    const agreeing = e.eras.filter((x) => enough(x) && x.gap != null && Math.sign(x.gap) === Math.sign(size.gap) && Math.abs(zOf(x) ?? 0) >= 1).length;
    const earlier = e.eras.find((x) => x.label === 'Earlier years');
    const recent = e.eras.find((x) => x.label === 'Last 12 months');
    if (size.pNotice >= WORTH_NOTICE && agreeing >= 2) group = 'confirmed';
    else if (enough(earlier) && enough(recent) && Math.abs(zOf(earlier) ?? 0) >= 2 && Math.abs(earlier!.gap ?? 0) >= notice && (Math.abs(zOf(recent) ?? 0) < 1 || e.change === 'reversed')) group = 'faded';
    else if (size.sure >= SMALL_SURE && size.pNotice < SMALL_NOTICE) group = 'small';
    else if (size.sure >= BUILDING_SURE) group = 'building';
  }
  return { ...e, group, sure: size.sure, helps, gap: size.gap, se: size.se, lo: size.lo, hi: size.hi, notice, pNotice: size.pNotice, score };
}

const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;

/**
 * Every habit against every outcome. Focused (compare) tests on the same
 * source and outcome feed their days in as a separate period.
 */
// ---------- your body as the starting point ----------

const BODY_FIELDS = ['oura.sleepHours', 'oura.sleepScore', 'oura.hrv', 'oura.stressMin', 'check.allergy'];
export const isBodySource = (source: string) => BODY_FIELDS.some((f) => source === `field:${f}`);
/** Outcomes that just restate the habit or starting state (or follow from it by definition). */
const BODY_SKIP: Record<string, string[]> = {
  'field:oura.sleepHours': ['sleep_hours_night'],
  'field:oura.sleepScore': ['sleep_score_night'],
  'field:oura.hrv': ['hrv_night'],
  'field:oura.stressMin': ['stress_same', 'daytime_hr_same'],
  'field:oura.steps': ['steps_same', 'walk_same'],
  'field:oura.walkMin': ['steps_same', 'walk_same'],
  'field:oura.eveningWalk': ['steps_same', 'walk_same'],
  'field:food.netCarbs': ['net_carbs_same'],
  'field:food.kcal': ['kcal_same', 'calories_same'],
  'field:food.bigDay': ['kcal_same', 'calories_same'],
  'field:fast.hours': ['fast_hours_same'],
  'field:day.eatHours': ['fast_hours_same'],
  'field:ketosis': ['ketosis_same', 'ketosis_next', 'ketosis_2'],
  'field:drink.caffeineMg': ['caffeine_same', 'caffeine_next', 'caffeine_bed_same'],
  'field:drink.caffeineBed': ['caffeine_same', 'caffeine_next', 'caffeine_bed_same'],
  'field:drink.alcoholDay': ['alcohol_same'],
  'field:check.allergy': ['check_allergy_next'],
};
/** Outcomes a habit isn't read against. Glucose habits skip every glucose outcome. */
export const skipFor = (source: string): string[] => {
  if (source.startsWith('field:glucose.')) return ['glucose_avg_same', 'glucose_in_range_same', 'glucose_high_same', 'glucose_low_same'];
  // An antihistamine is taken because of symptoms, so against allergy it would look like the cause.
  // Whether it works is on the Allergy page instead (symptoms still there on the days it was taken).
  if (/^supp:.*antihist/i.test(source)) return ['check_allergy_next'];
  return BODY_SKIP[source] ?? [];
};

function quantile(xs: number[], q: number): number | null {
  if (xs.length < 60) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

/**
 * Body states as starting points, with cut-offs from your own last year:
 * the top or bottom third. Sleep values on a date are the night before it.
 */
export function bodyHabits(byDate: Map<IsoDate, DayRow>, today: IsoDate): Habit[] {
  const from = addDays(today, -365);
  const vals = (k: string) => [...byDate.values()].filter((d) => d.date >= from && d.date < today).map((d) => d.f[k]).filter((v): v is number => typeof v === 'number');
  const out: Habit[] = [];
  const add = (source: string, rule: Rule, value: number | null, name: (v: string) => string, phrase: (v: string) => string) => {
    if (value == null) return;
    const v = String(value);
    out.push({ source, rule, value: v, name: name(v), phrase: phrase(v), outcomes: BODY_OUTCOMES.filter((o) => !skipFor(source).includes(o)) });
  };
  const q4 = (x: number | null) => (x == null ? null : Math.round(x * 4) / 4);
  const r = (x: number | null, to = 1) => (x == null ? null : Math.round(x / to) * to);
  const hours = vals('oura.sleepHours');
  add('field:oura.sleepHours', 'at_least', q4(quantile(hours, 2 / 3)), (v) => `Long night (${v} h+)`, (v) => `slept ${v} h or more the night before`);
  add('field:oura.sleepHours', 'below', q4(quantile(hours, 1 / 3)), (v) => `Short night (under ${v} h)`, (v) => `slept under ${v} h the night before`);
  add('field:oura.sleepScore', 'at_least', r(quantile(vals('oura.sleepScore'), 2 / 3)), (v) => `Sleep score ${v}+`, (v) => `had a sleep score of ${v}+ the night before`);
  add('field:oura.hrv', 'at_least', r(quantile(vals('oura.hrv'), 2 / 3)), (v) => `High HRV night (${v} ms+)`, (v) => `had HRV of ${v} ms+ the night before`);
  add('field:oura.stressMin', 'at_least', r(quantile(vals('oura.stressMin'), 2 / 3), 5), (v) => `Stressful day (${v}+ min)`, (v) => `had ${v}+ high-stress minutes`);
  // An allergy day (Mild or worse at the check-in) against clear days, once both have been seen.
  const allergy = vals('check.allergy');
  if (allergy.some((v) => v >= 1) && allergy.some((v) => v < 1)) {
    out.push({ source: 'field:check.allergy', rule: 'at_least', value: '1', name: 'Allergy day', phrase: 'had allergy symptoms', outcomes: ALLERGY_DAY_OUTCOMES.filter((o) => !skipFor('field:check.allergy').includes(o)) });
  }
  return out;
}

/** Less time than this in a group (minutes) is passing by, not a visit. */
const TIME_ANY = 15;
const isTime = (source: string) => source.startsWith(`field:${TIME_FIELD}`);

// ---------- more habits, with cut-offs from your own data ----------

/** "22:45" from minutes after noon. */
const eveClock = (n: number) => {
  const t = (Math.round(n) + 12 * 60) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * Habits beyond the ones you log by name: bedtime, waking on time, first meal
 * and eating window, a high-ketosis morning, each strength exercise, low-step
 * and calorie days, glucose spikes, 24 h+ fasts and weekends. Cut-offs that
 * depend on you (early bedtime, a low-step day) are your own top or bottom
 * third over the last year.
 */
export function moreHabits(byDate: Map<IsoDate, DayRow>, today: IsoDate, exercises: { key: string; label: string }[] = []): Habit[] {
  const from = addDays(today, -365);
  const days = [...byDate.values()].filter((d) => d.date < today);
  const vals = (k: string, all = false) => days.filter((d) => all || d.date >= from).map((d) => d.f[k]).filter((v): v is number => typeof v === 'number');
  const q = (xs: number[], at: number, to: number, min = 60) => {
    if (xs.length < min) return null;
    const s = [...xs].sort((a, b) => a - b);
    return Math.round(s[Math.min(s.length - 1, Math.floor(at * s.length))] / to) * to;
  };
  const out: Habit[] = [];
  const add = (source: string, rule: Rule, value: number | string | null, name: string, phrase: string) => {
    if (value == null) return;
    out.push({ source, rule, value: String(value), name, phrase });
  };
  const bed = vals('oura.bedEve');
  const early = q(bed, 1 / 3, 15);
  const late = q(bed, 2 / 3, 15);
  if (early != null) add('field:oura.bedEve', 'below', early, `In bed before ${eveClock(early)}`, `went to bed before ${eveClock(early)}`);
  if (late != null && late !== early) add('field:oura.bedEve', 'at_least', late, `In bed ${eveClock(late)} or later`, `went to bed at ${eveClock(late)} or later`);
  // In bed a while before lights out (reading, phone), once there are 20+ evenings with both taps.
  if (vals('day.bedToLights').length >= 20) add('field:day.bedToLights', 'at_least', 45, '45+ min in bed before lights out', 'spent 45 minutes or more in bed before lights out');
  if (vals('oura.wakeOffMin').length >= 60) add('field:oura.wakeOffMin', 'below', 30, 'Up within 30 min of usual', 'woke within 30 minutes of your usual time');
  add('field:fastEnd', 'after_time', '12:00', 'First meal after 12:00', 'had your first meal after 12:00');
  const win = q(vals('day.eatHours'), 1 / 3, 0.5);
  if (win != null && win > 0) add('field:day.eatHours', 'below', win, `Eating window under ${win} h`, `ate within ${win} hours`);
  const ket = q(vals('ketosis', true), 2 / 3, 0.1);
  if (ket != null && ket > 0) add('field:ketosis', 'at_least', Math.round(ket * 10) / 10, `Ketosis ${Math.round(ket * 10) / 10}+ that morning`, `had ketosis of ${Math.round(ket * 10) / 10}+ that morning`);
  for (const e of exercises) {
    if (days.some((d) => (d.ex[e.key]?.actual ?? 0) > 0)) add(`ex:${e.key}`, 'marked', '', e.label, `did ${e.label.toLowerCase()}`);
  }
  const steps = q(vals('oura.steps'), 1 / 3, 500);
  if (steps != null && steps > 0) add('field:oura.steps', 'below', steps, `Under ${steps.toLocaleString('en-NZ')} steps`, `did under ${steps.toLocaleString('en-NZ')} steps`);
  const kcal = vals('food.kcal');
  const hiK = q(kcal, 2 / 3, 100);
  const loK = q(kcal, 1 / 3, 100);
  if (hiK != null) add('field:food.kcal', 'at_least', hiK, `${hiK.toLocaleString('en-NZ')}+ kcal day`, `ate ${hiK.toLocaleString('en-NZ')} kcal or more`);
  if (loK != null && loK !== hiK) add('field:food.kcal', 'below', loK, `Under ${loK.toLocaleString('en-NZ')} kcal day`, `ate under ${loK.toLocaleString('en-NZ')} kcal`);
  const spike = q(vals('glucose.high', true), 2 / 3, 0.5, 20);
  if (spike != null) add('field:glucose.high', 'at_least', Math.max(7.8, spike), `Glucose spike (${Math.max(7.8, spike)}+)`, `had glucose reach ${Math.max(7.8, spike)} mmol/L or more`);
  add('field:fast.hours', 'at_least', 24, 'Fast 24 h+', 'fasted 24 hours or more');
  // Drinks: a high-caffeine day (your top third), an alcohol day, reaching the drinks goal.
  const caf = q(vals('drink.caffeineMg'), 2 / 3, 50);
  if (caf != null && caf > 0) add('field:drink.caffeineMg', 'at_least', caf, `Caffeine ${caf} mg+`, `had ${caf} mg of caffeine or more`);
  const bedCaf = q(vals('drink.caffeineBed'), 2 / 3, 10);
  if (bedCaf != null && bedCaf > 0) add('field:drink.caffeineBed', 'at_least', bedCaf, `Caffeine at bedtime ${bedCaf} mg+`, `still had ${bedCaf} mg of caffeine active at bedtime`);
  if (days.filter((d) => d.date >= from && d.f['drink.alcoholDay'] === 1).length >= 5) add('field:drink.alcoholDay', 'marked', '', 'Alcohol day', 'had alcohol');
  if (vals('drink.goal').length >= 30) add('field:drink.goal', 'marked', '', 'Reached drinks goal', 'reached your drinks goal');
  add('dow:weekend', 'marked', '', 'Weekend', 'it was a weekend');
  // Day tags from the morning check-in (Office day, Travel…), once there are enough tagged days.
  const tagKeys = new Set(days.flatMap((d) => Object.keys(d.f).filter((k) => k.startsWith('tag.'))));
  for (const k of tagKeys) {
    if (days.filter((d) => d.f[k] === 1).length < 10) continue;
    const label = k.slice(4).replace(/_/g, ' ');
    const name = label.charAt(0).toUpperCase() + label.slice(1);
    add(`field:${k}`, 'marked', '', name, `tagged the day "${name}"`);
  }
  // How the day was spent (LifeData): your top and bottom third of time in each group, or any at all for one you don't have most days.
  const timeKeys = new Set(days.flatMap((d) => Object.keys(d.f).filter((k) => k.startsWith(TIME_FIELD))));
  for (const k of timeKeys) {
    const group = k.slice(TIME_FIELD.length);
    const xs = vals(k);
    const h = (min: number) => `${Math.round((min / 60) * 10) / 10} h`;
    const high = q(xs, 2 / 3, 30);
    const low = q(xs, 1 / 3, 30);
    if (xs.length >= 60 && xs.filter((v) => v >= TIME_ANY).length < xs.length * (2 / 3)) add(`field:${k}`, 'at_least', TIME_ANY, `Any ${group} time`, `had ${TIME_ANY} minutes or more of ${group} time`);
    if (high) add(`field:${k}`, 'at_least', high, `${group} ${h(high)}+`, `had ${h(high)} or more of ${group} time`);
    if (low && low !== high) add(`field:${k}`, 'below', low, `${group} under ${h(low)}`, `had under ${h(low)} of ${group} time`);
  }
  return out;
}

// ---------- build-up: weeks of doing something regularly ----------

const BUILD_ON = 0.8;
const BUILD_OFF = 0.2;
const BUILD_MIN = 10;

/** Share of logged days with the habit in [a, b), or null when under 60% of the days are logged. */
function share(on: (boolean | null)[], a: number, b: number): number | null {
  if (a < 0 || b > on.length) return null;
  let yes = 0;
  let n = 0;
  for (let i = a; i < b; i++) if (on[i] != null) { n++; if (on[i]) yes++; }
  return n >= (b - a) * 0.6 ? yes / n : null;
}

/** Each time you started (3 weeks mostly on after 4 weeks mostly off) or stopped doing something regularly. */
export function switchesOf(on: (boolean | null)[]): { i: number; start: boolean }[] {
  const out: { i: number; start: boolean }[] = [];
  for (let i = 28; i < on.length; i++) {
    const before = share(on, i - 28, i);
    const after = share(on, i, i + 21);
    const was = share(on, i - 21, i);
    const then = share(on, i, i + 28);
    const start = on[i] === true && before != null && after != null && before <= BUILD_OFF && after >= BUILD_ON;
    const stop = on[i] === false && was != null && then != null && was >= BUILD_ON && then <= BUILD_OFF;
    if (start || stop) { out.push({ i, start }); i += 28; }
  }
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (d: IsoDate) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export const buildupName = (h: Habit) => `${h.name}, ${h.source.startsWith('supp:') ? 'taken' : 'done'} regularly`;

/**
 * A build-up read: around each start or stop, the 4 weeks before against
 * weeks 3 to 6 after, on plain (not trend-adjusted) values, since a slow
 * effect is exactly what trend adjustment removes. Each switch is one check;
 * Worth acting on needs at least 3 that mostly agree.
 */
/** A step from off to on: how a habit looks around one start or stop. */
const STEP_ACF = acf([...Array(28).fill(0), ...Array(28).fill(1)]);

export function readBuildUp(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], sw = switchesOf(on)): Finding | null {
  const e = readBuildUpEffect(p, h, outcomeId, on, sw);
  return e && e.group ? (e as Finding) : null;
}

export function readBuildUpEffect(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], sw = switchesOf(on)): Effect | null {
  const o = outcomeOf(p, outcomeId);
  if (!o || !sw.length) return null;
  const eras: Era[] = [];
  const reg: number[] = [];
  const off: number[] = [];
  // Days next to each other move together, so each window counts for less than its days.
  const infl = inflationOf(STEP_ACF, o.rawAcf);
  for (const { i, start } of sw) {
    const pre = o.raw.slice(Math.max(0, i - 28), i).filter((v): v is number => v != null);
    const post = o.raw.slice(i + 14, i + 42).filter((v): v is number => v != null);
    if (pre.length < BUILD_MIN || post.length < BUILD_MIN) continue;
    const [r, n] = start ? [post, pre] : [pre, post];
    const w = welch(r, n);
    if (w.gap == null || !w.se) continue;
    eras.push({ label: `${start ? 'Started' : 'Stopped'} ${monthYear(p.dates[i])}`, from: p.dates[Math.max(0, i - 28)], to: p.dates[Math.min(p.dates.length - 1, i + 41)], gap: w.gap, se: w.se * Math.sqrt(infl), test: r.length, other: n.length, worth: Math.round((r.length + n.length) / infl) });
    reg.push(...r);
    off.push(...n);
  }
  if (!eras.length) return null;
  const pooled = pool(eras.map((e) => ({ ...e, test: Math.max(e.test, 5), other: Math.max(e.other, 5) })));
  if (!pooled) return null;
  let se = Math.abs(pooled.gap / (pooled.z || 1e-9));
  if (eras.length >= 3) {
    // With several switches, their spread is the honest uncertainty.
    const gaps = eras.map((e) => e.gap!);
    se = Math.max((stdev(gaps) ?? 0) / Math.sqrt(gaps.length), se);
  }
  const bh: Habit = { ...h, name: buildupName(h), phrase: `${h.phrase} regularly` };
  const e: Effect = {
    key: `${habitKey(h)}~build>${outcomeId}`, kind: 'buildup', habit: bh, outcome: outcomeId, outcomeLabel: o.def.label, unit: o.def.unit ?? '', better: o.def.better,
    ...NO_SIZE, group: null, sure: 0.5, helps: false, gap: pooled.gap, rawGap: pooled.gap, rawSe: se, sd: o.rawSd, inflation: infl, worth: eras.reduce((a, x) => a + x.worth, 0),
    testMean: mean(reg), otherMean: mean(off), test: reg.length, other: off.length, eras, change: null, score: 0,
  };
  return settle(e, p);
}

/** Weekly averages of an outcome (plain values) and whether you were doing the habit regularly that week, for the build-up chart. */
export function buildUpWeeks(p: Prepared, h: Habit, outcomeId: string): { start: IsoDate; v: number | null; regular: boolean | null }[] {
  const o = p.outcomes.get(outcomeId);
  if (!o) return [];
  const on = habitSeries(p.dates, p.byDate, h);
  const out: { start: IsoDate; v: number | null; regular: boolean | null }[] = [];
  for (let i = 0; i + 7 <= p.dates.length; i += 7) {
    const vs = o.raw.slice(i, i + 7).filter((v): v is number => v != null);
    const sh = share(on, Math.max(0, i - 14), i + 7);
    out.push({ start: p.dates[i], v: vs.length >= 3 ? mean(vs) : null, regular: sh == null ? null : sh >= BUILD_ON ? true : sh <= BUILD_OFF ? false : null });
  }
  return out;
}

/** Which kind of read a saved finding key is. */
export function kindOfKey(key: string): FindingKind {
  if (key.includes('~build>')) return 'buildup';
  if (key.includes('~event>')) return 'event';
  if (/~lag\d>/.test(key)) return 'later';
  return isBodySource(key.split('|')[0]) ? 'body' : 'daily';
}

const focusedFor = (tests: TestDef[], h: Habit, oid: string, today: IsoDate) =>
  tests
    .filter((t) => t.kind === 'compare' && t.testSource === h.source && t.outcome === oid && t.start && !isArchived(t))
    .map((t) => ({ start: t.start!, end: t.end && t.end < today ? t.end : today }));

/**
 * One habit against every outcome in `p`, findings or not: the "what else
 * changed on those days" view. Most certain first.
 */
export function habitEffects(p: Prepared, h: Habit, tests: TestDef[]): Effect[] {
  const on = habitSeries(p.dates, p.byDate, h);
  const hAcf = habitAcf(on);
  const out: Effect[] = [];
  for (const oid of p.outcomes.keys()) {
    if (skipFor(h.source).includes(oid)) continue;
    const e = readEffect(p, h, oid, on, focusedFor(tests, h, oid, p.today), hAcf);
    if (e && e.group !== 'focus') out.push(e);
  }
  return out.sort((a, b) => b.sure - a.sure);
}

// ---------- days later: a delayed effect ----------

/**
 * The habit `lag` days before each day, counted only when you didn't do it
 * on the days since, so a habit done in runs doesn't simply repeat the
 * same-day effect.
 */
export function laggedSeries(on: (boolean | null)[], lag: number): (boolean | null)[] {
  return on.map((_, i) => {
    if (i < lag || on[i - lag] == null) return null;
    for (let j = i - lag + 1; j <= i; j++) if (on[j] !== false) return null;
    return on[i - lag];
  });
}

export const laterHabit = (h: Habit, lag: number): Habit => ({ ...h, name: `${h.name}, ${lag} days before`, phrase: `${h.phrase} ${lag} days before (and not since)` });

export function readLater(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], lag: number): Effect | null {
  const lo = laggedSeries(on, lag);
  const e = readEffect(p, laterHabit(h, lag), outcomeId, lo);
  if (!e || e.group === 'focus') return null;
  return { ...e, key: `${habitKey(h)}~lag${lag}>${outcomeId}`, kind: 'later' };
}

// ---------- life events: the weeks after ----------

const EVENT_BEFORE = 28;
const EVENT_AFTER = 14;
const EVENT_MIN = 7;

export const eventHabit = (kind: string): Habit => ({ source: `event:${kind}`, rule: 'marked', value: '', name: `After ${kind.toLowerCase()}`, phrase: `were in the 2 weeks after ${kind.toLowerCase()}` });

/**
 * Each finished life event of one kind: the 2 weeks after it ended against
 * the 4 weeks before it started, on plain values. Each event is one check,
 * like each start or stop of a build-up.
 */
export function readEventEffect(p: Prepared, kind: string, events: LifeEvent[], outcomeId: string): Effect | null {
  const o = outcomeOf(p, outcomeId);
  if (!o) return null;
  const eras: Era[] = [];
  const after: number[] = [];
  const before: number[] = [];
  const infl = inflationOf(STEP_ACF, o.rawAcf);
  for (const ev of events) {
    if (ev.kind !== kind || !ev.to) continue;
    const a = p.index.get(ev.from);
    const b = p.index.get(addDays(ev.to, 1));
    if (a == null || b == null || b + EVENT_AFTER > p.dates.length) continue;
    const pre = o.raw.slice(Math.max(0, a - EVENT_BEFORE), a).filter((v): v is number => v != null);
    const post = o.raw.slice(b, b + EVENT_AFTER).filter((v): v is number => v != null);
    if (pre.length < EVENT_MIN || post.length < EVENT_MIN) continue;
    const w = welch(post, pre);
    if (w.gap == null || !w.se) continue;
    eras.push({ label: `${kind} ${monthYear(ev.from)}`, from: p.dates[Math.max(0, a - EVENT_BEFORE)], to: p.dates[b + EVENT_AFTER - 1], gap: w.gap, se: w.se * Math.sqrt(infl), test: post.length, other: pre.length, worth: Math.round((post.length + pre.length) / infl) });
    after.push(...post);
    before.push(...pre);
  }
  if (!eras.length) return null;
  const pooled = pool(eras.map((e) => ({ ...e, test: Math.max(e.test, 5), other: Math.max(e.other, 5) })));
  if (!pooled) return null;
  let se = Math.abs(pooled.gap / (pooled.z || 1e-9));
  if (eras.length >= 3) se = Math.max((stdev(eras.map((e) => e.gap!)) ?? 0) / Math.sqrt(eras.length), se);
  const h = eventHabit(kind);
  const e: Effect = {
    key: `${habitKey(h)}~event>${outcomeId}`, kind: 'event', habit: h, outcome: outcomeId, outcomeLabel: o.def.label, unit: o.def.unit ?? '', better: o.def.better,
    ...NO_SIZE, group: null, sure: 0.5, helps: false, gap: pooled.gap, rawGap: pooled.gap, rawSe: se, sd: o.rawSd, inflation: infl, worth: eras.reduce((x, y) => x + y.worth, 0),
    testMean: mean(after), otherMean: mean(before), test: after.length, other: before.length, eras, change: null, score: 0,
  };
  return settle(e, p);
}

// ---------- the best cut-off ----------

export interface Cutoff {
  value: number;
  gap: number;
  sure: number;
  pNotice: number;
  test: number;
  other: number;
}

const nice = (x: number) => {
  const m = Math.abs(x);
  const step = m >= 2000 ? 500 : m >= 200 ? 50 : m >= 50 ? 5 : m >= 10 ? 1 : m >= 2 ? 0.5 : 0.1;
  return Math.round(x / step) * step;
};

/**
 * For an amount habit, the same read at several cut-offs (your 20th to 80th
 * percentile), so you can see where the line is best drawn. Each cut-off is
 * pulled back for luck the same way; picking the best of several still
 * flatters it a little.
 */
export function cutoffs(p: Prepared, h: Habit, outcomeId: string): Cutoff[] {
  if (!h.source.startsWith('field:') || h.and || (h.rule !== 'at_least' && h.rule !== 'below')) return [];
  const key = h.source.slice(6);
  const xs = p.dates.map((d) => p.byDate.get(d)?.f[key]).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  if (xs.length < 60) return [];
  const values = [...new Set([0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((q) => nice(xs[Math.floor(q * xs.length)])).concat(Number(h.value)))].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const out: Cutoff[] = [];
  for (const v of values) {
    const hv = { ...h, value: String(v) };
    const e = readEffect(p, hv, outcomeId, habitSeries(p.dates, p.byDate, hv));
    if (!e || e.group === 'focus' || !e.rawSe) continue;
    out.push({ value: v, gap: e.gap, sure: e.sure, pNotice: e.pNotice, test: e.test, other: e.other });
  }
  return out;
}

/** The cut-off most likely to give a noticeable change in the better direction; when about as likely, the bigger change. */
export function bestCutoff(cs: Cutoff[], better: 'higher' | 'lower'): Cutoff | null {
  const good = cs.filter((c) => (c.gap > 0) === (better === 'higher'));
  const rank = (c: Cutoff) => Math.round(c.pNotice * 50) * 1e6 + Math.abs(c.gap) / (Math.abs(c.gap) + 1);
  return good.length ? good.reduce((a, b) => (rank(b) > rank(a) ? b : a)) : null;
}

export interface FindingsResult {
  findings: Finding[];
  /** Number of habit and outcome pairs checked, for honesty about chance. */
  checked: number;
  /** The same, by kind. */
  checkedBy: Record<FindingKind, number>;
  /** How big real gaps typically are (in units of each outcome's spread), used to pull lucky ones back. */
  tau: number;
}

export function findAll(byDate: Map<IsoDate, DayRow>, habits: Habit[], tests: TestDef[], today: IsoDate, opts: { p?: Prepared; settings?: Record<string, string>; events?: LifeEvent[] } = {}): FindingsResult {
  const p = opts.p ?? prepare(byDate, today, FINDING_OUTCOMES, opts.settings);
  if (opts.settings) p.settings = opts.settings;
  p.tau = undefined;
  // First pass: every pair, unshrunk, so the spread of all of them can be measured.
  const all: Effect[] = [];
  const checkedBy: Record<FindingKind, number> = { daily: 0, body: 0, buildup: 0, later: 0, event: 0 };
  for (const h of habits) {
    const on = habitSeries(p.dates, byDate, h);
    const hAcf = habitAcf(on);
    let focusDone = false;
    const kind: FindingKind = isBodySource(h.source) ? 'body' : 'daily';
    const skip = skipFor(h.source);
    for (const oid of h.outcomes ?? DAILY_OUTCOMES) {
      if (!p.outcomes.has(oid) || skip.includes(oid)) continue;
      checkedBy[kind]++;
      const e = readEffect(p, h, oid, on, focusedFor(tests, h, oid, today), hAcf);
      if (!e) continue;
      // One "needs a focused test" card per habit is enough.
      if (e.group === 'focus') {
        if (focusDone) continue;
        focusDone = true;
        e.key = `${habitKey(h)}>*`;
      }
      all.push(e);
    }
  }
  // Days later: your own habits (not body states, weekends or combinations), 2 and 3 days on.
  for (const h of habits) {
    if (h.and || isBodySource(h.source) || h.source.startsWith('dow:')) continue;
    const on = habitSeries(p.dates, byDate, h);
    const skip = skipFor(h.source);
    for (const lag of LAGS) {
      for (const oid of LATER_OUTCOMES) {
        if (skip.includes(oid)) continue;
        checkedBy.later++;
        const e = readLater(p, h, oid, on, lag);
        if (e) all.push(e);
      }
    }
  }
  // Life events: the 2 weeks after each kind, against the 4 weeks before.
  const events = (opts.events ?? []).filter((e) => e.to && e.to < addDays(today, -EVENT_AFTER));
  for (const kind of new Set(events.map((e) => e.kind))) {
    for (const oid of EVENT_OUTCOMES) {
      checkedBy.event++;
      const e = readEventEffect(p, kind, events, oid);
      if (e) all.push(e);
    }
  }
  // Build-ups: supplements and strength exercise, the things that might take weeks.
  for (const h of habits) {
    if (h.and || !(h.source.startsWith('supp:') || h.source.startsWith('ex:'))) continue;
    const on = habitSeries(p.dates, byDate, h);
    const sw = switchesOf(on);
    if (!sw.length) continue;
    for (const oid of BUILDUP_OUTCOMES) {
      checkedBy.buildup++;
      const e = readBuildUpEffect(p, h, oid, on, sw);
      if (e) all.push(e);
    }
  }
  // How big real gaps typically are, then pull every gap back by that.
  const read = all.filter((e) => e.group !== 'focus' && e.rawSe > 0);
  p.tau = typicalSpread(read.map((e) => ({ d: e.rawGap / (e.sd || 1), s: e.rawSe / (e.sd || 1) })));
  const out = all.map((e) => (e.group === 'focus' ? e : settle(e, p))).filter((e): e is Finding => !!e.group);
  const rank: Record<FindingGroup, number> = { confirmed: 0, building: 1, small: 2, focus: 3, faded: 4 };
  out.sort((a, b) => rank[a.group] - rank[b.group] || b.score - a.score);
  return { findings: out, checked: Object.values(checkedBy).reduce((a, b) => a + b, 0), checkedBy, tau: p.tau };
}

/** Roughly how many of these could be chance: the summed doubt about each one's direction. */
export const chanceCount = (fs: Pick<Finding, 'sure' | 'group'>[]) => Math.round(fs.filter((f) => f.group !== 'focus').reduce((a, f) => a + (1 - f.sure), 0));

// ---------- could something else explain it? ----------

export interface Confounder {
  name: string;
  /** Share of habit days and other days with the other habit. */
  rateOn: number;
  rateOff: number;
  /** The gap with the other habit held level (weighted within its yes and no days). */
  adjusted: number | null;
}

/** The other habit that most often goes with this one, and the gap with it held level. */
/** Habits that are the outcome itself, measured the same day: never "something else". */
const OUTCOME_SOURCE: Record<string, string> = { steps_same: 'field:oura.steps', walk_same: 'field:oura.walkMin', stress_same: 'field:oura.stressMin', net_carbs_same: 'field:food.netCarbs' };

export function confounder(p: Prepared, f: Finding, habits: Habit[]): Confounder | null {
  const o = p.outcomes.get(f.outcome);
  if (!o || f.group === 'focus') return null;
  const on = habitSeries(p.dates, p.byDate, f.habit);
  let best: { h: Habit; on: number; off: number; s: (boolean | null)[] } | null = null;
  for (const h of habits) {
    if (habitKey(h) === habitKey(f.habit) || h.source === f.habit.source || OUTCOME_SOURCE[f.outcome] === h.source) continue;
    // More time in one group is always less in the others.
    if (isTime(h.source) && isTime(f.habit.source)) continue;
    const s = habitSeries(p.dates, p.byDate, h);
    let a = 0, an = 0, b = 0, bn = 0;
    on.forEach((m, i) => {
      if (m == null || s[i] == null || o.adj[i] == null) return;
      if (m) { an++; if (s[i]) a++; } else { bn++; if (s[i]) b++; }
    });
    if (an < 10 || bn < 10) continue;
    const ra = a / an, rb = b / bn;
    if (!best || Math.abs(ra - rb) > Math.abs(best.on - best.off)) best = { h, on: ra, off: rb, s };
  }
  if (!best || Math.abs(best.on - best.off) < 0.15) return null;
  // Gap within days with and without the other habit, weighted by days.
  let wsum = 0, gsum = 0;
  for (const level of [true, false]) {
    const t: number[] = [], c: number[] = [];
    on.forEach((m, i) => {
      const v = o.adj[i];
      if (m == null || v == null || best!.s[i] !== level) return;
      (m ? t : c).push(v);
    });
    const mt = mean(t), mc = mean(c);
    if (mt == null || mc == null || t.length < 5 || c.length < 5) continue;
    const w = Math.min(t.length, c.length);
    wsum += w;
    gsum += (mt - mc) * w;
  }
  return { name: best.h.name, rateOn: best.on, rateOff: best.off, adjusted: wsum ? gsum / wsum : null };
}

// ---------- combinations ----------

export interface PairCell {
  a: boolean;
  b: boolean;
  mean: number | null;
  raw: number | null;
  n: number;
}

export interface PairResult {
  cells: PairCell[];
  ready: boolean;
  /** How sure that both together beat the better of the two alone. */
  sure: number | null;
  together: number | null;
  bestAlone: number | null;
  /** Plain averages, for reading. */
  togetherRaw: number | null;
  bestAloneRaw: number | null;
  better: 'higher' | 'lower';
  /** Together minus the better one alone (trend-adjusted): size, range and how sure it's noticeable. */
  size: import('./effect').Size | null;
  unit: string;
  worth: number;
}

export function readPair(p: Prepared, t: Pick<TestDef, 'testSource' | 'testRule' | 'testValue' | 'andSource' | 'andRule' | 'andValue' | 'outcome'>): PairResult | null {
  const o = outcomeOf(p, t.outcome);
  if (!o || !t.andSource) return null;
  const groups = new Map<string, { adj: number[]; raw: number[] }>();
  const cellOf: (string | null)[] = p.dates.map(() => null);
  p.dates.forEach((d, i) => {
    const day = p.byDate.get(d);
    const a = habitOn(day, t.testSource, t.testRule, t.testValue);
    const b = habitOn(day, t.andSource!, t.andRule ?? '', t.andValue ?? '');
    const v = o.adj[i];
    if (a == null || b == null || v == null) return;
    const k = `${a}${b}`;
    cellOf[i] = k;
    const g = groups.get(k) ?? { adj: [], raw: [] };
    g.adj.push(v);
    if (o.raw[i] != null) g.raw.push(o.raw[i]!);
    groups.set(k, g);
  });
  const cells: PairCell[] = [[true, true], [true, false], [false, true], [false, false]].map(([a, b]) => {
    const g = groups.get(`${a}${b}`) ?? { adj: [], raw: [] };
    return { a, b, mean: mean(g.adj), raw: mean(g.raw), n: g.adj.length } as PairCell;
  });
  const ready = cells.every((c) => c.n >= PAIR_MIN);
  const better = o.def.better;
  let sure: number | null = null;
  let together: number | null = null;
  let bestAlone: number | null = null;
  let togetherRaw: number | null = null;
  let bestAloneRaw: number | null = null;
  let size: PairResult['size'] = null;
  let worth = 0;
  if (ready) {
    const tt = groups.get('truetrue')!.adj;
    const keys = ['truefalse', 'falsetrue'];
    const pickKey = keys.reduce((x, y) => {
      const mx = mean(groups.get(x)!.adj)!, my = mean(groups.get(y)!.adj)!;
      return better === 'higher' ? (my > mx ? y : x) : (my < mx ? y : x);
    });
    const pick = groups.get(pickKey)!.adj;
    const w = welch(tt, pick);
    together = mean(tt);
    bestAlone = mean(pick);
    togetherRaw = mean(groups.get('truetrue')!.raw);
    bestAloneRaw = mean(groups.get(pickKey)!.raw);
    if (w.gap != null && w.se) {
      // Similar days count less: both-days and best-alone days come in runs.
      const x = cellOf.map((k) => (k === 'truetrue' ? 1 : k === pickKey ? 0 : null));
      const infl = inflationOf(acf(x), o.acf);
      const se = w.se * Math.sqrt(infl);
      worth = Math.round((tt.length + pick.length) / infl);
      size = sizeOf(w.gap, se, noticeFor(t.outcome, p.settings, o.sd));
      const z = w.gap / se;
      // Sure that together is better than the best single habit.
      sure = phi(better === 'higher' ? z : -z);
    }
  }
  return { cells, ready, sure, together, bestAlone, togetherRaw, bestAloneRaw, better, size, unit: o.def.unit ?? '', worth };
}

/** Pairs worth suggesting: two single findings on the same outcome, done together often enough, not already watched. */
export function suggestPairs(p: Prepared, findings: Finding[], tests: TestDef[], max = 3): { a: Habit; b: Habit; outcome: string; together: number }[] {
  const watched = new Set(tests.filter((t) => t.kind === 'pair').map((t) => [t.testSource, t.andSource].sort().join('+')));
  const good = findings.filter((f) => (f.group === 'confirmed' || f.group === 'building') && f.helps && !f.habit.and);
  const out: { a: Habit; b: Habit; outcome: string; together: number }[] = [];
  for (let i = 0; i < good.length; i++) {
    for (let j = i + 1; j < good.length; j++) {
      const [x, y] = [good[i], good[j]];
      if (x.outcome !== y.outcome || x.habit.source === y.habit.source) continue;
      if (watched.has([x.habit.source, y.habit.source].sort().join('+'))) continue;
      let n = 0;
      for (const d of p.dates) {
        const day = p.byDate.get(d);
        if (habitOn(day, x.habit.source, x.habit.rule, x.habit.value) && habitOn(day, y.habit.source, y.habit.rule, y.habit.value)) n++;
      }
      if (n >= PAIR_MIN) out.push({ a: x.habit, b: y.habit, outcome: x.outcome, together: n });
    }
  }
  return out.sort((a, b) => b.together - a.together).slice(0, max);
}

/** The starter pairs: habits with a known reason to work together. */
export function starterPairs(s: { netCarbsLimit: number; fastGoalHours: number; walkTargetMin: number }, supplements: string[]): { name: string; a: [string, Rule, string]; b: [string, Rule, string]; outcome: string; better: 'higher' | 'lower' }[] {
  const has = (x: string) => supplements.some((y) => y.toLowerCase() === x.toLowerCase());
  const supp = (x: string) => supplements.find((y) => y.toLowerCase() === x.toLowerCase())!;
  const list: { name: string; a: [string, Rule, string]; b: [string, Rule, string]; outcome: string; better: 'higher' | 'lower' }[] = [
    { name: `Fast 20 h+ and carbs under ${s.netCarbsLimit} g`, a: ['field:fast.hours', 'at_least', '20'], b: ['field:food.netCarbs', 'below', String(s.netCarbsLimit)], outcome: 'ketosis_next', better: 'higher' },
    { name: `Walk ${s.walkTargetMin} min+ and dinner before 19:00`, a: ['field:oura.walkMin', 'at_least', String(s.walkTargetMin)], b: ['field:fastStart', 'before_time', '19:00'], outcome: 'lowest_hr_night', better: 'lower' },
    { name: 'Coffee before 11:00 and a walk', a: ['field:drink.lastCoffee', 'before_time', '11:00'], b: ['field:oura.walkMin', 'at_least', String(s.walkTargetMin)], outcome: 'sleep_score_night', better: 'higher' },
    { name: 'Low histamine and dinner before 19:00', a: ['field:histamine', 'below', '10'], b: ['field:fastStart', 'before_time', '19:00'], outcome: 'sleep_score_night', better: 'higher' },
  ];
  if (has('Magnesium')) list.splice(2, 0, { name: 'Magnesium and no tea after 19:00', a: [`supp:${supp('Magnesium')}`, 'marked', ''], b: ['field:drink.lateTeaMl', 'below', '1'], outcome: 'sleep_score_night', better: 'higher' });
  if (has('Electrolytes')) list.splice(3, 0, { name: `Electrolytes and fast ${s.fastGoalHours} h+`, a: [`supp:${supp('Electrolytes')}`, 'marked', ''], b: ['field:fast.hours', 'at_least', String(s.fastGoalHours)], outcome: 'stress_same', better: 'lower' });
  return list;
}

export const MAX_ACTIVE_PAIRS = 10;

// ---------- remembering groups ----------

/**
 * Records to write: new findings, findings whose group changed, and ones that
 * dropped out. The very first time, nothing counts as news (no "since").
 * The first run after the way of working things out changed rewrites every
 * row once, keeping each one's old group and % in "before", and marks the
 * ones that moved (moved_on) instead of announcing them as news on Today.
 */
export function groupChanges(saved: FindingRecord[], now: Finding[], today: IsoDate): Omit<FindingRecord, 'row'>[] {
  const first = saved.length === 0;
  const migrating = !first && !saved.some((r) => (r.method ?? 1) >= FINDING_METHOD);
  // A kind of finding read for the first time shouldn't flood Today either.
  const seenKinds = new Set(saved.map((r) => kindOfKey(r.key)));
  // Nor should the first findings about how you spend your time, which can come with years of older days.
  const timeSeen = saved.some((r) => isTime(r.key));
  // The same goes for LifeHelper's moods.
  const isMood = (key: string) => key.endsWith(`>${MOOD_OUTCOME}`);
  const moodSeen = saved.some((r) => isMood(r.key));
  const byKey = new Map(saved.map((r) => [r.key, r]));
  const was = (r: FindingRecord) => `${r.group}${r.sure != null ? ` ${r.sure}` : ''}`;
  const out: Omit<FindingRecord, 'row'>[] = [];
  for (const f of now) {
    const r = byKey.get(f.key);
    if (r?.archivedOn) continue;
    if (r && r.group === f.group && !migrating) continue;
    const moved = migrating && !!r && r.group !== f.group;
    const since = migrating ? r?.since : first || !seenKinds.has(f.kind) || (!timeSeen && isTime(f.key)) || (!moodSeen && isMood(f.key)) ? undefined : today;
    // A real change of group (not the one-off rewrite) counts towards "on and off".
    const moves = r && !migrating && r.group !== f.group ? (r.moves ?? 0) + 1 : r?.moves;
    out.push({ key: f.key, name: findingName(f), group: f.group, since, sure: f.group === 'focus' ? null : f.sure, archivedOn: undefined, method: FINDING_METHOD, before: moved ? was(r!) : r?.before, movedOn: moved ? today : r?.movedOn, moves });
  }
  const live = new Set(now.map((f) => f.key));
  for (const r of saved) {
    if (live.has(r.key) || r.archivedOn || !r.group) continue;
    out.push(migrating ? { ...r, group: '', method: FINDING_METHOD, before: was(r), movedOn: today } : { ...r, group: '', since: today, method: FINDING_METHOD, moves: (r.moves ?? 0) + 1 });
  }
  return out.map(({ row: _row, ...x }: Omit<FindingRecord, 'row'> & { row?: number }) => x);
}

export function findingName(f: Pick<Finding, 'habit' | 'outcomeLabel' | 'group'>): string {
  return f.group === 'focus' ? f.habit.name : `${f.habit.name} → ${/^[A-Z]{2}/.test(f.outcomeLabel) ? f.outcomeLabel : f.outcomeLabel.charAt(0).toLowerCase() + f.outcomeLabel.slice(1)}`;
}


// ---------- how much: the amount that does it ----------

export interface DoseBin {
  from: number;
  to: number;
  /** Trend-adjusted outcome on those days, against the lowest bin. */
  gain: number;
  days: number;
}

/**
 * For a habit that's an amount (walking minutes, fast hours), the outcome by
 * how much you did, in up to 5 bins of about equal days, as the gain over the
 * lowest bin. Null for yes/no habits or too few days.
 */
export function doseCurve(p: Prepared, h: Habit, outcomeId: string): DoseBin[] | null {
  if (!h.source.startsWith('field:') || h.and || (h.rule !== 'at_least' && h.rule !== 'below')) return null;
  const o = outcomeOf(p, outcomeId);
  if (!o) return null;
  const key = h.source.slice(6);
  const pts: { x: number; y: number }[] = [];
  p.dates.forEach((d, i) => {
    const x = p.byDate.get(d)?.f[key];
    const y = o.adj[i];
    if (typeof x === 'number' && y != null) pts.push({ x, y });
  });
  if (pts.length < 60) return null;
  pts.sort((a, b) => a.x - b.x);
  const bins: DoseBin[] = [];
  const n = 5;
  let start = 0;
  for (let k = 1; k <= n; k++) {
    let end = Math.round((pts.length * k) / n);
    // Keep equal amounts in one bin.
    while (end < pts.length && end > 0 && pts[end].x === pts[end - 1].x) end++;
    if (end <= start) continue;
    const part = pts.slice(start, end);
    bins.push({ from: part[0].x, to: part[part.length - 1].x, gain: mean(part.map((q) => q.y))!, days: part.length });
    start = end;
    if (start >= pts.length) break;
  }
  if (bins.length < 3) return null;
  const base = bins[0].gain;
  return bins.map((b) => ({ ...b, gain: b.gain - base }));
}

/** The amount by which most (80%) of the best gain is reached, or null. */
export function mostGainBy(bins: DoseBin[], better: 'higher' | 'lower'): DoseBin | null {
  const sign = better === 'higher' ? 1 : -1;
  const best = Math.max(...bins.map((b) => sign * b.gain));
  if (!(best > 0)) return null;
  return bins.find((b) => sign * b.gain >= 0.8 * best) ?? null;
}

// ---------- what changes one measure ----------

/** Share of days on which both habits agree they were done, of days either was (Jaccard). */
export function overlap(p: Prepared, a: Habit, b: Habit): number {
  const x = habitSeries(p.dates, p.byDate, a);
  const y = habitSeries(p.dates, p.byDate, b);
  let both = 0;
  let either = 0;
  x.forEach((m, i) => {
    if (m == null || y[i] == null) return;
    if (m && y[i]) both++;
    if (m || y[i]) either++;
  });
  return either ? both / either : 0;
}

export interface ChangeRow {
  f: Finding;
  /** Other findings on mostly the same days, folded into this row. */
  same: Finding[];
}

/**
 * Everything that changes one measure, biggest noticeable first. Habits done
 * on mostly the same days (walking 45 min and 8,000 steps) are folded into
 * the strongest of them, so one thing isn't counted three times.
 */
export function whatChanges(p: Prepared, findings: Finding[], outcome: string): ChangeRow[] {
  const list = findings
    .filter((f) => f.outcome === outcome && f.group !== 'focus' && f.group !== 'faded')
    .sort((a, b) => b.pNotice - a.pNotice || Math.abs(b.gap) - Math.abs(a.gap));
  const rows: ChangeRow[] = [];
  for (const f of list) {
    const home = rows.find((r) => r.f.helps === f.helps && r.f.kind === f.kind && (r.f.habit.source === f.habit.source || (f.kind !== 'buildup' && overlap(p, r.f.habit, f.habit) >= 0.6)));
    if (home) home.same.push(f);
    else rows.push({ f, same: [] });
  }
  return rows.sort((a, b) => (b.f.helps ? 1 : 0) - (a.f.helps ? 1 : 0) || b.f.pNotice - a.f.pNotice);
}
