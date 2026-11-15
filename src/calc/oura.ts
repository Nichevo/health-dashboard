import { addDays, daysBetween, isoToSerial, weekStart, type IsoDate } from '../data/dates';
import type { OuraDay, Workout } from '../data/oura';
import type { DayRow } from '../data/tracking';
import { mean, median } from './stats';

// Sleep, activity and heart-rate figures from the Oura tabs. Every "last 7"
// figure is compared with the 7 before it and with the baseline period from
// Settings, when one is set.

export interface Compare {
  now: number | null;
  prev: number | null;
  base: number | null;
  n: number;
}

type Getter<T> = (x: T) => number | null;

function inRange<T extends { date: IsoDate }>(xs: T[], from: IsoDate, to: IsoDate): T[] {
  return xs.filter((x) => x.date >= from && x.date <= to);
}

const vals = <T>(xs: T[], get: Getter<T>) => xs.map(get).filter((v): v is number => v != null);

/** Last 7 days ending `end`, the 7 before, and the baseline period. */
export function compare<T extends { date: IsoDate }>(xs: T[], get: Getter<T>, end: IsoDate, baseline?: { start?: IsoDate; end?: IsoDate }): Compare {
  const now = vals(inRange(xs, addDays(end, -6), end), get);
  const prev = vals(inRange(xs, addDays(end, -13), addDays(end, -7)), get);
  const base = baseline?.start && baseline.end ? vals(inRange(xs, baseline.start, baseline.end), get) : [];
  return { now: mean(now), prev: mean(prev), base: mean(base), n: now.length };
}

// ---------- Sleep ----------

export const sleepHours: Getter<OuraDay> = (d) => (d.nightOk && d.sleepMin != null && d.inBedMin != null && d.inBedMin >= 180 ? d.sleepMin / 60 : null);

export const SLEEP_ROWS: { key: string; label: string; get: Getter<OuraDay>; dp: number; higherIsBetter: boolean; unit?: string }[] = [
  { key: 'score', label: 'Sleep score', get: (d) => d.sleepScore, dp: 0, higherIsBetter: true },
  { key: 'hours', label: 'Hours a night', get: sleepHours, dp: 1, higherIsBetter: true, unit: 'h' },
  { key: 'readiness', label: 'Readiness', get: (d) => d.readiness, dp: 0, higherIsBetter: true },
  { key: 'lowestHr', label: 'Lowest overnight HR', get: (d) => d.lowestHr, dp: 0, higherIsBetter: false, unit: 'bpm' },
  { key: 'hrv', label: 'Overnight HRV', get: (d) => d.hrv, dp: 0, higherIsBetter: true, unit: 'ms' },
  { key: 'awake', label: 'Awake in the night', get: (d) => d.awakeMin, dp: 0, higherIsBetter: false, unit: 'min' },
  { key: 'latency', label: 'Time to fall asleep', get: (d) => d.latencyMin, dp: 0, higherIsBetter: false, unit: 'min' },
  { key: 'stress', label: 'Daytime high stress', get: (d) => d.stressMin, dp: 0, higherIsBetter: false, unit: 'min' },
];

export function dozeSummary(days: OuraDay[], end: IsoDate): { nights: number; withDoze: number; avgMin: number | null } {
  const w = inRange(days, addDays(end, -6), end);
  const dozed = w.filter((d) => (d.dozes ?? 0) > 0);
  return { nights: w.length, withDoze: dozed.length, avgMin: mean(vals(dozed, (d) => d.dozeMin)) };
}

/** Minutes after 18:00 so evening and early-morning times sort and average sensibly. */
function eveningMinutes(t: string | null): number | null {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return (((h - 18 + 24) % 24) * 60) + m;
}

export function fromEveningMinutes(n: number | null): string {
  if (n == null) return '–';
  const total = (Math.round(n) + 18 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export interface SleepWeek {
  week: IsoDate;
  nights: number;
  score: number | null;
  hours: number | null;
  awake: number | null;
  hrv: number | null;
  bedtime: number | null; // minutes after 18:00
  wake: number | null;
  dozeNights: number;
}

export function sleepWeekly(days: OuraDay[]): SleepWeek[] {
  const by = new Map<IsoDate, OuraDay[]>();
  for (const d of days) {
    const w = weekStart(d.date);
    by.set(w, [...(by.get(w) ?? []), d]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, ds]) => ({
      week,
      nights: ds.length,
      score: mean(vals(ds, (d) => d.sleepScore)),
      hours: mean(vals(ds, sleepHours)),
      awake: mean(vals(ds, (d) => d.awakeMin)),
      hrv: mean(vals(ds, (d) => d.hrv)),
      bedtime: median(vals(ds, (d) => eveningMinutes(d.bedtime))),
      wake: median(vals(ds, (d) => eveningMinutes(d.wake))),
      dozeNights: ds.filter((d) => (d.dozes ?? 0) > 0).length,
    }));
}

/** Average hours by the weekday the night started (Mon = 0), with the two shortest marked. */
export function sleepByWeekday(days: OuraDay[], from: IsoDate): { day: number; hours: number | null; n: number; short: boolean }[] {
  const buckets: number[][] = Array.from({ length: 7 }, () => []);
  for (const d of days) {
    if (d.date < from) continue;
    const h = sleepHours(d);
    if (h == null) continue;
    const started = isoToSerial(d.date) - 1;
    buckets[(((started - 2) % 7) + 7) % 7].push(h);
  }
  const rows = buckets.map((b, day) => ({ day, hours: mean(b), n: b.length, short: false }));
  const ranked = rows.filter((r) => r.hours != null).sort((a, b) => a.hours! - b.hours!);
  for (const r of ranked.slice(0, 2)) r.short = true;
  return rows;
}

// ---------- Activity ----------

const isWalk = (w: Workout) => w.activity.includes('walk');

export function walkMinutesByDay(workouts: Workout[]): Map<IsoDate, number> {
  const m = new Map<IsoDate, number>();
  for (const w of workouts) if (isWalk(w)) m.set(w.date, (m.get(w.date) ?? 0) + w.minutes);
  return m;
}

export function eveningWalkDays(workouts: Workout[], fromHour = 17): Set<IsoDate> {
  const s = new Set<IsoDate>();
  for (const w of workouts) if (isWalk(w) && w.start && Number(w.start.slice(0, 2)) >= fromHour) s.add(w.date);
  return s;
}

export type Hit = 'hit' | 'part' | 'miss' | 'none';

export interface ActivityDay {
  date: IsoDate;
  walkMin: number;
  steps: number | null;
  walk: Hit;
  stepsHit: Hit;
  strength: Hit;
  strengthDone: number;
  strengthTotal: number;
}

export interface Targets {
  walkMin: number;
  steps: number;
}

function grade(v: number | null, target: number): Hit {
  if (v == null) return 'none';
  return v >= target ? 'hit' : v > 0 ? 'part' : 'miss';
}

/** One row per day from `from` to `to`, joining Oura walks and steps with strength from Tracking. */
export function activityDays(
  oura: Map<IsoDate, OuraDay>,
  walks: Map<IsoDate, number>,
  tracking: Map<IsoDate, DayRow>,
  from: IsoDate,
  to: IsoDate,
  targets: Targets,
): ActivityDay[] {
  const out: ActivityDay[] = [];
  const hasOura = (d: IsoDate) => oura.has(d) || walks.has(d);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const walkMin = walks.get(d) ?? 0;
    const steps = oura.get(d)?.steps ?? null;
    const ex = Object.values(tracking.get(d)?.ex ?? {}).filter((e) => e.target != null && e.target > 0);
    const done = ex.filter((e) => e.actual != null && e.actual >= e.target!).length;
    const some = ex.some((e) => e.actual != null && e.actual > 0);
    out.push({
      date: d,
      walkMin,
      steps,
      walk: hasOura(d) ? grade(walkMin, targets.walkMin) : 'none',
      stepsHit: grade(steps, targets.steps),
      strength: !ex.length ? 'none' : done === ex.length ? 'hit' : some ? 'part' : 'miss',
      strengthDone: done,
      strengthTotal: ex.length,
    });
  }
  return out;
}

export interface ActivityWeek {
  week: IsoDate;
  days: number;
  walkMin: number | null;
  steps: number | null;
  walkDaysHit: number;
}

export function activityWeekly(days: ActivityDay[], targets: Targets): ActivityWeek[] {
  const by = new Map<IsoDate, ActivityDay[]>();
  for (const d of days) {
    if (d.steps == null && d.walk === 'none') continue;
    const w = weekStart(d.date);
    by.set(w, [...(by.get(w) ?? []), d]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, ds]) => ({
      week,
      days: ds.length,
      walkMin: mean(ds.map((d) => d.walkMin)),
      steps: mean(vals(ds, (d) => d.steps)),
      walkDaysHit: ds.filter((d) => d.walkMin >= targets.walkMin).length,
    }));
}

export function latestVo2(days: OuraDay[]): { value: number; date: IsoDate; prior30: number | null } | null {
  const xs = days.filter((d) => d.vo2max != null);
  if (!xs.length) return null;
  const last = xs[xs.length - 1];
  return { value: last.vo2max!, date: last.date, prior30: mean(xs.slice(-31, -1).map((d) => d.vo2max!)) };
}

export interface WalkSleepRow {
  label: string;
  days: number;
  score: number | null;
  hrv: number | null;
  latency: number | null;
  stress: number | null;
}

/**
 * Walking that day vs the following night's sleep. Plain averages, so a small
 * gap is a lead to test, not a finding.
 */
export function walkSleep(oura: Map<IsoDate, OuraDay>, walks: Map<IsoDate, number>, evening: Set<IsoDate>, from: IsoDate, to: IsoDate): WalkSleepRow[] {
  const rows: { d: IsoDate; min: number; evening: boolean; night: OuraDay; day?: OuraDay }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const night = oura.get(addDays(d, 1));
    if (!night || night.sleepScore == null) continue;
    rows.push({ d, min: walks.get(d) ?? 0, evening: evening.has(d), night, day: oura.get(d) });
  }
  const summarise = (label: string, xs: typeof rows): WalkSleepRow => ({
    label,
    days: xs.length,
    score: mean(vals(xs, (x) => x.night.sleepScore)),
    hrv: mean(vals(xs, (x) => x.night.hrv)),
    latency: mean(vals(xs, (x) => x.night.latencyMin)),
    stress: mean(vals(xs, (x) => x.day?.stressMin ?? null)),
  });
  const sorted = [...rows].sort((a, b) => a.min - b.min);
  const third = Math.floor(sorted.length / 3);
  return [
    summarise('Evening walk', rows.filter((r) => r.evening)),
    summarise('No evening walk', rows.filter((r) => !r.evening)),
    summarise('Most walking (top third)', third ? sorted.slice(-third) : []),
    summarise('Least walking (bottom third)', third ? sorted.slice(0, third) : []),
  ];
}

// ---------- Heart rate through keto starts ----------

export interface KetoCurve {
  start: IsoDate;
  before: number | null;
  /** Day offset -> 7-day average minus the before-average. */
  points: { x: number; y: number }[];
}

/** 7-day trailing averages around each start, minus that start's own 28 days before. */
export function ketoCurves(days: OuraDay[], starts: IsoDate[], get: Getter<OuraDay>, today: IsoDate, from = -28, to = 84): KetoCurve[] {
  const by = new Map(days.map((d) => [d.date, d]));
  return starts.map((start) => {
    const before = mean(vals(inRange(days, addDays(start, -28), addDays(start, -1)), get));
    const points: { x: number; y: number }[] = [];
    if (before != null) {
      for (let x = from; x <= to; x++) {
        const day = addDays(start, x);
        if (day > today) break;
        const w: number[] = [];
        for (let k = 0; k < 7; k++) {
          const v = by.get(addDays(day, -k));
          const n = v ? get(v) : null;
          if (n != null) w.push(n);
        }
        if (w.length >= 3) points.push({ x, y: mean(w)! - before });
      }
    }
    return { start, before, points };
  });
}

export interface KetoRow {
  start: IsoDate;
  daysIn: number;
  daytimeBefore: number | null;
  daytimeChange: number | null;
  overnightBefore: number | null;
  overnightChange: number | null;
  stressChange: number | null;
}

function changeOver(days: OuraDay[], start: IsoDate, get: Getter<OuraDay>, span: number, today: IsoDate) {
  const before = mean(vals(inRange(days, addDays(start, -28), addDays(start, -1)), get));
  const end = addDays(start, span - 1) < today ? addDays(start, span - 1) : today;
  const after = mean(vals(inRange(days, start, end), get));
  return { before, change: before != null && after != null ? after - before : null };
}

export function ketoTable(days: OuraDay[], starts: IsoDate[], today: IsoDate): KetoRow[] {
  return [...starts].reverse().map((start) => {
    const day = changeOver(days, start, (d) => d.daytimeHr, 14, today);
    const night = changeOver(days, start, (d) => d.lowestHr, 28, today);
    const stress = changeOver(days, start, (d) => d.stressMin, 14, today);
    return {
      start,
      daysIn: Math.max(0, Math.min(daysBetween(start, today), 84)),
      daytimeBefore: day.before,
      daytimeChange: day.change,
      overnightBefore: night.before,
      overnightChange: night.change,
      stressChange: stress.change,
    };
  });
}

/** Monthly averages (months with at least `minDays` readings). */
export function monthly(days: OuraDay[], get: Getter<OuraDay>, minDays = 10): { month: IsoDate; value: number }[] {
  const by = new Map<string, number[]>();
  for (const d of days) {
    const v = get(d);
    if (v == null) continue;
    const m = `${d.date.slice(0, 7)}-01`;
    by.set(m, [...(by.get(m) ?? []), v]);
  }
  return [...by.entries()]
    .filter(([, v]) => v.length >= minDays)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([month, v]) => ({ month, value: mean(v)! }));
}
