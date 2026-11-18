import { addDays, type IsoDate } from '../data/dates';
import type { OuraDay, Workout } from '../data/oura';
import { timeOf } from '../data/fasts';
import type { DayRow } from '../data/tracking';
import { median } from './stats';

// The plan for today: plain rules from your own numbers. Readiness and sleep
// against your last 90 days, yesterday's and this week's activity, the fast
// against its target, and today's targets from Settings. Every line says why.

export type DayType = 'push' | 'normal' | 'easy';

export interface PlanLine {
  tag: 'Mv' | 'Wk' | 'Ft' | 'Bd';
  what: string;
  because: string;
}

export interface ActivityRow {
  what: string;
  yesterday: string;
  week: string;
  /** Yesterday against the 7-day average: 'up', 'down' or ''. */
  dir: 'up' | 'down' | '';
}

export interface DayPlan {
  type: DayType;
  why: string;
  lines: PlanLine[];
  activity: ActivityRow[];
  load: string;
  readiness: number | null;
  sleepMin: number | null;
}

export interface PlanInput {
  today: IsoDate;
  oura: OuraDay[];
  byOura: Map<IsoDate, OuraDay>;
  workouts: Workout[];
  walkByDay: Map<IsoDate, number>;
  byDate: Map<IsoDate, DayRow>;
  /** Today's strength targets (label and target). */
  strength: { label: string; target: number | null; unit: string }[];
  walkTargetMin: number;
  stepsTarget: number;
  fastGoalHours: number;
  /** Running fast start (sheet serial) or null. */
  fastStart: number | null;
  /** Hours fasted so far, when a fast is running. */
  fastHours: number | null;
  /** Usual bedtime, minutes after noon. */
  usualBed: number | null;
}

const nums = (xs: (number | null | undefined)[]) => xs.filter((v): v is number => v != null && Number.isFinite(v));
const pctile = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
};
const hm = (min: number) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`;
const clock = (afterNoon: number) => {
  const t = ((Math.round(afterNoon + 720) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const k = (n: number) => Math.round(n).toLocaleString('en-NZ');

function strengthDone(r: DayRow | undefined) {
  return !!r && Object.values(r.ex).some((e) => (e.actual ?? 0) > 0);
}

export function buildPlan(p: PlanInput): DayPlan | null {
  const t = p.today;
  const y = addDays(t, -1);
  const last90 = p.oura.filter((o) => o.date > addDays(t, -91) && o.date < t);
  const o = p.byOura.get(t);
  const readiness = o?.readiness ?? null;
  const sleepMin = o?.sleepMin ?? null;
  const r1 = pctile(nums(last90.map((x) => x.readiness)), 1 / 3);
  const r2 = pctile(nums(last90.map((x) => x.readiness)), 2 / 3);
  const sleepMed = median(nums(last90.map((x) => x.sleepMin)));
  const stepsMed = median(nums(last90.map((x) => x.steps)));
  if (readiness == null && sleepMin == null) return null;

  // Activity: yesterday and the 7 days to yesterday.
  const week = Array.from({ length: 7 }, (_, i) => addDays(y, -i));
  const steps = (d: IsoDate) => p.byOura.get(d)?.steps ?? null;
  const walk = (d: IsoDate) => p.walkByDay.get(d) ?? 0;
  const score = (d: IsoDate) => p.byOura.get(d)?.activityScore ?? null;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const wkSteps = avg(nums(week.map(steps)));
  const wkWalk = avg(week.map(walk));
  const wkScore = avg(nums(week.map(score)));
  const wkStrength = week.filter((d) => strengthDone(p.byDate.get(d))).length;
  const wkHit = week.filter((d) => walk(d) >= p.walkTargetMin).length;
  const yWorkouts = p.workouts.filter((w) => w.date === y);
  const wkWorkouts = p.workouts.filter((w) => week.includes(w.date));
  const dir = (a: number | null, b: number | null): ActivityRow['dir'] => (a == null || b == null || !b ? '' : a > b * 1.15 ? 'up' : a < b * 0.85 ? 'down' : '');
  const countKinds = (ws: Workout[]) => {
    const c = new Map<string, number>();
    for (const w of ws) c.set(w.activity || 'workout', (c.get(w.activity || 'workout') ?? 0) + 1);
    return [...c.entries()].map(([a, n]) => `${n} ${a}${n > 1 ? 's' : ''}`).join(', ') || 'none';
  };
  const activity: ActivityRow[] = [
    { what: 'Steps', yesterday: steps(y) != null ? k(steps(y)!) : '–', week: wkSteps != null ? `${k(wkSteps)} avg` : '–', dir: dir(steps(y), wkSteps) },
    { what: 'Walking', yesterday: `${Math.round(walk(y))} min`, week: wkWalk != null ? `${Math.round(wkWalk)} min avg` : '–', dir: dir(walk(y), wkWalk) },
    { what: 'Strength', yesterday: strengthDone(p.byDate.get(y)) ? 'done' : 'rest', week: `${wkStrength} of 7 days`, dir: '' },
    { what: 'Activity score', yesterday: score(y) != null ? String(score(y)) : '–', week: wkScore != null ? `${Math.round(wkScore)} avg` : '–', dir: dir(score(y), wkScore) },
    { what: 'Workouts', yesterday: countKinds(yWorkouts), week: countKinds(wkWorkouts), dir: '' },
  ];

  const bigYesterday = (steps(y) != null && stepsMed != null && steps(y)! >= stepsMed * 1.5) || walk(y) >= p.walkTargetMin * 2;
  const restYesterday = (steps(y) != null && stepsMed != null && steps(y)! < stepsMed * 0.6) && walk(y) < p.walkTargetMin / 2;
  const lowReady = readiness != null && r1 != null && readiness <= r1;
  const highReady = readiness != null && r2 != null && readiness >= r2;
  const shortSleep = sleepMin != null && sleepMed != null && sleepMin < sleepMed - 45;
  const goodSleep = sleepMin == null || sleepMed == null || sleepMin >= sleepMed - 15;
  const type: DayType = lowReady || shortSleep || (bigYesterday && !highReady) ? 'easy' : highReady && goodSleep && !bigYesterday ? 'push' : 'normal';

  const bits: string[] = [];
  if (readiness != null) bits.push(`readiness ${readiness}${lowReady ? ' is in your bottom third' : highReady ? ' is in your top third' : ' is about usual'}`);
  if (sleepMin != null) bits.push(`you slept ${hm(sleepMin)}${sleepMed != null ? (shortSleep ? `, under your usual ${hm(sleepMed)}` : '') : ''}`);
  if (bigYesterday) bits.push('yesterday was a big day');
  else if (restYesterday) bits.push('yesterday was a quiet day');
  const why = bits.length ? `${bits.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : '';

  const lines: PlanLine[] = [];
  const st = p.strength.filter((s) => s.target != null).map((s) => `${s.label.toLowerCase()} ${s.target}${s.unit && s.unit !== 'reps' ? ` ${s.unit}` : ''}`).join(', ');
  if (type === 'push') lines.push({ tag: 'Mv', what: 'Strength: go for the full set', because: st ? `Today's targets: ${st}.` : 'A good day for it.' });
  else if (type === 'normal') lines.push({ tag: 'Mv', what: 'Strength as planned', because: st ? `Today's targets: ${st}.` : `${wkStrength} strength days in the last 7.` });
  else lines.push({ tag: 'Mv', what: 'Light strength or rest', because: bigYesterday ? 'Give your body a day after yesterday.' : 'Low readiness or short sleep: go easy and let it recover.' });

  const behind = wkHit < 4;
  if (type === 'push') lines.push({ tag: 'Wk', what: `Walk ${Math.max(60, p.walkTargetMin)} min, aim for ${k(p.stepsTarget + 2000)} steps`, because: behind ? `Only ${wkHit} of the last 7 days hit ${p.walkTargetMin} min; today can make up some.` : `Your target is ${p.walkTargetMin} min; today can stretch.` });
  else if (type === 'normal') lines.push({ tag: 'Wk', what: `Walk ${p.walkTargetMin} min`, because: behind ? `${wkHit} of the last 7 days hit it.` : `Your daily target; ${wkHit} of the last 7 days hit it.` });
  else lines.push({ tag: 'Wk', what: 'Easy walk, 30 min is fine', because: 'Steps still count; skip the brisk pace.' });

  if (p.fastStart != null && p.fastHours != null) {
    const left = p.fastGoalHours - p.fastHours;
    const endAt = p.fastStart + p.fastGoalHours / 24;
    const at = timeOf(endAt);
    if (left <= 0) lines.push({ tag: 'Ft', what: `Fast target of ${p.fastGoalHours} h reached`, because: 'Eat when you are ready.' });
    else if (type === 'easy' && p.fastHours >= 12) lines.push({ tag: 'Ft', what: `Fast to ${p.fastGoalHours} h (${at}), or stop at 16 h if hungry`, because: 'On an easy day there is no prize for pushing through hunger.' });
    else lines.push({ tag: 'Ft', what: `Fast to ${p.fastGoalHours} h: eat from ${at}`, because: `${hm(left * 60)} to go.` });
  }

  if (p.usualBed != null) {
    const bed = type === 'easy' ? p.usualBed - 30 : p.usualBed;
    lines.push({ tag: 'Bd', what: `Bed by ${clock(bed)}`, because: type === 'easy' ? 'Half an hour earlier than usual to catch up.' : 'Your usual time, which keeps your rhythm.' });
  }

  const load = bigYesterday ? `Big day yesterday, and ${wkHit} of the last 7 days at your walking target.` : wkHit >= 6 ? `A busy week: ${wkHit} of 7 days at your walking target.` : wkHit <= 2 ? `A light week so far: ${wkHit} of 7 days at your walking target.` : `A steady week: ${wkHit} of 7 days at your walking target.`;
  return { type, why, lines, activity, load, readiness, sleepMin };
}
