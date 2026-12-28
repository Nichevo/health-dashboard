// Early looks at LifeHelper's mood and LifeData's time spent, for when there are
// too few days for Findings (which needs about 60): days are split into a higher
// and a lower half, and the two are put side by side. That shows what the days
// looked like. It doesn't say anything is the cause.

import { addDays, type IsoDate } from '../data/dates';
import { MOOD_FIELD } from '../data/moods';
import { PRIVATE_GROUP, TIME_FIELD, timeField, type TimeDay } from '../data/timeSpent';
import type { DayRow } from '../data/tracking';

/** Fewer days than this on either side say nothing at all. */
export const EACH_SIDE = 3;
/** From here on Findings has something to go on. */
export const FINDINGS_FROM = 60;

export interface Split { high: number; low: number; highDays: number; lowDays: number }

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The average of `v` on days when `by` was above its middle, and on days when it was below. Days right on the middle are left out, unless one side would be too small without them. */
export function halves(pairs: { by: number; v: number }[]): Split | null {
  if (pairs.length < EACH_SIDE * 2) return null;
  const s = pairs.map((p) => p.by).sort((a, b) => a - b);
  const m = s.length / 2;
  const middle = s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2;
  const side = (keep: (by: number) => boolean) => pairs.filter((p) => keep(p.by)).map((p) => p.v);
  let high = side((x) => x > middle);
  let low = side((x) => x < middle);
  // Often many days are the same, such as none at the gym: then those are the one side.
  if (low.length < EACH_SIDE && high.length >= EACH_SIDE) low = side((x) => x <= middle);
  else if (high.length < EACH_SIDE && low.length >= EACH_SIDE) high = side((x) => x >= middle);
  return high.length < EACH_SIDE || low.length < EACH_SIDE ? null : { high: avg(high), low: avg(low), highDays: high.length, lowDays: low.length };
}

export type Unit = 'time' | 'mood' | 'number';
export interface Beside { label: string; unit: Unit; split: Split }

/** Days that are over, with both values; `later` takes the second from the next day's row (Oura dates a night by the morning it ends). */
function pairsOf(byDate: Map<IsoDate, DayRow>, today: IsoDate, by: string, v: string, later = 0): { by: number; v: number }[] {
  const out: { by: number; v: number }[] = [];
  for (const d of byDate.values()) {
    if (d.date >= today) continue;
    const a = num(d.f[by]);
    const b = num(byDate.get(addDays(d.date, later))?.f[v]);
    if (a != null && b != null) out.push({ by: a, v: b });
  }
  return out;
}

const HOUR = 60;

/** What your better and lower mood days looked like. */
export function besideMood(byDate: Map<IsoDate, DayRow>, today: IsoDate, groups: string[]): Beside[] {
  const rows: { label: string; key: string; unit: Unit; times?: number }[] = [
    { label: 'Sleep the night before', key: 'oura.sleepHours', unit: 'time', times: HOUR },
    { label: 'High stress that day', key: 'oura.stressMin', unit: 'time' },
    { label: 'HRV the night before, ms', key: 'oura.hrv', unit: 'number' },
    { label: 'Steps that day', key: 'oura.steps', unit: 'number' },
    ...groups.map((g) => ({ label: `Time: ${g}`, key: `${TIME_FIELD}${g}`, unit: 'time' as const })),
  ];
  return rows.flatMap(({ label, key, unit, times = 1 }) => {
    const split = halves(pairsOf(byDate, today, MOOD_FIELD, key).map((p) => ({ by: p.by, v: p.v * times })));
    return split ? [{ label, unit, split }] : [];
  });
}

export interface BesideTime { group: string; mood: Split | null; stress: Split | null; sleep: Split | null }

/** Days with more and with less time in each group: mood and stress that day, and sleep (minutes) that night. */
export function besideTime(byDate: Map<IsoDate, DayRow>, today: IsoDate, groups: string[]): BesideTime[] {
  return groups.map((group) => {
    const key = `${TIME_FIELD}${group}`;
    return {
      group,
      mood: halves(pairsOf(byDate, today, key, MOOD_FIELD)),
      stress: halves(pairsOf(byDate, today, key, 'oura.stressMin')),
      sleep: halves(pairsOf(byDate, today, key, 'oura.sleepHours', 1).map((p) => ({ by: p.by, v: p.v * HOUR }))),
    };
  }).filter((r) => r.mood || r.stress || r.sleep);
}

/** A day's minutes in these groups, and in everything else together, private places included. */
export function minutesIn(day: TimeDay, groups: string[]): { groups: number[]; rest: number } {
  const at = new Map(groups.map((g, i) => [`${TIME_FIELD}${g}`, i]));
  const out = { groups: groups.map(() => 0), rest: 0 };
  for (const [g, n] of Object.entries(day.minutes)) {
    const i = g === PRIVATE_GROUP ? undefined : at.get(timeField(g));
    if (i == null) out.rest += n;
    else out.groups[i] += n;
  }
  return out;
}

const isWeekend = (d: IsoDate) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());

export interface GroupAverage { group: string; all: number; weekday: number | null; weekend: number | null }

/** Minutes a day in each group: on all days, on weekdays and at the weekend. */
export function averages(days: TimeDay[], groups: string[]): GroupAverage[] {
  const got = days.map((d) => ({ weekend: isWeekend(d.date), ...minutesIn(d, groups) }));
  if (!got.length) return [];
  const of = (pick: (x: (typeof got)[number]) => number) => {
    const some = (w: boolean) => { const xs = got.filter((x) => x.weekend === w).map(pick); return xs.length ? avg(xs) : null; };
    return { all: avg(got.map(pick)), weekday: some(false), weekend: some(true) };
  };
  const rows = groups.map((group, i) => ({ group, ...of((x) => x.groups[i]) }));
  const rest = { group: 'Everything else', ...of((x) => x.rest) };
  return rest.all > 0 ? [...rows, rest] : rows;
}
