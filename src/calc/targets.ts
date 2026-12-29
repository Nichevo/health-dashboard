import { addDays, daysBetween, weekStart, type IsoDate } from '../data/dates';
import { firstSaved, isClock, isOwn, plusMonths, targetsOn, type Goal, type Target } from '../data/targets';
import { isEarned, type Reward } from '../data/rewards';
import type { Model } from '../data/store';
import { goalText, levelText, markOf, measureOf, numberText, readGoal, sameGoal, satisfies, targetMeasures, valueOn, type Mark, type TargetMeasure } from './targetMeasures';
import { mean, median } from './stats';
import { shortDate } from '../ui/format';

// How each target is going: days met, weekly averages, the path to a level,
// holds that pause rather than break, what a month came to, and what looks
// wrong with a target. Everything is worked out from the data; only the
// targets themselves are saved.

/** Two full weeks over ends a hold; anything shorter only pauses it. */
export const RESET_DAYS = 14;
/** This many weeks in a row behind before Today says something. */
export const BEHIND_WEEKS = 3;
/** Losing faster than this (kg a week) usually costs muscle. */
export const TOO_FAST = 1;

export type Status = 'met' | 'close' | 'missed' | 'open' | 'unsure';
export const STATUS_LABEL: Record<Status, string> = { met: 'Met', close: 'Close', missed: 'Missed', open: 'Not due yet', unsure: 'Not sure' };

/** In words: what isn't over yet can still be made up, so that's behind rather than missed. */
export const statusWord = (s: Status, open: boolean) => (s === 'missed' && open ? 'Behind' : STATUS_LABEL[s]);

/** The app's data with what the targets need from it, looked up once. */
export interface TargetData {
  model: Model;
  today: IsoDate;
  measures: TargetMeasure[];
  /** Days off (sick, travel): they count neither way for habits. */
  off: Map<IsoDate, string>;
}

const levels = new WeakMap<Model, Map<string, number | null>>();

export function targetData(model: Model, today: IsoDate): TargetData {
  const off = new Map(model.leftOut);
  for (const c of model.checkins) for (const t of c.tags) if (/^(sick|travel|travelling|holiday|injury)$/i.test(t) && !off.has(c.date)) off.set(c.date, t);
  return { model, today, measures: targetMeasures(model), off };
}

export const measureFor = (x: TargetData, g: Pick<Goal, 'measure'>) => measureOf(x.measures, g.measure);
export const targetText = (x: TargetData, g: Goal) => goalText(measureFor(x, g), g);

/** The level on a day: the average of the last 7 days for what jumps about, the day's own figure for the rest. */
export function levelOn(x: TargetData, key: string, date: IsoDate): number | null {
  const kept = levels.get(x.model) ?? new Map<string, number | null>();
  levels.set(x.model, kept);
  const id = `${key}|${date}`;
  const had = kept.get(id);
  if (had !== undefined) return had;
  const v = measureOf(x.measures, key).smooth
    ? mean(Array.from({ length: 7 }, (_, i) => valueOn(x.model, key, addDays(date, -i))).filter((n): n is number => n != null))
    : valueOn(x.model, key, date);
  kept.set(id, v);
  return v;
}

/** The newest level up to a day, looking back `back` days at most. */
export function lastLevel(x: TargetData, key: string, date: IsoDate, back = 14): number | null {
  for (let i = 0; i <= back; i++) { const v = levelOn(x, key, addDays(date, -i)); if (v != null) return v; }
  return null;
}

// ---------- habits ----------

/** How many days a week it is on a date, with a habit that steps up. */
export function daysNeeded(t: Pick<Target, 'days' | 'steps'>, date: IsoDate): number {
  if (!t.steps.length) return t.days;
  return [...t.steps].reverse().find((s) => s.from <= date)?.days ?? t.steps[0].days;
}

export interface Count { met: number; missed: number; unsure: number; off: number; none: number; days: number }

export function countDays(x: TargetData, g: Pick<Goal, 'measure' | 'dir' | 'value'>, from: IsoDate, to: IsoDate): Count {
  const measure = measureFor(x, g);
  const c: Count = { met: 0, missed: 0, unsure: 0, off: 0, none: 0, days: 0 };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    c.days++;
    const mark = markOf(x.model, measure, g, d, x.today);
    // A sick or travel day that went well still counts.
    if (mark !== 'met' && x.off.has(d)) c.off++;
    else c[mark as Mark]++;
  }
  return c;
}

/** Days a week that met it, out of the days that say something. Null with fewer than `least` of those. */
export function rate(x: TargetData, g: Pick<Goal, 'measure' | 'dir' | 'value'>, from: IsoDate, to: IsoDate, least = 7): number | null {
  const c = countDays(x, g, from, to);
  return c.met + c.missed < least ? null : (c.met / (c.met + c.missed)) * 7;
}

/** The average over the days that say something, days off left out. */
export function average(x: TargetData, key: string, from: IsoDate, to: IsoDate): { avg: number | null; days: number } {
  const measure = measureOf(x.measures, key);
  const vs: number[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (x.off.has(d)) continue;
    const v = valueOn(x.model, key, d);
    // A day that isn't finished, or was hardly logged, would pull the average down.
    if (v == null || (measure.adds && markOf(x.model, measure, { measure: key, dir: 'under', value: Infinity }, d, x.today) === 'unsure')) continue;
    vs.push(v);
  }
  return { avg: mean(vs), days: vs.length };
}

/** `before`: from before the target, so there was nothing to meet yet. */
export interface WeekBar { from: IsoDate; met: number; known: number; need: number | null; before: boolean }
/** Days met in each week (Monday to Sunday), oldest first, up to the week that holds `to`. */
export function weekBars(x: TargetData, t: Target, to: IsoDate, weeks: number): WeekBar[] {
  const last = weekStart(to);
  const start = startOf(x, t);
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(last, -7 * (weeks - 1 - i));
    const end = addDays(from, 6) < to ? addDays(from, 6) : to;
    const c = countDays(x, t, from, end);
    return { from, met: c.met, known: c.met + c.missed, need: t.kind === 'days' ? daysNeeded(t, end) : null, before: end < start };
  });
}

/** The best 28 days in a row for it, in days a week. */
export function bestFourWeeks(x: TargetData, g: Pick<Goal, 'measure' | 'dir' | 'value'>, from: IsoDate): { rate: number; to: IsoDate } | null {
  const measure = measureFor(x, g);
  const n = daysBetween(from, x.today) + 1;
  const met = Array.from({ length: n }, (_, i) => (markOf(x.model, measure, g, addDays(from, i), x.today) === 'met' ? 1 : 0));
  let best = 0, end = -1, run = 0;
  met.forEach((v, i) => { run += v - (i >= 28 ? met[i - 28] : 0); if (i >= 27 && run > best) { best = run; end = i; } });
  return end < 0 ? null : { rate: best / 4, to: addDays(from, end) };
}

// ---------- reaching a level ----------

/** Things you tick yourself: how many by a date. */
export const doneBy = (t: Pick<Target, 'done'>, date: IsoDate) => t.done.filter((d) => d <= date).length;

const startOf = (x: TargetData, t: Target): IsoDate => {
  if (t.from) return t.from;
  const year = `${t.year}-01-01`;
  const set = firstSaved(x.model.targets, t.id);
  return set > year && set !== '9999-12-31' ? set : year;
};
export { startOf as targetStart };

const reachedCache = new WeakMap<Model, Map<string, IsoDate | null>>();
/** The first day from `from` on that the level was there. */
export function reachedOn(x: TargetData, g: Pick<Goal, 'measure' | 'dir' | 'value'>, from: IsoDate, to: IsoDate): IsoDate | null {
  const kept = reachedCache.get(x.model) ?? new Map<string, IsoDate | null>();
  reachedCache.set(x.model, kept);
  const id = [g.measure, g.dir, g.value, from, to].join('|');
  if (kept.has(id)) return kept.get(id)!;
  let hit: IsoDate | null = null;
  for (let d = from; d <= to && d <= x.today; d = addDays(d, 1)) {
    const v = levelOn(x, g.measure, d);
    if (v != null && satisfies(g, v)) { hit = d; break; }
  }
  kept.set(id, hit);
  return hit;
}

export interface PathPoint { date: IsoDate; value: number; id?: string }

/**
 * The line you'd follow: from where you were when you set the plan, straight
 * to each step in turn. The steps are the year's targets to reach the same
 * measure by a date.
 */
export function pathOf(x: TargetData, targets: Target[], measure: string): PathPoint[] {
  const steps = targets.filter((t) => t.measure === measure && t.kind === 'once' && t.by).sort((a, b) => (a.by! < b.by! ? -1 : 1));
  if (!steps.length) return [];
  const set = steps.map((t) => firstSaved(x.model.targets, t.id)).sort()[0];
  const from = set === '9999-12-31' ? x.today : set;
  const at = lastLevel(x, measure, from, 30) ?? lastLevel(x, measure, x.today, 60);
  if (at == null) return [];
  return [{ date: from, value: at }, ...steps.filter((t) => t.by! > from).map((t) => ({ date: t.by!, value: t.value, id: t.id }))];
}

export function pathAt(path: PathPoint[], date: IsoDate): number | null {
  if (path.length < 2 || date < path[0].date) return null;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (date <= b.date) return a.value + ((b.value - a.value) * daysBetween(a.date, date)) / Math.max(1, daysBetween(a.date, b.date));
  }
  return path[path.length - 1].value;
}

/** When the path first gets to a level (null when it doesn't go that far). */
export function pathReaches(path: PathPoint[], value: number, dir: Goal['dir']): IsoDate | null {
  const there = (v: number) => (dir === 'under' ? v <= value : v >= value);
  if (!path.length) return null;
  if (there(path[0].value)) return path[0].date;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (there(b.value)) return addDays(a.date, Math.ceil(((a.value - value) / (a.value - b.value)) * daysBetween(a.date, b.date)));
  }
  return null;
}

// ---------- holding a level ----------

export interface Hold {
  state: 'waiting' | 'counting' | 'paused' | 'done';
  /** The first day of this count. */
  since: IsoDate | null;
  counted: number;
  total: number;
  /** The day it was done, or will be if nothing goes over. */
  end: IsoDate | null;
  /** Days over in the pause that is going on now. */
  over: number;
  /** Days the count stood still, and the days it started again, over the whole hold. */
  pauses: IsoDate[];
  resets: IsoDate[];
}

/**
 * Counts the days a level was held, by the 7-day average. A stretch over it
 * stands the count still; only two full weeks over start it again. A hold with
 * a start of its own (one that was already going) counts from that day.
 */
export function holdOf(x: TargetData, g: Goal, from: IsoDate, to: IsoDate, given: boolean): Hold {
  const end = to < x.today ? to : x.today;
  const h: Hold = { state: 'waiting', since: null, counted: 0, total: 0, end: null, over: 0, pauses: [], resets: [] };
  const full = (since: IsoDate) => daysBetween(since, plusMonths(since, g.months));
  let settled = !given;
  let known: number | null = null, gap = 0;
  for (let d = from; d <= end; d = addDays(d, 1)) {
    const v = levelOn(x, g.measure, d);
    if (v != null) { known = v; gap = 0; } else gap++;
    // No reading for two weeks says nothing either way, so the count waits.
    const ok = known != null && gap <= RESET_DAYS && satisfies(g, known);
    if (ok) settled = true;
    // The start you gave stands, even while the average was still catching up.
    if (ok || (!settled && daysBetween(from, d) < RESET_DAYS)) {
      if (!h.since) { h.since = d; h.total = full(d); }
      h.over = 0;
      h.counted++;
      h.state = 'counting';
      if (h.counted > h.total) { h.counted = h.total; h.state = 'done'; h.end = d; return h; }
    } else if (h.since) {
      h.over++;
      h.state = 'paused';
      h.pauses.push(d);
      if (h.over >= RESET_DAYS && gap <= RESET_DAYS) { h.resets.push(d); h.since = null; h.counted = 0; h.over = 0; h.state = 'waiting'; }
    }
  }
  // Today is day 0 of the count on the day it starts: 25 October to 25 April is six months.
  h.counted = Math.max(0, h.counted - 1);
  if (h.since) h.end = addDays(end, h.total - h.counted);
  return h;
}
export const holdFor = (x: TargetData, t: Target, to: IsoDate = x.today) => holdOf(x, t, startOf(x, t), to, !!t.from);

// ---------- what a stretch came to ----------

export interface Verdict {
  status: Status;
  /** The figure, such as "3.4 days a week". */
  figure: string;
  /** Anything to know about it, such as days that weren't counted. */
  note: string;
}

/** Slightly missed counts as close: within a day a week, or a twentieth of the number (20 minutes for a time). */
export const CLOSE_DAYS = 1;
const closeBy = (g: Goal) => (isClock(g.measure) ? 20 : Math.abs(g.value) * 0.05);

const per = (m: TargetMeasure, n: number) => `${(Math.round(n * 10) / 10).toLocaleString('en-NZ')} ${m.night ? 'night' : 'day'}${Math.round(n * 10) === 10 ? '' : 's'} a week`;

function skipped(c: Count): string {
  const parts = [c.off ? `${c.off} sick or travel day${c.off === 1 ? '' : 's'} left out` : '', c.unsure ? `${c.unsure} day${c.unsure === 1 ? '' : 's'} not sure` : ''].filter(Boolean);
  return parts.join(', ');
}

/** How a target did from one date to another, by the version of it you pass in. `targets` are the year's targets at the time, for the path. */
export function judge(x: TargetData, t: Target, targets: Target[], period: { from: IsoDate; to: IsoDate }): Verdict {
  const measure = measureFor(x, t);
  const start = startOf(x, t);
  const from = period.from > start ? period.from : start;
  const to = period.to < x.today ? period.to : x.today;
  if (from > to && t.kind !== 'hold') return { status: 'open', figure: '', note: start > to ? `Starts ${shortDate(start)}` : '' };
  const span = daysBetween(from, to) + 1;

  if (t.kind === 'days') {
    const c = countDays(x, t, from, to);
    const known = c.met + c.missed;
    const note = skipped(c);
    if (!known || known < Math.min(4, span)) return { status: span < 7 ? 'open' : 'unsure', figure: known ? `${c.met} of ${known} days` : '', note: note || (span < 7 ? 'Only just started' : 'Too little logged') };
    const week = (c.met / known) * 7;
    // The days a week it was on average, when it steps up part-way.
    const need = mean(Array.from({ length: span }, (_, i) => daysNeeded(t, addDays(from, i))))!;
    if (span < 7) return { status: 'open', figure: `${c.met} of ${known} days so far`, note };
    if (known < span * 0.4 - c.off) return { status: 'unsure', figure: per(measure, week), note: note || `Only ${known} of ${span} days logged` };
    return { status: week >= need - 0.05 ? 'met' : week >= need - CLOSE_DAYS - 0.05 ? 'close' : 'missed', figure: per(measure, week), note };
  }

  if (t.kind === 'avg') {
    const a = average(x, t.measure, from, to);
    if (a.avg == null || a.days < Math.min(3, span)) return { status: span < 7 ? 'open' : 'unsure', figure: '', note: 'Too little logged' };
    const off = t.dir === 'under' ? a.avg - t.value : t.value - a.avg;
    return { status: satisfies(t, a.avg) ? 'met' : off <= closeBy(t) ? 'close' : 'missed', figure: `${numberText(measure, a.avg, measure.dp)} on average`, note: '' };
  }

  if (t.kind === 'hold') {
    const h = holdFor(x, t, to);
    const inside = (ds: IsoDate[]) => ds.filter((d) => d >= period.from && d <= to).length;
    const figure = h.state === 'done' ? `Done ${shortDate(h.end)}` : h.since ? `Day ${h.counted} of ${h.total}` : 'Not started';
    if (inside(h.resets)) return { status: 'missed', figure, note: 'Over for 2 full weeks, so the count starts again' };
    if (h.state === 'done') return { status: 'met', figure, note: '' };
    if (!h.since) return { status: 'open', figure, note: 'Starts the day you get there' };
    const p = inside(h.pauses);
    return { status: p ? 'close' : 'met', figure, note: p ? `Paused for ${p} day${p === 1 ? '' : 's'}` : '' };
  }

  // Reach it once.
  if (isOwn(t.measure)) {
    const n = doneBy(t, to);
    const figure = `${n} of ${t.value}`;
    if (n >= t.value) return { status: 'met', figure, note: '' };
    const end = t.by ?? `${t.year}-12-31`;
    if (end <= to) return { status: 'missed', figure, note: '' };
    const due = (t.value * daysBetween(start, to)) / Math.max(1, daysBetween(start, end));
    return { status: n >= due - 1 ? 'met' : n >= due * 0.75 - 1 ? 'close' : 'missed', figure, note: `${Math.floor(due)} by now would be on track` };
  }
  const now = lastLevel(x, t.measure, to);
  const there = reachedOn(x, t, start, to);
  const figure = now == null ? '' : `${numberText(measure, now, measure.dp)}${measure.smooth ? ', 7-day average' : ''}`;
  if (there) {
    const still = now == null || satisfies(t, now);
    return { status: still ? 'met' : 'close', figure, note: there >= period.from ? `Reached ${shortDate(there)}` : still ? '' : `Reached ${shortDate(there)}, over it again now` };
  }
  if (now == null) return { status: 'unsure', figure: '', note: 'Nothing recorded lately' };
  if (!t.by) return { status: 'open', figure, note: 'No date set' };
  if (t.by <= to) return { status: Math.abs(now - t.value) <= Math.abs(t.value) * 0.01 ? 'close' : 'missed', figure, note: `Due ${shortDate(t.by)}` };
  // Only the next step is judged on the way there; later ones aren't due yet.
  const next = targets.filter((o) => o.measure === t.measure && o.kind === 'once' && o.by && o.by > to && !reachedOn(x, o, startOf(x, o), to)).sort((a, b) => (a.by! < b.by! ? -1 : 1))[0];
  if (next && next.id !== t.id) return { status: 'open', figure: '', note: `Due ${shortDate(t.by)}` };
  const plan = pathAt(pathOf(x, targets, t.measure), to);
  if (plan == null) return { status: 'open', figure, note: `Due ${shortDate(t.by)}` };
  const over = t.dir === 'under' ? now - plan : plan - now;
  const slack = Math.max(Math.abs(t.value) * 0.01, 0.1);
  return {
    status: over <= slack * 0.3 ? 'met' : over <= slack ? 'close' : 'missed', figure,
    note: `${over <= slack * 0.3 ? 'On' : 'Behind'} the path${over <= slack * 0.3 ? '' : `, ${numberText(measure, plan, measure.dp)} by then`}`,
  };
}

// ---------- weight in particular ----------

/** Change a week over the last 4 weeks: the straight line that fits the readings best, so one odd day at either end matters little. */
export function pace(x: TargetData, key: string, to: IsoDate = x.today): number | null {
  const ps: [number, number][] = [];
  for (let i = 0; i < 28; i++) { const v = valueOn(x.model, key, addDays(to, i - 27)); if (v != null) ps.push([i, v]); }
  if (ps.length < 8 || ps[ps.length - 1][0] - ps[0][0] < 14) return null;
  const mx = mean(ps.map((p) => p[0]))!, my = mean(ps.map((p) => p[1]))!;
  return (ps.reduce((a, [i, v]) => a + (i - mx) * (v - my), 0) / ps.reduce((a, [i]) => a + (i - mx) ** 2, 0)) * 7;
}

/** The most you've lost a week over any 16 weeks, past journeys included. */
const paces = new WeakMap<Model, ReturnType<typeof findPace>>();
export function bestPace(x: TargetData) {
  if (!paces.has(x.model)) paces.set(x.model, findPace(x));
  return paces.get(x.model)!;
}
function findPace(x: TargetData): { perWeek: number; year: number } | null {
  const by = new Map<IsoDate, number>();
  for (const h of x.model.history) if (h.weight != null && h.weight > 40 && h.weight < 200) by.set(h.date, h.weight);
  for (const d of x.model.days) { const v = valueOn(x.model, 'weight', d.date); if (v != null) by.set(d.date, v); }
  const at = (d: IsoDate) => {
    const vs = Array.from({ length: 7 }, (_, i) => by.get(addDays(d, i - 3))).filter((v): v is number => v != null);
    return vs.length >= 2 ? mean(vs) : null;
  };
  let best: { perWeek: number; year: number } | null = null;
  for (const d of by.keys()) {
    const a = at(d), b = at(addDays(d, 112));
    if (a == null || b == null) continue;
    const perWeek = (a - b) / 16;
    if (perWeek > 0 && perWeek > (best?.perWeek ?? 0)) best = { perWeek, year: Number(d.slice(0, 4)) };
  }
  return best;
}

// ---------- what looks wrong ----------

export interface Check { tone: 'good' | 'warn' | 'bad' | ''; title: string; text: string; /** It can't be saved like this. */ stop?: true; /** One tap that fixes it. */ fix?: { label: string; change: Partial<Target> } }

const kg = (n: number) => `${Math.abs(n).toFixed(2)} kg`;

/** What to know about a target before you save it. `others` are the year's other targets. */
export function checksFor(x: TargetData, t: Target, others: Target[]): Check[] {
  const measure = measureFor(x, t);
  const out: Check[] = [];
  const from28 = addDays(x.today, -28);
  if (!Number.isFinite(t.value)) return [{ tone: 'bad', title: 'It needs a number', text: '', stop: true }];
  if (t.by && t.by <= x.today && t.kind === 'once') out.push({ tone: 'warn', title: 'That date has passed', text: 'Pick a later one to keep aiming for it.' });
  if (t.kind === 'once' && isOwn(t.measure)) return [...out, { tone: '', title: 'You tick this one yourself', text: 'It isn\'t in your data, so it gets a button on the Targets page.' }];

  if (t.kind === 'once' || t.kind === 'hold') {
    const now = lastLevel(x, t.measure, x.today, 30);
    if (now == null) return [...out, { tone: '', title: 'Nothing recorded lately', text: `There's no ${measure.label.toLowerCase()} in the last month to compare with.` }];
    const all = [...others, t];
    if (t.kind === 'once' && t.by) {
      const steps = all.filter((o) => o.measure === t.measure && o.kind === 'once' && o.by).sort((a, b) => (a.by! < b.by! ? -1 : 1));
      const i = steps.indexOf(t);
      const before = steps[i - 1];
      const same = steps.find((o) => o !== t && o.by === t.by);
      const lower = (a: number, b: number) => (t.dir === 'under' ? a < b : a > b);
      if (same) return [...out, { tone: 'bad', title: 'Two steps on the same date', text: 'Give this one another date.', stop: true }];
      const wrong = steps.find((o, j) => j < i && !lower(t.value, o.value)) ?? steps.find((o, j) => j > i && !lower(o.value, t.value));
      if (wrong) return [...out, { tone: 'bad', title: 'The steps are out of order', text: `${levelText(measure, wrong)} by ${shortDate(wrong.by)} doesn't go with this one: each step has to go further than the one before it.`, stop: true }];
      if (satisfies(t, now)) return [...out, { tone: 'good', title: 'You are there now', text: `It's ${numberText(measure, now, measure.dp)} at the moment. A hold would keep it that way.` }];
      const a = before && before.by! > x.today ? { value: before.value, date: before.by! } : { value: now, date: x.today };
      const weeks = daysBetween(a.date, t.by) / 7;
      if (t.measure === 'weight' && t.dir === 'under' && weeks > 0) {
        const need = (a.value - t.value) / weeks;
        const best = bestPace(x);
        const compare = best ? ` Your best 16 weeks, in ${best.year}, went at ${kg(best.perWeek)} a week.` : '';
        if (need > TOO_FAST) out.push({ tone: 'bad', title: 'Too fast', text: `Needs ${kg(need)} a week. More than about 1 kg a week usually costs muscle. A later date or a higher number fixes it.` });
        else if (best && need > best.perWeek) out.push({ tone: 'warn', title: 'Faster than you have managed', text: `Needs ${kg(need)} a week.${compare}` });
        else out.push({ tone: 'good', title: 'The pace is realistic', text: `Needs ${kg(need)} a week.${compare}` });
        const h = x.model.settings.heightM;
        if (h && t.value / h ** 2 < 18.5) out.push({ tone: 'bad', title: 'Below a healthy weight', text: `Your BMI would be ${(t.value / h ** 2).toFixed(1)}.` });
      } else out.push({ tone: '', title: `${numberText(measure, Math.abs(now - t.value), measure.dp)} away`, text: `It's ${numberText(measure, now, measure.dp)} now${weeks > 0 ? `, with ${Math.round(weeks)} weeks to go` : ''}.` });
      return out;
    }
    if (satisfies(t, now)) out.push({ tone: 'good', title: 'You are there now', text: `It's ${numberText(measure, now, measure.dp)}${t.kind === 'hold' ? ', so the count starts right away' : ''}.` });
    else {
      const d = pathReaches(pathOf(x, others, t.measure), t.value, t.dir);
      if (d) out.push({ tone: 'good', title: 'It fits your steps', text: `Your path gets there about ${dateText(d)}${t.kind === 'hold' ? `, so ${t.months} months end about ${dateText(plusMonths(d, t.months))}` : ''}.` });
      else out.push({ tone: '', title: 'No date for it yet', text: `It's ${numberText(measure, now, measure.dp)} now, and none of your steps go that far.` });
    }
    return out;
  }

  // Habits.
  if (t.kind === 'avg') {
    const a = average(x, t.measure, from28, x.today).avg;
    if (a == null) return [...out, { tone: '', title: 'Nothing recorded lately', text: '' }];
    const far = Math.abs(a - t.value) / Math.max(1e-9, Math.abs(isClock(t.measure) ? 240 : t.value));
    out.push(satisfies(t, a) ? { tone: 'good', title: 'You already do this', text: `Your 4-week average is ${numberText(measure, a, measure.dp)}. It will hold you steady, not stretch you.` }
      : { tone: far > 0.25 ? 'warn' : 'good', title: far > 0.25 ? 'A big jump from now' : 'A fair stretch', text: `Your 4-week average is ${numberText(measure, a, measure.dp)}.` });
  } else {
    const r = rate(x, t, from28, x.today);
    if (r == null) out.push({ tone: '', title: 'Too little logged to compare', text: 'There are fewer than 7 days with this in the last 4 weeks.' });
    else if (r >= t.days) out.push({ tone: 'good', title: 'You already do this', text: `${cap(per(measure, r))} over the last 4 weeks. It will hold you steady, not stretch you.` });
    else if (t.days - r > 2.5 && !t.steps.length) {
      const steps = stepUp(r, t.days, startOf(x, { ...t, from: t.from ?? null }) > x.today ? startOf(x, t) : x.today);
      out.push({ tone: 'warn', title: 'A big jump from now', text: `${cap(per(measure, r))} over the last 4 weeks. Stepping up a day at a time is more likely to stick.`, fix: { label: `Step up: ${steps.map((s) => s.days).join(', ')} days`, change: { steps } } });
    } else out.push({ tone: 'good', title: 'A fair stretch', text: `${cap(per(measure, r))} over the last 4 weeks${t.steps.length ? `, starting at ${t.steps[0].days}` : ''}.` });
  }
  out.push(...fits(x, t, others));
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const dateText = (d: IsoDate) => `${shortDate(d)} ${d.slice(0, 4)}`;

/** A day more each month: 2, 3, 4 days a week. */
export function stepUp(now: number, to: number, from: IsoDate): { from: IsoDate; days: number }[] {
  const first = Math.min(to, Math.max(1, Math.ceil(now) + (Number.isInteger(now) ? 1 : 0)));
  const month = from.slice(8) === '01' ? from : `${plusMonths(from, 1).slice(0, 8)}01`;
  return Array.from({ length: to - first + 1 }, (_, i) => ({ days: first + i, from: i ? plusMonths(`${month.slice(0, 8)}01`, from === month ? i : i - 1) : from }));
}

/** Whether habits work against each other. */
function fits(x: TargetData, t: Target, others: Target[]): Check[] {
  const out: Check[] = [];
  const pair = (key: string) => (t.measure === key ? t : others.find((o) => o.measure === key && (o.kind === 'days' || o.kind === 'avg')));
  const bed = pair('oura.bedEve'), sleep = pair('oura.sleepHours');
  if (bed && sleep && (t === bed || t === sleep)) {
    const nights = x.model.nights.filter((n) => n.up != null).slice(-60);
    const wake = median(nights.map((n) => Math.round((n.up! % 1) * 1440)));
    const lost = median(x.model.oura.days.slice(-60).map((d) => (d.inBedMin != null && d.sleepMin != null ? d.inBedMin - d.sleepMin : null)).filter((v): v is number => v != null && v >= 0));
    if (wake != null && lost != null && nights.length >= 14) {
      const last = wake + 720 - sleep.value * 60 - lost;
      if (bed.value > last + 5) {
        const bedM = measureOf(x.measures, 'oura.bedEve');
        out.push({ tone: 'bad', title: 'Sleep and bedtime don\'t fit together', text: `You usually wake about ${numberText(bedM, wake - 720)} and spend about ${Math.round(lost)} minutes awake in bed. For ${numberText(measureOf(x.measures, 'oura.sleepHours'), sleep.value)} asleep you need to be in bed by ${numberText(bedM, last)}.` });
      }
    }
  }
  const carbs = pair('food.netCarbs'), keto = pair('ketosis');
  if (carbs && keto && carbs.dir === 'under' && keto.dir === 'over' && (t === carbs || t === keto)) {
    // Days at or under the carbs you set: how often was ketosis at the level the next morning?
    let n = 0, hit = 0;
    for (let i = 1; i <= 180; i++) {
      const d = addDays(x.today, -i);
      const c = valueOn(x.model, 'food.netCarbs', d), k = valueOn(x.model, 'ketosis', addDays(d, 1));
      if (c == null || k == null || c >= carbs.value || c < carbs.value * 0.6) continue;
      n++;
      if (k >= keto.value) hit++;
    }
    if (n >= 8 && hit / n < 0.4) out.push({ tone: 'warn', title: 'These two may work against each other', text: `After ${n} days a little under ${carbs.value} g, your ketosis reached ${keto.value} only ${hit} times. A lower carb number would help the ketosis one.` });
  }
  if (t.measure === 'protein' && t.dir === 'over') {
    const w = lastLevel(x, 'weight', x.today, 30);
    if (w != null) out.push({ tone: t.value / w < 1 ? 'warn' : '', title: `${(t.value / w).toFixed(1)} g for each kg you weigh`, text: 'Studies of people losing weight mostly use 1.2 to 1.6 g for each kg to protect muscle. Ask your doctor first if you have kidney trouble.' });
  }
  return out;
}

// ---------- on the Targets page and Today ----------

/** The year's targets now, in the order the page shows them: steps by date, holds, habits. */
export function currentTargets(model: Model, year: number, today: IsoDate): Target[] {
  const order = { once: 0, hold: 1, days: 2, avg: 2 };
  return targetsOn(model.targets, year, today).sort((a, b) => order[a.kind] - order[b.kind] || (a.by ?? '9999') .localeCompare(b.by ?? '9999') || (a.measure === b.measure ? 0 : a.id.localeCompare(b.id, undefined, { numeric: true })));
}

export interface Behind { target: Target; weeks: number }
/** Targets that were missed in each of the last three full weeks. */
export function behindFor(x: TargetData, targets: Target[]): Behind[] {
  const monday = weekStart(x.today);
  return targets.flatMap((t) => {
    if (t.kind === 'hold' || addDays(monday, -7 * BEHIND_WEEKS) < startOf(x, t)) return [];
    let weeks = 0;
    while (weeks < 12) {
      const from = addDays(monday, -7 * (weeks + 1));
      if (from < startOf(x, t) || judge(x, t, targets, { from, to: addDays(from, 6) }).status !== 'missed') break;
      weeks++;
    }
    return weeks >= BEHIND_WEEKS ? [{ target: t, weeks }] : [];
  });
}

export interface WeekNeed { target: Target; met: number; need: number; left: number; text: string; done: boolean; possible: boolean }
/** This week, for each days-a-week target: how many more, and how many days are left for it. */
export function thisWeek(x: TargetData, targets: Target[]): WeekNeed[] {
  const from = weekStart(x.today);
  return targets.filter((t) => t.kind === 'days' && startOf(x, t) <= x.today).map((t) => {
    const measure = measureFor(x, t);
    const start = startOf(x, t) > from ? startOf(x, t) : from;
    const c = countDays(x, t, start, x.today);
    const today = markOf(x.model, measure, t, x.today, x.today);
    // Today is still open unless it's settled already.
    const left = 6 - daysBetween(from, x.today) + (today === 'met' || today === 'missed' ? 0 : 1);
    const need = Math.min(daysNeeded(t, x.today), daysBetween(start, addDays(from, 6)) + 1);
    const more = need - c.met;
    const unit = (n: number) => `${n} ${measure.night ? 'night' : 'day'}${n === 1 ? '' : 's'}`;
    return {
      target: t, met: c.met, need, left, done: more <= 0, possible: more <= left,
      text: more <= 0 ? `done, ${c.met} of ${need}` : more <= left ? `${more} more needed, ${unit(left)} left` : `${c.met} of ${need}, ${unit(left)} left`,
    };
  });
}

export interface Problem { key: string; tone: 'warn' | 'bad' | 'good' | ''; title: string; text: string; targetId?: string; add?: Partial<Target> }

/** Things to look at on the Targets page: weight going the wrong way, a hold about to pause, a level slipping back. */
export function problemsFor(x: TargetData, targets: Target[]): Problem[] {
  const out: Problem[] = [];
  const now = lastLevel(x, 'weight', x.today);
  const p = pace(x, 'weight');
  const step = targets.find((t) => t.kind === 'once' && t.measure === 'weight' && t.dir === 'under' && t.by && t.by > x.today && (now == null || !satisfies(t, now)));
  if (step && now != null && p != null) {
    const need = (now - step.value) / (daysBetween(x.today, step.by!) / 7);
    if (p > 0.1) {
      const a = average(x, 'food.netCarbs', addDays(x.today, -27), x.today), b = average(x, 'food.netCarbs', addDays(x.today, -55), addDays(x.today, -28));
      const carbs = a.avg != null && b.avg != null && a.days >= 14 && b.days >= 14 && a.avg > b.avg * 1.25 ? ` Net carbs went from about ${Math.round(b.avg)} g a day to about ${Math.round(a.avg)} g over the same weeks.` : '';
      out.push({ key: 'rising', tone: 'bad', title: 'Weight has been rising', text: `Up about ${kg(p)} a week over the last 4 weeks. ${levelText(measureFor(x, step), step)} by ${shortDate(step.by)} needs it going down ${kg(need)} a week.${carbs}`, targetId: step.id });
    } else if (need > TOO_FAST) out.push({ key: 'fast', tone: 'bad', title: 'The next step is getting steep', text: `${levelText(measureFor(x, step), step)} by ${shortDate(step.by)} now needs ${kg(need)} a week. More than about 1 kg a week usually costs muscle.`, targetId: step.id });
  }
  for (const t of targets.filter((o) => o.kind === 'hold')) {
    const h = holdFor(x, t);
    const v = lastLevel(x, t.measure, x.today);
    if (!h.since || v == null || h.state === 'done') continue;
    const measure = measureFor(x, t);
    const room = t.dir === 'under' ? t.value - v : v - t.value;
    if (h.state === 'paused') out.push({ key: `hold-${t.id}`, tone: 'warn', title: `${cap(levelText(measure, t))}: the count is paused`, text: `Your average is ${numberText(measure, -room, measure.dp)} over, for ${h.over} day${h.over === 1 ? '' : 's'} now. The ${h.counted} days you have stay. Only 2 full weeks over would start it again.`, targetId: t.id });
    else if (room < t.value * 0.005) out.push({ key: `hold-${t.id}`, tone: 'warn', title: `${cap(levelText(measure, t))}: close to pausing`, text: `Your average has ${numberText(measure, room, measure.dp)} to spare.`, targetId: t.id });
  }
  out.push(...guard(x, targets));
  for (const b of behindFor(x, targets)) if (b.target.measure !== 'weight') out.push({ key: `behind-${b.target.id}`, tone: 'warn', title: `Behind for ${b.weeks} weeks`, text: `${targetText(x, b.target)}. ${b.target.kind === 'once' ? 'More time, or a smaller number, may fit better.' : "A smaller number that you make beats a bigger one that you don't."}`, targetId: b.target.id });
  return out;
}

/** After a step: keep it. Offers a hold, and says so early when the average climbs back. */
export function guard(x: TargetData, targets: Target[]): Problem[] {
  const got = targets.filter((t) => t.kind === 'once' && t.measure === 'weight' && t.dir === 'under').map((t) => ({ t, on: reachedOn(x, t, startOf(x, t), x.today) })).filter((r) => r.on).sort((a, b) => a.t.value - b.t.value)[0];
  if (!got) return [];
  const out: Problem[] = [];
  const now = lastLevel(x, 'weight', x.today);
  let low = Infinity;
  for (let d = got.on!; d <= x.today; d = addDays(d, 1)) low = Math.min(low, levelOn(x, 'weight', d) ?? Infinity);
  const before = lastLevel(x, 'weight', addDays(x.today, -14));
  if (now != null && before != null && now - low >= 1 && now > before) out.push({ key: 'regain', tone: 'warn', title: 'Weight is coming back', text: `Your average is ${(now - low).toFixed(1)} kg above its lowest since you got under ${got.t.value} kg. Easier to turn now than later.`, targetId: got.t.id });
  if (!targets.some((t) => t.kind === 'hold' && t.measure === 'weight' && t.value <= got.t.value)) out.push({ key: 'offer', tone: 'good', title: `You got under ${got.t.value} kg`, text: 'Hold it so it stays off: one heavy morning won\'t count against you.', add: { measure: 'weight', dir: 'under', value: got.t.value, kind: 'hold', months: 6, from: got.on } });
  return out;
}

// ---------- rewards ----------

export interface RewardState {
  reward: Reward;
  goal: Goal | null;
  /** The target it belongs to, when one is about the same thing. */
  target: Target | null;
  earnedOn: IsoDate | null;
  /** When your path gets there. */
  eta: IsoDate | null;
}

export function rewardStates(x: TargetData, rewards: Reward[], targets: Target[]): RewardState[] {
  return rewards.map((reward) => {
    const goal = readGoal(x.measures, reward.achievement);
    const target = goal ? targets.find((t) => sameGoal(t, goal)) ?? null : null;
    const from = `${reward.year}-01-01`;
    if (!goal || isEarned(reward)) return { reward, goal, target, earnedOn: null, eta: null };
    let earnedOn: IsoDate | null = null, eta: IsoDate | null = null;
    if (goal.kind === 'hold') {
      const h = target ? holdFor(x, target) : holdOf(x, goal, from, x.today, false);
      if (h.state === 'done') earnedOn = h.end;
      else if (h.end) eta = h.end;
      else { const d = pathReaches(pathOf(x, targets, goal.measure), goal.value, goal.dir); eta = d && plusMonths(d, goal.months); }
    } else if (goal.kind === 'once') {
      if (isOwn(goal.measure)) {
        const t = target ?? targets.find((o) => o.measure.toLowerCase() === goal.measure.toLowerCase()) ?? null;
        const done = t ? [...t.done].sort() : [];
        earnedOn = done[goal.value - 1] ?? null;
      } else {
        earnedOn = reachedOn(x, goal, target ? startOf(x, target) : from, x.today);
        if (!earnedOn) eta = pathReaches(pathOf(x, targets, goal.measure), goal.value, goal.dir);
      }
    } else earnedOn = keptMonths(x, { ...asTarget(goal, reward.year), from: target ? startOf(x, target) : from }, goal.months); // by the full number, also while the target still steps up
    return { reward, goal, target, earnedOn, eta };
  });
}

/** A goal without a target of its own, as one. */
export const asTarget = (g: Goal, year: number): Target => ({ ...g, id: '', year, from: `${year}-01-01`, by: null, steps: [], done: [], saved: `${year}-01-01`, dropped: false, note: '', row: 0 });

/** The day a habit had been met (or close) for so many full months in a row. */
function keptMonths(x: TargetData, t: Target, months: number): IsoDate | null {
  let run = 0;
  const start = startOf(x, t);
  for (let from = start.slice(8) === '01' ? start : `${plusMonths(start, 1).slice(0, 8)}01`; ; from = plusMonths(from, 1)) {
    const to = addDays(plusMonths(from, 1), -1);
    if (to >= x.today) return null;
    const { status } = judge(x, t, [t], { from, to });
    // A month with too little logged doesn't break it, but doesn't count either.
    if (status === 'met' || status === 'close') run++; else if (status === 'missed') run = 0;
    if (run >= months) return to;
  }
}

// ---------- reviews ----------

export interface MonthMark extends Verdict { month: string; target: Target }

/** The year's targets with how each did every month, each month by the targets as they were at its end. */
export function yearView(x: TargetData, year: number): { id: string; target: Target; months: (Verdict | null)[] }[] {
  const ids = new Map<string, { id: string; target: Target; months: (Verdict | null)[] }>();
  for (let m = 0; m < 12; m++) {
    const from = `${year}-${String(m + 1).padStart(2, '0')}-01`;
    if (from > x.today) break;
    const end = addDays(plusMonths(from, 1), -1);
    const at = targetsOn(x.model.targets, year, end < x.today ? end : x.today);
    for (const t of at) {
      const r = ids.get(t.id) ?? { id: t.id, target: t, months: Array<Verdict | null>(12).fill(null) };
      r.target = t;
      r.months[m] = judge(x, t, at, { from, to: end });
      ids.set(t.id, r);
    }
  }
  return [...ids.values()];
}

/** The versions of a target saved in a period, after its first: "Number changed from 95 to 96". */
export function changesIn(x: TargetData, all: Target[], id: string, from: IsoDate, to: IsoDate): { saved: IsoDate; text: string }[] {
  const vs = all.filter((t) => t.id === id).sort((a, b) => (a.saved < b.saved ? -1 : a.saved > b.saved ? 1 : a.row - b.row));
  return vs.flatMap((t, i) => {
    if (!i || t.saved < from || t.saved > to) return [];
    const was = vs[i - 1];
    const text = t.dropped ? 'Dropped' : [targetText(x, t) !== targetText(x, was) ? `Changed from "${targetText(x, was)}" to "${targetText(x, t)}"` : '', t.by !== was.by && t.by ? `Date moved to ${dateText(t.by)}` : ''].filter(Boolean).join('. ');
    return text ? [{ saved: t.saved, text }] : [];
  });
}

/** A number for next year, from how the last 8 weeks went. */
export function suggestNext(x: TargetData, t: Target): Partial<Target> | null {
  const from = addDays(x.today, -55);
  if (t.kind === 'days') {
    const r = rate(x, t, from, x.today);
    return r == null ? null : { days: Math.min(7, Math.max(1, r >= t.days ? t.days : Math.ceil(r))) };
  }
  if (t.kind === 'avg') {
    const a = average(x, t.measure, from, x.today).avg;
    const step = measureFor(x, t).step;
    return a == null || satisfies(t, a) ? null : { value: Math.round((a + t.value) / 2 / step) * step };
  }
  return null;
}
