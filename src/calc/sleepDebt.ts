// Sleep debt: the last 14 nights against how much you need. "Need" comes from
// your own best-rested weeks: the weeks in the last 6 months with the highest
// readiness (or sleep score when there's no readiness), and how long you slept
// in them. Short nights add to the debt, long nights pay it back, and it
// never goes below zero.

import { addDays, weekStart, type IsoDate } from '../data/dates';
import type { OuraDay } from '../data/oura';

export interface SleepNeed { hours: number; weeks: number; from: 'readiness' | 'sleep score' | 'default' }
export interface SleepDebt {
  need: SleepNeed;
  /** Hours owed now. */
  debt: number;
  nights: { date: IsoDate; hours: number | null }[];
  /** Nights in the 14 with a sleep time. */
  counted: number;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function sleepNeed(days: OuraDay[], today: IsoDate): SleepNeed {
  const from = addDays(today, -182);
  const weeks = new Map<IsoDate, OuraDay[]>();
  for (const d of days) {
    if (d.date < from || d.date > today || d.sleepMin == null) continue;
    const w = weekStart(d.date);
    weeks.set(w, [...(weeks.get(w) ?? []), d]);
  }
  const full = [...weeks.values()].filter((ds) => ds.length >= 5);
  const pick = (get: (d: OuraDay) => number | null, from: SleepNeed['from']): SleepNeed | null => {
    const scored = full
      .map((ds) => ({ ds, s: ds.map(get).filter((v): v is number => v != null) }))
      .filter((w) => w.s.length >= 4)
      .map((w) => ({ score: mean(w.s), hours: mean(w.ds.map((d) => d.sleepMin! / 60)) }))
      .sort((a, b) => b.score - a.score);
    if (scored.length < 8) return null;
    const top = scored.slice(0, Math.max(2, Math.round(scored.length / 4)));
    const hours = Math.min(9.5, Math.max(6, mean(top.map((t) => t.hours))));
    return { hours: Math.round(hours * 4) / 4, weeks: top.length, from };
  };
  return pick((d) => d.readiness, 'readiness') ?? pick((d) => d.sleepScore, 'sleep score') ?? { hours: 7.5, weeks: 0, from: 'default' };
}

export function sleepDebt(days: OuraDay[], today: IsoDate, nightsBack = 14): SleepDebt {
  const need = sleepNeed(days, today);
  const by = new Map(days.map((d) => [d.date, d]));
  const nights: SleepDebt['nights'] = [];
  for (let i = nightsBack - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const m = by.get(date)?.sleepMin;
    nights.push({ date, hours: m == null ? null : m / 60 });
  }
  let debt = 0;
  for (const n of nights) if (n.hours != null) debt = Math.max(0, debt + need.hours - n.hours);
  return { need, debt, nights, counted: nights.filter((n) => n.hours != null).length };
}
