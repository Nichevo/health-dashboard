import { addDays, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { isArchived, type Rule, type TestDef } from '../data/tests';
import type { FindingGroup, FindingRecord } from '../data/findings';
import { OUTCOMES, matches, type OutcomeDef } from './testEngine';
import { IDEA_OUTCOMES, type IdeaSource } from './ideas';
import { phi } from './answers';
import { mean, stdev } from './stats';

// Findings: natural tests the app runs by itself. Every habit you log is
// checked against every outcome over all your years, the same way a test
// reads them, with three guards:
//  - trend-adjusted: each outcome is compared with your own previous 28 days,
//    so a slow drift (weight falling for months) doesn't make everything that
//    also changed over those months look like a cause;
//  - blank isn't "no": a supplement left blank on a day nothing was marked
//    doesn't count as skipped;
//  - many pairs means some flukes, so Confirmed needs 99% and to hold in at
//    least two separate periods.
// Days of a focused test on the same habit and outcome are read as their own
// period, so a focused test adds to what history showed.

export const CONFIRMED_SURE = 0.99;
export const BUILDING_SURE = 0.95;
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
 *  - buildup: weeks of taking something regularly, read around each time you started or stopped.
 */
export type FindingKind = 'daily' | 'body' | 'buildup';
export const KIND_LABEL: Record<FindingKind, string> = { daily: 'Day to day', body: 'Your body', buildup: 'Build-up' };

export interface Era {
  label: string;
  from: IsoDate;
  to: IsoDate;
  gap: number | null;
  se: number | null;
  test: number;
  other: number;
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
  /** Trend-adjusted gap, habit days minus other days, pooled. */
  gap: number;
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
  return matches(day, source, rule, value);
}

function habitSeries(dates: IsoDate[], byDate: Map<IsoDate, DayRow>, h: Habit): (boolean | null)[] {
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
  outcomes: Map<string, { def: OutcomeDef; raw: (number | null)[]; adj: (number | null)[] }>;
  byDate: Map<IsoDate, DayRow>;
  today: IsoDate;
}

/** Works out each outcome's series once, for every finding to share. */
/** Ideas' outcomes plus delayed reads for weight and ketosis, where effects can take 2 or 3 days to show. */
export const DAILY_OUTCOMES = [...IDEA_OUTCOMES, 'weight_change_3', 'ketosis_2'];
/** What a body state is read against: the rest of that day, that night and next morning. */
export const BODY_OUTCOMES = ['stress_same', 'daytime_hr_same', 'steps_same', 'walk_same', 'net_carbs_same', 'kcal_same', 'sleep_score_night', 'sleep_hours_night', 'hrv_night', 'weight_change_next', 'ketosis_next'];
/** What build-ups are read against: slow-moving measures, as plain values (not trend-adjusted). */
export const BUILDUP_OUTCOMES = ['sleep_score_night', 'sleep_hours_night', 'hrv_night', 'lowest_hr_night', 'awake_night', 'stress_same', 'readiness_next', 'ketosis_next'];
export const FINDING_OUTCOMES = [...new Set([...DAILY_OUTCOMES, ...BODY_OUTCOMES, ...BUILDUP_OUTCOMES])];

export function prepare(byDate: Map<IsoDate, DayRow>, today: IsoDate, outcomeIds = FINDING_OUTCOMES): Prepared {
  const dates = dateRange(byDate, today);
  const outcomes = new Map<string, { def: OutcomeDef; raw: (number | null)[]; adj: (number | null)[] }>();
  for (const id of outcomeIds) {
    const def = OUTCOMES.find((o) => o.id === id);
    if (def) outcomes.set(id, { def, ...outcomeSeries(dates, byDate, def) });
  }
  return { dates, index: new Map(dates.map((d, i) => [d, i])), outcomes, byDate, today };
}

/** One habit against one outcome. Focused tests on the same pair become their own period. */
/** A reading of one habit against one outcome, kept even when it isn't a finding (group null). */
export interface Effect extends Omit<Finding, 'group'> {
  group: FindingGroup | null;
}

export function readFinding(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], focused: { start: IsoDate; end: IsoDate }[] = []): Finding | null {
  const e = readEffect(p, h, outcomeId, on, focused);
  return e && e.group ? (e as Finding) : null;
}

export function readEffect(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], focused: { start: IsoDate; end: IsoDate }[] = []): Effect | null {
  const o = p.outcomes.get(outcomeId);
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
  const era = (label: string, b: (typeof buckets)['earlier']): Era | null => {
    if (!b.t.length && !b.c.length) return null;
    const w = welch(b.t, b.c);
    return { label, from: b.from!, to: b.to!, gap: w.gap, se: w.se, test: b.t.length, other: b.c.length };
  };
  const eras = [era('Earlier years', buckets.earlier), era('Last 12 months', buckets.recent), era('Focused test', buckets.focused)].filter((e): e is Era => !!e);
  const test = eras.reduce((s, e) => s + e.test, 0);
  const other = eras.reduce((s, e) => s + e.other, 0);
  const base = { key: findingKey(h, outcomeId), kind: (isBodySource(h.source) ? 'body' : 'daily') as FindingKind, habit: h, outcome: outcomeId, outcomeLabel: o.def.label, unit: o.def.unit ?? '', better: o.def.better, test, other, eras, testMean: mean(rawT), otherMean: mean(rawC) };
  // A habit you (almost) always or never do can't be read from natural days.
  if (test < FOCUS_MIN || other < FOCUS_MIN) {
    // Only habits you nearly always do: one you never do yet isn't a finding.
    if (test + other < 60 || other >= FOCUS_MIN) return null;
    const always = true;
    return { ...base, group: 'focus', sure: 0.5, helps: false, gap: 0, change: null, score: 0, reason: always ? `You do it on ${pct(test, test + other)} of days, so there are only ${other} days without it to compare.` : `Only ${test} days with it so far.` };
  }
  const pooled = pool(eras);
  if (!pooled) return null;
  const sure = phi(Math.abs(pooled.z));
  const helps = (pooled.gap > 0) === (o.def.better === 'higher');
  const all = o.adj.filter((v): v is number => v != null);
  const sd = stdev(all) || 1;
  const score = (Math.abs(pooled.gap) / sd) * (sure - 0.5) * 2;
  const change = changeOf(eras.find((e) => e.label === 'Earlier years'), eras.find((e) => e.label === 'Last 12 months'));
  // Confirmed: very sure, and at least two periods with enough days agree.
  const agreeing = eras.filter((e) => enough(e) && e.gap != null && Math.sign(e.gap) === Math.sign(pooled.gap) && Math.abs(zOf(e) ?? 0) >= 1).length;
  const earlier = eras.find((e) => e.label === 'Earlier years');
  const recent = eras.find((e) => e.label === 'Last 12 months');
  let group: FindingGroup | null = null;
  if (sure >= CONFIRMED_SURE && agreeing >= 2) group = 'confirmed';
  else if (enough(earlier) && enough(recent) && Math.abs(zOf(earlier) ?? 0) >= 2 && (Math.abs(zOf(recent) ?? 0) < 1 || change === 'reversed')) group = 'faded';
  else if (sure >= BUILDING_SURE) group = 'building';
  return { ...base, group, sure, helps, gap: pooled.gap, change, score };
}

const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;

export interface FindingsResult {
  findings: Finding[];
  /** Number of habit and outcome pairs checked, for honesty about chance. */
  checked: number;
}

/**
 * Every habit against every outcome. Focused (compare) tests on the same
 * source and outcome feed their days in as a separate period.
 */
// ---------- your body as the starting point ----------

const BODY_FIELDS = ['oura.sleepHours', 'oura.sleepScore', 'oura.hrv', 'oura.stressMin'];
export const isBodySource = (source: string) => BODY_FIELDS.some((f) => source === `field:${f}`);
/** Outcomes that just restate the starting state (or follow from it by definition). */
const BODY_SKIP: Record<string, string[]> = {
  'field:oura.sleepHours': ['sleep_hours_night'],
  'field:oura.sleepScore': ['sleep_score_night'],
  'field:oura.hrv': ['hrv_night'],
  'field:oura.stressMin': ['stress_same', 'daytime_hr_same'],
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
    out.push({ source, rule, value: v, name: name(v), phrase: phrase(v), outcomes: BODY_OUTCOMES.filter((o) => !(BODY_SKIP[source] ?? []).includes(o)) });
  };
  const q4 = (x: number | null) => (x == null ? null : Math.round(x * 4) / 4);
  const r = (x: number | null, to = 1) => (x == null ? null : Math.round(x / to) * to);
  const hours = vals('oura.sleepHours');
  add('field:oura.sleepHours', 'at_least', q4(quantile(hours, 2 / 3)), (v) => `Long night (${v} h+)`, (v) => `slept ${v} h or more the night before`);
  add('field:oura.sleepHours', 'below', q4(quantile(hours, 1 / 3)), (v) => `Short night (under ${v} h)`, (v) => `slept under ${v} h the night before`);
  add('field:oura.sleepScore', 'at_least', r(quantile(vals('oura.sleepScore'), 2 / 3)), (v) => `Sleep score ${v}+`, (v) => `had a sleep score of ${v}+ the night before`);
  add('field:oura.hrv', 'at_least', r(quantile(vals('oura.hrv'), 2 / 3)), (v) => `High HRV night (${v} ms+)`, (v) => `had HRV of ${v} ms+ the night before`);
  add('field:oura.stressMin', 'at_least', r(quantile(vals('oura.stressMin'), 2 / 3), 5), (v) => `Stressful day (${v}+ min)`, (v) => `had ${v}+ high-stress minutes`);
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
 * Confirmed needs at least 3 that mostly agree.
 */
export function readBuildUp(p: Prepared, h: Habit, outcomeId: string, on: (boolean | null)[], sw = switchesOf(on)): Finding | null {
  const o = p.outcomes.get(outcomeId);
  if (!o || !sw.length) return null;
  const eras: Era[] = [];
  const reg: number[] = [];
  const off: number[] = [];
  for (const { i, start } of sw) {
    const pre = o.raw.slice(Math.max(0, i - 28), i).filter((v): v is number => v != null);
    const post = o.raw.slice(i + 14, i + 42).filter((v): v is number => v != null);
    if (pre.length < BUILD_MIN || post.length < BUILD_MIN) continue;
    const [r, n] = start ? [post, pre] : [pre, post];
    const w = welch(r, n);
    if (w.gap == null || !w.se) continue;
    // Days next to each other move together, so each window counts for less than its days.
    eras.push({ label: `${start ? 'Started' : 'Stopped'} ${monthYear(p.dates[i])}`, from: p.dates[Math.max(0, i - 28)], to: p.dates[Math.min(p.dates.length - 1, i + 41)], gap: w.gap, se: w.se * 2, test: r.length, other: n.length });
    reg.push(...r);
    off.push(...n);
  }
  if (!eras.length) return null;
  const pooled = pool(eras.map((e) => ({ ...e, test: Math.max(e.test, 5), other: Math.max(e.other, 5) })));
  if (!pooled) return null;
  let z = pooled.z;
  if (eras.length >= 3) {
    // With several switches, their spread is the honest uncertainty.
    const gaps = eras.map((e) => e.gap!);
    const sd = stdev(gaps) ?? 0;
    const se = Math.max(sd / Math.sqrt(gaps.length), Math.abs(pooled.gap / (pooled.z || 1)));
    z = pooled.gap / se;
  }
  const sure = phi(Math.abs(z));
  const helps = (pooled.gap > 0) === (o.def.better === 'higher');
  const agree = eras.filter((e) => Math.sign(e.gap!) === Math.sign(pooled.gap)).length;
  let group: FindingGroup | null = null;
  if (eras.length >= 3 && sure >= CONFIRMED_SURE && agree / eras.length >= 2 / 3) group = 'confirmed';
  else if (sure >= BUILDING_SURE) group = 'building';
  if (!group) return null;
  const sd = stdev(o.raw.filter((v): v is number => v != null)) || 1;
  const bh: Habit = { ...h, name: buildupName(h), phrase: `${h.phrase} regularly` };
  return {
    key: `${habitKey(h)}~build>${outcomeId}`, kind: 'buildup', habit: bh, outcome: outcomeId, outcomeLabel: o.def.label, unit: o.def.unit ?? '', better: o.def.better,
    group, sure, helps, gap: pooled.gap, testMean: mean(reg), otherMean: mean(off), test: reg.length, other: off.length, eras, change: null,
    score: (Math.abs(pooled.gap) / sd) * (sure - 0.5) * 2,
  };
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
  const out: Effect[] = [];
  for (const oid of p.outcomes.keys()) {
    if ((BODY_SKIP[h.source] ?? []).includes(oid)) continue;
    const e = readEffect(p, h, oid, on, focusedFor(tests, h, oid, p.today));
    if (e && e.group !== 'focus') out.push(e);
  }
  return out.sort((a, b) => b.sure - a.sure);
}

export function findAll(byDate: Map<IsoDate, DayRow>, habits: Habit[], tests: TestDef[], today: IsoDate, p = prepare(byDate, today)): FindingsResult {
  const out: Finding[] = [];
  let checked = 0;
  for (const h of habits) {
    const on = habitSeries(p.dates, byDate, h);
    let focusDone = false;
    for (const oid of h.outcomes ?? DAILY_OUTCOMES) {
      if (!p.outcomes.has(oid)) continue;
      const focused = focusedFor(tests, h, oid, today);
      checked++;
      const f = readFinding(p, h, oid, on, focused);
      if (!f) continue;
      // One "needs a focused test" card per habit is enough.
      if (f.group === 'focus') {
        if (focusDone) continue;
        focusDone = true;
        f.key = `${habitKey(h)}>*`;
      }
      out.push(f);
    }
  }
  // Build-ups: supplements and strength exercise, the things that might take weeks.
  for (const h of habits) {
    if (h.and || !(h.source.startsWith('supp:') || h.source.startsWith('ex:'))) continue;
    const on = habitSeries(p.dates, byDate, h);
    const sw = switchesOf(on);
    if (!sw.length) continue;
    for (const oid of BUILDUP_OUTCOMES) {
      checked++;
      const f = readBuildUp(p, h, oid, on, sw);
      if (f) out.push(f);
    }
  }
  const rank: Record<FindingGroup, number> = { confirmed: 0, building: 1, focus: 2, faded: 3 };
  out.sort((a, b) => rank[a.group] - rank[b.group] || b.score - a.score);
  return { findings: out, checked };
}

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
}

export function readPair(p: Prepared, t: Pick<TestDef, 'testSource' | 'testRule' | 'testValue' | 'andSource' | 'andRule' | 'andValue' | 'outcome'>): PairResult | null {
  const o = p.outcomes.get(t.outcome) ?? (() => {
    const def = OUTCOMES.find((x) => x.id === t.outcome);
    if (!def) return undefined;
    const s = { def, ...outcomeSeries(p.dates, p.byDate, def) };
    p.outcomes.set(t.outcome, s);
    return s;
  })();
  if (!o || !t.andSource) return null;
  const groups = new Map<string, { adj: number[]; raw: number[] }>();
  p.dates.forEach((d, i) => {
    const day = p.byDate.get(d);
    const a = habitOn(day, t.testSource, t.testRule, t.testValue);
    const b = habitOn(day, t.andSource!, t.andRule ?? '', t.andValue ?? '');
    const v = o.adj[i];
    if (a == null || b == null || v == null) return;
    const k = `${a}${b}`;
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
      const z = w.gap / w.se;
      // Sure that together is better than the best single habit.
      sure = phi(better === 'higher' ? z : -z);
    }
  }
  return { cells, ready, sure, together, bestAlone, togetherRaw, bestAloneRaw, better };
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
 */
export function groupChanges(saved: FindingRecord[], now: Finding[], today: IsoDate): Omit<FindingRecord, 'row'>[] {
  const first = saved.length === 0;
  // A kind of finding read for the first time shouldn't flood Today either.
  const seenKinds = new Set(saved.map((r) => kindOfKey(r.key)));
  const byKey = new Map(saved.map((r) => [r.key, r]));
  const out: Omit<FindingRecord, 'row'>[] = [];
  for (const f of now) {
    const r = byKey.get(f.key);
    if (r?.archivedOn) continue;
    if (!r || r.group !== f.group) out.push({ key: f.key, name: findingName(f), group: f.group, since: first || !seenKinds.has(f.kind) ? undefined : today, sure: f.group === 'focus' ? null : f.sure, archivedOn: undefined });
  }
  const live = new Set(now.map((f) => f.key));
  for (const r of saved) if (!live.has(r.key) && !r.archivedOn && r.group) out.push({ ...r, group: '', since: today });
  return out;
}

export function findingName(f: Pick<Finding, 'habit' | 'outcomeLabel' | 'group'>): string {
  return f.group === 'focus' ? f.habit.name : `${f.habit.name} → ${/^[A-Z]{2}/.test(f.outcomeLabel) ? f.outcomeLabel : f.outcomeLabel.charAt(0).toLowerCase() + f.outcomeLabel.slice(1)}`;
}

