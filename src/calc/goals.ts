import { addDays, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { rolling7, weighIns } from './weight';
import { mean } from './stats';

// Goals: up to 3, chosen in Settings (goals = "weight, walking, sleep"). Each
// is read from data you already log, so there's nothing extra to enter.

export const GOAL_KINDS = ['weight', 'walking', 'steps', 'sleep', 'fast', 'strength', 'carbs'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export interface GoalSettings {
  goals?: string;
  goalKg?: number;
  goalPaceKgPerWeek: number;
  journeyStart?: IsoDate;
  walkTargetMin: number;
  stepsTarget: number;
  sleepGoalHours: number;
  fastGoalHours: number;
  strengthDaysGoal: number;
  netCarbsLimit: number;
}

export function chosenGoals(s: GoalSettings): GoalKind[] {
  const list = (s.goals ?? 'weight, walking, sleep').split(/[,;]/).map((x) => x.trim().toLowerCase()).filter((x): x is GoalKind => (GOAL_KINDS as readonly string[]).includes(x));
  return [...new Set(list)].slice(0, 3);
}

export interface GoalStatus {
  kind: GoalKind;
  name: string;
  /** Short context to the right of the name, e.g. the period. */
  by: string;
  /** 0..1 for the bar. */
  progress: number;
  now: string;
  pace: string;
  onTrack: boolean | null;
}

export interface WeekGoal {
  kind: GoalKind;
  text: string;
  onTrack: boolean | null;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const dates = (from: IsoDate, to: IsoDate) => {
  const out: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const hm = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

interface Reader {
  days: DayRow[];
  byDate: Map<IsoDate, DayRow>;
}

function dayCheck(kind: GoalKind, s: GoalSettings): ((r: DayRow) => boolean | null) | null {
  switch (kind) {
    case 'walking': return (r) => { const v = n(r.f['oura.walkMin']); return v == null ? null : v >= s.walkTargetMin; };
    case 'steps': return (r) => { const v = n(r.f['oura.steps']); return v == null ? null : v >= s.stepsTarget; };
    case 'fast': return (r) => { const v = n(r.f['fast.hours']); return v == null ? null : v >= s.fastGoalHours; };
    case 'carbs': return (r) => { const v = n(r.f['food.netCarbs']); return v == null ? null : v < s.netCarbsLimit; };
    case 'strength': return (r) => Object.values(r.ex).some((e) => (e.actual ?? 0) > 0);
    default: return null;
  }
}

const DAY_GOAL: Partial<Record<GoalKind, { name: (s: GoalSettings) => string; perWeek: (s: GoalSettings) => number }>> = {
  walking: { name: (s) => `Walk ${s.walkTargetMin} min a day`, perWeek: () => 5 },
  steps: { name: (s) => `${s.stepsTarget.toLocaleString('en-NZ')} steps a day`, perWeek: () => 5 },
  fast: { name: (s) => `Fast ${s.fastGoalHours} h a day`, perWeek: () => 5 },
  carbs: { name: (s) => `Net carbs under ${s.netCarbsLimit} g`, perWeek: () => 6 },
  strength: { name: (s) => `Strength ${s.strengthDaysGoal} days a week`, perWeek: (s) => s.strengthDaysGoal },
};

/** Days that met the goal / days with data, in [from, to]. */
function hits(m: Reader, kind: GoalKind, s: GoalSettings, from: IsoDate, to: IsoDate) {
  const ok = dayCheck(kind, s)!;
  let hit = 0, seen = 0;
  for (const d of dates(from, to)) {
    const r = m.byDate.get(d);
    if (!r) continue;
    const v = ok(r);
    if (v == null) continue;
    seen++;
    if (v) hit++;
  }
  return { hit, seen };
}

function sleepAvg(m: Reader, from: IsoDate, to: IsoDate) {
  return mean(dates(from, to).map((d) => n(m.byDate.get(d)?.f['oura.sleepHours'])).filter((v): v is number => v != null));
}

/** Where each goal stands over the last 4 weeks (weight: since the journey start). */
export function goalStatus(kind: GoalKind, m: Reader, s: GoalSettings, today: IsoDate): GoalStatus | null {
  const from28 = addDays(today, -27);
  if (kind === 'weight') {
    if (s.goalKg == null) return null;
    const w = weighIns(m.days, s.journeyStart);
    const roll = rolling7(w).filter((p) => p.avg != null);
    const now = roll[roll.length - 1]?.avg;
    if (now == null) return null;
    const start = roll[0].avg!;
    const back = [...roll].reverse().find((p) => p.date <= addDays(roll[roll.length - 1].date, -28))?.avg ?? null;
    const perWeek = back != null ? (back - now) / 4 : null;
    const toGo = now - s.goalKg;
    const weeksLeft = perWeek != null && perWeek > 0 ? toGo / perWeek : null;
    const eta = weeksLeft != null ? addDays(today, Math.ceil(weeksLeft * 7)) : null;
    return {
      kind, name: `Weight to ${s.goalKg} kg`, by: `${(start - now >= 0 ? '−' : '+')}${Math.abs(start - now).toFixed(1)} kg so far`,
      progress: start > s.goalKg ? clamp((start - now) / (start - s.goalKg)) : toGo <= 0 ? 1 : 0,
      now: toGo <= 0 ? `${now.toFixed(1)} kg now, goal reached` : `${now.toFixed(1)} kg now, ${toGo.toFixed(1)} kg to go`,
      pace: toGo <= 0 ? 'Reached' : eta ? `On pace for ${new Date(`${eta}T12:00:00`).toLocaleDateString('en-NZ', { month: 'short', year: 'numeric' })}` : perWeek == null ? 'Not enough weigh-ins' : 'Flat or up over 4 weeks',
      onTrack: toGo <= 0 ? true : perWeek == null ? null : perWeek >= s.goalPaceKgPerWeek * 0.5,
    };
  }
  if (kind === 'sleep') {
    const avg = sleepAvg(m, from28, today);
    if (avg == null) return null;
    const short = s.sleepGoalHours - avg;
    return {
      kind, name: `Asleep ${s.sleepGoalHours} h a night`, by: '4-week average', progress: clamp(avg / s.sleepGoalHours),
      now: `${hm(avg)} lately`, pace: short <= 0 ? 'On track' : `Behind by ${Math.round(short * 60)} min`, onTrack: short <= 0.1,
    };
  }
  const g = DAY_GOAL[kind]!;
  const { hit, seen } = hits(m, kind, s, from28, today);
  if (!seen) return null;
  const perWeek = (hit / seen) * 7;
  const want = g.perWeek(s);
  return {
    kind, name: g.name(s), by: `aim ${want} days a week`, progress: clamp(perWeek / want),
    now: `${perWeek.toFixed(1)} days a week lately`, pace: perWeek >= want ? 'On track' : `${(want - perWeek).toFixed(1)} days a week short`, onTrack: perWeek >= want,
  };
}

/** How each goal went in one week (for the Sunday review). */
export function weekGoal(kind: GoalKind, m: Reader, s: GoalSettings, week: { from: IsoDate; to: IsoDate }, today: IsoDate): WeekGoal | null {
  const end = week.to < today ? week.to : today;
  if (kind === 'weight') {
    const roll = rolling7(weighIns(m.days, s.journeyStart));
    const at = (d: IsoDate) => [...roll].reverse().find((p) => p.date <= d && p.avg != null)?.avg ?? null;
    const a = at(end), b = at(addDays(end, -7));
    if (a == null || b == null) return null;
    const d = a - b;
    return { kind, text: `Weight: ${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(1)} kg`, onTrack: -d >= s.goalPaceKgPerWeek * 0.5 };
  }
  if (kind === 'sleep') {
    const avg = sleepAvg(m, week.from, end);
    if (avg == null) return null;
    const nights = dates(week.from, end).filter((d) => (n(m.byDate.get(d)?.f['oura.sleepHours']) ?? 0) >= s.sleepGoalHours).length;
    return { kind, text: `Asleep ${s.sleepGoalHours} h: ${nights} of ${dates(week.from, end).length} nights`, onTrack: avg >= s.sleepGoalHours - 0.1 };
  }
  const g = DAY_GOAL[kind]!;
  const { hit, seen } = hits(m, kind, s, week.from, end);
  if (!seen) return null;
  return { kind, text: `${g.name(s)}: ${hit} of ${seen} days`, onTrack: hit >= Math.min(g.perWeek(s), seen) * (seen / 7) };
}

/** Suggested focuses for next week: the goals that are behind first. */
export function focusOptions(week: WeekGoal[], fallback: string | null): string[] {
  const text: Record<GoalKind, string> = {
    weight: 'Plan meals ahead for the busy days',
    walking: 'Walk after dinner on 4 days',
    steps: 'Take a 10-minute walk after each meal',
    sleep: 'Same bedtime on 5 nights',
    fast: 'Close the kitchen at the same time each night',
    strength: 'Book strength into 3 set days',
    carbs: 'Plan Saturday and Sunday meals ahead',
  };
  const behind = week.filter((w) => w.onTrack === false).map((w) => text[w.kind]);
  const rest = week.filter((w) => w.onTrack !== false).map((w) => text[w.kind]);
  return [...new Set([...(fallback ? [fallback] : []), ...behind, ...rest])].slice(0, 3);
}
