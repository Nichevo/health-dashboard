import { addDays, weekStart, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { mean } from './stats';

// Blood pressure from the Tracking tab: a morning set (before coffee) and an
// evening set (before bed), each already the average of two readings.

export type When = 'morning' | 'evening';

export interface BpSet {
  date: IsoDate;
  when: When;
  sys: number;
  dia: number;
  pulse: number | null;
}

export interface Limits {
  sys: number;
  dia: number;
}

export function bpSets(days: DayRow[]): BpSet[] {
  const out: BpSet[] = [];
  for (const d of days) {
    for (const [when, s, di, p] of [['morning', 'bpAmSys', 'bpAmDia', 'bpAmPulse'], ['evening', 'bpPmSys', 'bpPmDia', 'bpPmPulse']] as const) {
      const sys = d.f[s];
      const dia = d.f[di];
      const pulse = d.f[p];
      if (typeof sys === 'number' && typeof dia === 'number') out.push({ date: d.date, when, sys, dia, pulse: typeof pulse === 'number' ? pulse : null });
    }
  }
  return out;
}

export interface BpAverage {
  sys: number | null;
  dia: number | null;
  pulse: number | null;
  sets: number;
  /** Which numbers are at or over the limit. */
  over: { sys: boolean; dia: boolean };
}

export function average(sets: BpSet[], limits: Limits): BpAverage {
  const sys = mean(sets.map((s) => s.sys));
  const dia = mean(sets.map((s) => s.dia));
  return {
    sys,
    dia,
    pulse: mean(sets.map((s) => s.pulse).filter((v): v is number => v != null)),
    sets: sets.length,
    over: { sys: sys != null && sys >= limits.sys, dia: dia != null && dia >= limits.dia },
  };
}

/** "Top number", "Bottom number", "Both numbers" or null when under the limit. */
export function overLabel(a: { over: { sys: boolean; dia: boolean } }): string | null {
  if (a.over.sys && a.over.dia) return 'Both numbers';
  if (a.over.sys) return 'Top number';
  if (a.over.dia) return 'Bottom number';
  return null;
}

const between = (sets: BpSet[], from: IsoDate, to: IsoDate, when?: When) =>
  sets.filter((s) => s.date >= from && s.date <= to && (!when || s.when === when));

export interface BpWeek {
  week: IsoDate;
  morning: BpAverage;
  evening: BpAverage;
  all: BpAverage;
}

export interface BpPage {
  latest?: BpSet;
  last7: BpAverage;
  morning14: BpAverage;
  evening14: BpAverage;
  baseline: (BpAverage & { start: IsoDate; end: IsoDate }) | null;
  weeks: BpWeek[];
  schedule: { mornings: number; target: number; dueToday: boolean };
}

export function bpPage(
  days: DayRow[],
  today: IsoDate,
  opts: { limits: Limits; baselineStart?: IsoDate; baselineEnd?: IsoDate; morningsPerWeek: number },
): BpPage {
  const sets = bpSets(days);
  const L = opts.limits;
  const byWeek = new Map<IsoDate, BpSet[]>();
  for (const s of sets) {
    const w = weekStart(s.date);
    byWeek.set(w, [...(byWeek.get(w) ?? []), s]);
  }
  const weeks = [...byWeek.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([week, ws]) => ({
      week,
      morning: average(ws.filter((s) => s.when === 'morning'), L),
      evening: average(ws.filter((s) => s.when === 'evening'), L),
      all: average(ws, L),
    }));
  const thisWeek = between(sets, weekStart(today), today, 'morning');
  const doneToday = thisWeek.some((s) => s.date === today);
  return {
    latest: sets[sets.length - 1],
    last7: average(between(sets, addDays(today, -6), today), L),
    morning14: average(between(sets, addDays(today, -13), today, 'morning'), L),
    evening14: average(between(sets, addDays(today, -13), today, 'evening'), L),
    baseline: opts.baselineStart && opts.baselineEnd
      ? { ...average(between(sets, opts.baselineStart, opts.baselineEnd), L), start: opts.baselineStart, end: opts.baselineEnd }
      : null,
    weeks,
    schedule: { mornings: thisWeek.length, target: opts.morningsPerWeek, dueToday: !doneToday && thisWeek.length < opts.morningsPerWeek },
  };
}
