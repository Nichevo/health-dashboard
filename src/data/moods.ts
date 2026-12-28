import { addDays, isIsoDate, type IsoDate } from './dates';
import { planDayWrite, type TabWrite } from './dayTab';
import { readTable, toDate, toNum, type OuraDay } from './oura';
import type { DayRow } from './tracking';

// The two files swapped with LifeHelper (lifeHelper.ts fetches and sends them),
// and the tab its moods are kept in. That mood is the day's average of what you
// log in LifeHelper, 1 to 5. It is kept apart from the mood in this app's own
// check-ins everywhere: another tab, another field, another measure.

const DATE = 'Date';
const MOOD = 'Mood (LifeHelper)';
const CHECKINS = 'LifeHelper check-ins';
/** Where a day's LifeHelper mood goes on its Tracking day. */
export const MOOD_FIELD = 'lifehelper.mood';

export interface MoodDay {
  date: IsoDate;
  mood: number;
  /** How many logs the average came from. */
  checkins: number | null;
}

const between = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** LifeHelper's file. Days that can't be right are left out; a file that isn't what it should be is an error. */
export function readMoodFile(body: string, today: IsoDate): MoodDay[] {
  let o: { from?: unknown; version?: unknown; days?: unknown } | null;
  try { o = JSON.parse(body); } catch { o = null; }
  if (!o || o.from !== 'LifeHelper' || !Array.isArray(o.days)) throw new Error("LifeHelper's mood file couldn't be read.");
  if (o.version !== 1) throw new Error("LifeHelper's mood file is a newer kind than this app knows.");
  const out = new Map<IsoDate, MoodDay>();
  for (const d of o.days as ({ date?: unknown; mood?: unknown; checkins?: unknown } | null)[]) {
    const date = d?.date;
    if (typeof date !== 'string' || !isIsoDate(date) || date > addDays(today, 1) || !between(d!.mood, 1, 5)) continue;
    out.set(date, { date, mood: d!.mood, checkins: between(d!.checkins, 1, 1000) ? Math.round(d!.checkins) : null });
  }
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function parseMoods(rows: unknown[][]): MoodDay[] {
  const byDate = new Map<IsoDate, MoodDay>();
  for (const get of readTable(rows).rows) {
    const date = toDate(get(DATE));
    const mood = toNum(get(MOOD));
    if (date && between(mood, 1, 5)) byDate.set(date, { date, mood, checkins: toNum(get(CHECKINS)) });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The days that aren't saved yet, or were saved with another mood. */
export function changedMoods(saved: MoodDay[], now: MoodDay[]): MoodDay[] {
  const have = new Map(saved.map((d) => [d.date, d]));
  return now.filter((d) => { const h = have.get(d.date); return h?.mood !== d.mood || h.checkins !== d.checkins; });
}

export const planMoodWrite = (rows: unknown[][], days: MoodDay[]): TabWrite | null =>
  planDayWrite(rows, [DATE, MOOD, CHECKINS], days.map((d) => ({ date: d.date, cells: { [MOOD]: d.mood, [CHECKINS]: d.checkins ?? '' } })), () => false);

/** Copies each LifeHelper mood onto its Tracking day. */
export function mergeMoods(days: DayRow[], moods: MoodDay[]): void {
  const by = new Map(moods.map((m) => [m.date, m.mood]));
  for (const d of days) {
    const m = by.get(d.date);
    if (m != null) d.f[MOOD_FIELD] = m;
  }
}

/** How far back the stress file goes. LifeHelper asks for a year or more. */
const STRESS_DAYS = 400;

export interface StressDay { date: IsoDate; stressHighMin?: number; recoveryHighMin?: number; hrv?: number; restingHr?: number; readiness?: number }

/** The days in the stress file: whole numbers in the ranges LifeHelper takes, and nothing for what is missing. */
export function stressDays(days: OuraDay[], today: IsoDate): StressDay[] {
  const from = addDays(today, -STRESS_DAYS);
  const out: StressDay[] = [];
  for (const d of days) {
    if (d.date <= from || d.date > today) continue;
    const day: StressDay = { date: d.date };
    const put = (key: Exclude<keyof StressDay, 'date'>, v: number | null, lo: number, hi: number) => { if (between(v, lo, hi)) day[key] = Math.round(v); };
    put('stressHighMin', d.stressMin, 0, 1440);
    put('recoveryHighMin', d.recoveryMin, 0, 1440);
    put('hrv', d.hrv, 1, 300);
    put('restingHr', d.lowestHr, 20, 200);
    put('readiness', d.readiness, 0, 100);
    if (Object.keys(day).length > 1) out.push(day);
  }
  return out;
}

export const stressFile = (days: StressDay[], written: Date): string =>
  JSON.stringify({ from: 'HealthDashboard', version: 1, written: written.toISOString().replace(/\.\d+Z$/, 'Z'), days });
