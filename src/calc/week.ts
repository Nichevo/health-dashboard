import { addDays, weekStart, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { eventsBetween, type LifeEvent } from '../data/lifeEvents';
import { rolling7, weighIns } from './weight';
import { mean } from './stats';

// The weekly summary: Monday to Sunday, against the week before.

export interface WeekLine {
  key: string;
  label: string;
  value: number | null;
  prev: number | null;
  /** For counts: out of how many. */
  of?: number;
  unit: string;
  dp: number;
  /** Which way is good; null = neither. */
  better: 'higher' | 'lower' | null;
  sub?: string;
}

export interface WeekSummary {
  from: IsoDate;
  to: IsoDate;
  /** Days of the week so far (7 once it's over). */
  days: number;
  lines: WeekLine[];
  weightChange: number | null;
  events: LifeEvent[];
  /** The weakest habit this week, for "one thing for next week". */
  focus: { key: string; text: string } | null;
}

/** The week to show: this week on a Sunday, otherwise the last full week. */
export function summaryWeek(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const mon = weekStart(today);
  const isSunday = addDays(mon, 6) === today;
  const from = isSunday ? mon : addDays(mon, -7);
  return { from, to: addDays(from, 6) };
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function weekSummary(
  days: DayRow[],
  byDate: Map<IsoDate, DayRow>,
  week: { from: IsoDate; to: IsoDate },
  today: IsoDate,
  s: { walkTargetMin: number; stepsTarget: number; netCarbsLimit: number; journeyStart?: IsoDate },
  events: LifeEvent[] = [],
): WeekSummary {
  const end = week.to < today ? week.to : today;
  const dates = (from: IsoDate, to: IsoDate) => {
    const out: IsoDate[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
  };
  const cur = dates(week.from, end);
  const prev = dates(addDays(week.from, -7), addDays(end, -7));
  const vals = (ds: IsoDate[], key: string) => ds.map((d) => n(byDate.get(d)?.f[key])).filter((v): v is number => v != null);
  const avg = (ds: IsoDate[], key: string) => mean(vals(ds, key));
  const count = (ds: IsoDate[], ok: (r: DayRow) => boolean) => ds.filter((d) => { const r = byDate.get(d); return !!r && ok(r); }).length;

  // Weight: the 7-day average at the end of each week.
  const roll = rolling7(weighIns(days, s.journeyStart));
  const at = (d: IsoDate) => [...roll].reverse().find((p) => p.date <= d && p.avg != null)?.avg ?? null;
  const wNow = at(end);
  const wPrev = at(addDays(end, -7));
  const weightChange = wNow != null && wPrev != null ? wNow - wPrev : null;

  const walked = (r: DayRow) => (n(r.f['oura.walkMin']) ?? 0) >= s.walkTargetMin;
  const strength = (r: DayRow) => Object.values(r.ex).some((e) => (e.actual ?? 0) > 0);
  const overCarbs = (r: DayRow) => (n(r.f['food.netCarbs']) ?? -1) >= s.netCarbsLimit;
  const bpDay = (r: DayRow) => n(r.f.bpAmSys) != null;
  const carbOverDays = cur.filter((d) => { const r = byDate.get(d); return !!r && overCarbs(r); });

  const lines: WeekLine[] = [
    { key: 'weight', label: 'Weight, 7-day average', value: wNow, prev: wPrev, unit: 'kg', dp: 1, better: 'lower' },
    { key: 'sleep', label: 'Asleep a night', value: avg(cur, 'oura.sleepHours'), prev: avg(prev, 'oura.sleepHours'), unit: 'h', dp: 1, better: 'higher' },
    { key: 'hr', label: 'Lowest heart rate', value: avg(cur, 'oura.lowestHr'), prev: avg(prev, 'oura.lowestHr'), unit: 'bpm', dp: 0, better: 'lower' },
    { key: 'walk', label: `Walking ${s.walkTargetMin} min+`, value: count(cur, walked), prev: count(prev, walked), of: cur.length, unit: '', dp: 0, better: 'higher', sub: `steps avg ${Math.round(avg(cur, 'oura.steps') ?? 0).toLocaleString('en-NZ')}` },
    { key: 'strength', label: 'Strength days', value: count(cur, strength), prev: count(prev, strength), of: cur.length, unit: '', dp: 0, better: 'higher' },
    { key: 'carbs', label: 'Net carbs a day', value: avg(cur, 'food.netCarbs'), prev: avg(prev, 'food.netCarbs'), unit: 'g', dp: 0, better: 'lower', sub: carbOverDays.length ? `${carbOverDays.length} ${carbOverDays.length === 1 ? 'day' : 'days'} at ${s.netCarbsLimit} g or more` : undefined },
    { key: 'fast', label: 'Fast, average', value: avg(cur, 'fast.hours'), prev: avg(prev, 'fast.hours'), unit: 'h', dp: 1, better: 'higher' },
    { key: 'bp', label: 'BP mornings', value: count(cur, bpDay), prev: count(prev, bpDay), unit: '', dp: 0, better: null, sub: vals(cur, 'bpAmSys').length ? `avg ${Math.round(avg(cur, 'bpAmSys')!)}/${Math.round(avg(cur, 'bpAmDia') ?? 0)}` : undefined },
    { key: 'glucose', label: 'Average glucose (CGM)', value: avg(cur, 'glucose.avg'), prev: avg(prev, 'glucose.avg'), unit: 'mmol/L', dp: 1, better: 'lower' },
  ].filter((l) => l.value != null && !(l.key === 'bp' && l.value === 0 && l.prev === 0) && !(l.key === 'strength' && l.value === 0 && l.prev === 0)) as WeekLine[];

  // One thing for next week: the habit furthest off.
  let focus: WeekSummary['focus'] = null;
  const walkN = count(cur, walked);
  const sleepLine = lines.find((l) => l.key === 'sleep');
  const weekend = carbOverDays.filter((d) => { const dow = ((Number(new Date(`${d}T12:00:00`).getDay())) + 6) % 7; return dow >= 5; });
  if (carbOverDays.length >= 2) {
    focus = { key: 'carbs', text: weekend.length >= Math.ceil(carbOverDays.length / 2) ? 'Weekends are where carbs crept up. Plan Saturday and Sunday meals ahead.' : `Carbs went over ${s.netCarbsLimit} g on ${carbOverDays.length} days. Plan the next few days' meals ahead.` };
  } else if (cur.length >= 5 && walkN < Math.ceil(cur.length / 2)) {
    focus = { key: 'walk', text: `Walking hit ${s.walkTargetMin} min on ${walkN} of ${cur.length} days. Book a walk into the days that missed.` };
  } else if (sleepLine?.value != null && sleepLine.prev != null && sleepLine.value < sleepLine.prev - 0.3) {
    focus = { key: 'sleep', text: `Sleep dropped ${(sleepLine.prev - sleepLine.value).toFixed(1)} h on the week before. Aim for the same bedtime every night.` };
  }
  return { from: week.from, to: week.to, days: cur.length, lines, weightChange, events: eventsBetween(events, week.from, week.to, today), focus };
}

/** One plain sentence for the top of the card. */
export function headline(w: WeekSummary): string {
  const parts: string[] = [];
  if (w.weightChange != null) parts.push(Math.abs(w.weightChange) < 0.05 ? 'Weight steady.' : `${w.weightChange < 0 ? 'Down' : 'Up'} ${Math.abs(w.weightChange).toFixed(1)} kg.`);
  const sleep = w.lines.find((l) => l.key === 'sleep');
  if (sleep?.value != null && sleep.prev != null && Math.abs(sleep.value - sleep.prev) >= 0.2) parts.push(`Sleep ${sleep.value > sleep.prev ? 'up' : 'down'} ${Math.abs(sleep.value - sleep.prev).toFixed(1)} h a night.`);
  const walk = w.lines.find((l) => l.key === 'walk');
  if (walk?.value != null) parts.push(`Walking target hit on ${walk.value} of ${walk.of} days.`);
  return parts.join(' ') || 'Not much logged this week.';
}
