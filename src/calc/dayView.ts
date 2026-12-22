// One day, everything: what happened on a single date, as lanes on a
// 24-hour strip (midnight to midnight) plus that day's numbers, with body
// signals marked usual / low / high against the 60 days before.

import { addDays, isoToSerial, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { toMinutes } from '../data/drinks';
import { spans } from './day';
import { moveInfo } from './exercises';
import { DAILY_NORMAL, normalBand, where, type Where, type XY } from './normal';
import { CHECK_ITEMS, answerText } from '../data/checkins';
import type { OuraDay } from '../data/oura';

export type LaneKey = 'sleep' | 'eat' | 'drinks' | 'supps' | 'move' | 'checkin';

/** Hours from midnight of the day (0–24). */
export interface LaneBar { a: number; b: number; kind: string; label: string }
export interface LaneMark { h: number; kind: string; label: string }
export interface Lane { key: LaneKey; label: string; bars: LaneBar[]; marks: LaneMark[]; /** Things that happened that day with no time. */ untimed: string[] }

export interface DayNumber {
  label: string;
  value: number | null;
  text: string;
  /** Against your normal, for body signals only. */
  where?: Where;
  better?: 'high' | 'low';
  usual?: { lo: number; hi: number };
}
export interface NumberGroup { title: string; rows: DayNumber[] }

export interface DayView {
  date: IsoDate;
  lanes: Lane[];
  groups: NumberGroup[];
  checkin: { answers: { label: string; text: string }[]; tags: string[]; note: string } | null;
  /** Life event covering this day, if any. */
  event: string | null;
  /** Anything at all recorded for this day. */
  hasData: boolean;
}

const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const hours = (t: string | null | undefined) => {
  const m = toMinutes(t ?? null);
  return m == null ? null : m / 60;
};
const fmtN = (v: number | null, dp = 0, unit = '') => (v == null ? '–' : `${v.toLocaleString('en-NZ', { maximumFractionDigits: dp, minimumFractionDigits: dp })}${unit ? ` ${unit}` : ''}`);

/** Where `value` on `date` sits against the 60 days before it. */
export function againstNormal(days: OuraDay[], get: (d: OuraDay) => number | null, date: IsoDate): { where: Where; lo: number; hi: number } | null {
  const x = isoToSerial(date);
  const today = days.find((d) => d.date === date);
  const v = today ? get(today) : null;
  if (v == null) return null;
  const hist: XY[] = [];
  for (const d of days) {
    if (d.date >= date) continue;
    const y = get(d);
    if (y != null) hist.push({ x: isoToSerial(d.date), y });
  }
  const [b] = normalBand(hist, DAILY_NORMAL, [x]);
  return b ? { where: where(v, b), lo: b.lo, hi: b.hi } : null;
}

export function dayView(model: Model, date: IsoDate, now: number): DayView {
  const from = isoToSerial(date);
  const to = from + 1;
  const h = (serial: number) => (serial - from) * 24;
  const row = model.byDate.get(date);
  const oura = model.oura.byDate.get(date);

  // ---- Lanes ----
  const sp = spans(model.fasts, model.nights, from, Math.min(to, Math.max(now, from)), now, model.settings.fastGoalHours);
  const sleep: Lane = {
    key: 'sleep', label: 'Sleep', marks: [], untimed: [],
    bars: sp.filter((s) => s.kind === 'bed' || s.kind === 'sleep').map((s) => ({ a: h(s.a), b: h(s.b), kind: s.kind, label: s.kind === 'sleep' ? 'Asleep' : 'In bed' })),
  };
  const eat: Lane = {
    key: 'eat', label: 'Eating', marks: [], untimed: [],
    bars: sp.filter((s) => s.kind === 'eat' || s.kind === 'fast').map((s) => ({ a: h(s.a), b: h(s.b), kind: s.kind, label: s.kind === 'eat' ? 'Eating window' : 'Fasting' })),
  };
  if (!eat.bars.length && row?.f.mealNote) eat.untimed.push(String(row.f.mealNote));

  const drinks: Lane = { key: 'drinks', label: 'Drinks', bars: [], marks: [], untimed: [] };
  for (const d of model.food.drinks.filter((x) => x.date === date)) {
    const t = hours(d.time);
    const label = `${d.name || d.kind} ${d.ml} ml`;
    if (t == null) drinks.untimed.push(label);
    else drinks.marks.push({ h: t, kind: (d.alcohol ?? 0) > 0 ? 'alcohol' : (d.caffeine ?? 0) > 5 ? 'caffeine' : 'water', label: `${d.time} ${label}` });
  }

  const supps: Lane = { key: 'supps', label: 'Supplements', bars: [], marks: [], untimed: [] };
  const logged = model.supps.log.filter((s) => s.date === date);
  for (const s of logged) {
    const t = hours(s.time);
    const label = s.amount != null ? `${s.name} ${s.amount}${s.unit ? ` ${s.unit}` : ''}` : s.name;
    if (t == null) supps.untimed.push(label);
    else supps.marks.push({ h: t, kind: 'supp', label: `${s.time} ${label}` });
  }
  const names = new Set(logged.map((s) => s.name.toLowerCase()));
  for (const [col, taken] of Object.entries(row?.supps ?? {})) if (taken && !names.has(col.toLowerCase())) supps.untimed.push(col);

  const move: Lane = { key: 'move', label: 'Moving', bars: [], marks: [], untimed: [] };
  for (const w of model.oura.workouts.filter((x) => x.date === date)) {
    const t = hours(w.start);
    const label = `${w.activity || 'Workout'} ${Math.round(w.minutes)} min`;
    if (t == null) move.untimed.push(label);
    else move.bars.push({ a: t, b: Math.min(24, t + w.minutes / 60), kind: 'walk', label: `${w.start} ${label}` });
  }
  for (const [key, e] of Object.entries(row?.ex ?? {})) {
    if (e.actual == null || e.actual <= 0) continue;
    const def = model.cols.exercises.find((x) => x.def.key === key)?.def;
    move.untimed.push(`${def?.label ?? key} ${e.actual}${def?.unit ? ` ${def.unit}` : ''}${e.kg ? ` at ${e.kg} kg` : ''}`);
  }
  // Rows with amount 0 only change the weight for a move, so there's nothing to show.
  for (const l of model.exercise.log.filter((x) => x.date === date && x.amount > 0)) {
    const info = moveInfo(l.exercise);
    move.untimed.push(`${info?.name ?? l.exercise} ${l.amount}${info ? ` ${info.unit}` : ''}${l.kg ? ` at ${l.kg} kg` : ''}`);
  }

  const ci = model.checkins.find((c) => c.date === date) ?? null;
  const checkin: Lane = { key: 'checkin', label: 'Check-in', bars: [], marks: [], untimed: [] };
  if (ci) {
    const parts: [string | undefined, string][] = [[ci.time, 'Wake up'], [ci.mmTime, 'Mid-morning'], [ci.midTime, 'Midday'], [ci.eveTime, 'Evening']];
    for (const [t, label] of parts) {
      const hh = hours(t);
      if (hh != null) checkin.marks.push({ h: hh, kind: 'checkin', label: `${t} ${label}` });
    }
    if (!checkin.marks.length && Object.keys(ci.values).length) checkin.untimed.push('Answered, no time saved');
  }

  const lanes = [sleep, eat, drinks, supps, move, checkin];

  // ---- Numbers ----
  const days = model.oura.days;
  const body = (label: string, get: (d: OuraDay) => number | null, dp: number, unit: string, better: 'high' | 'low'): DayNumber => {
    const v = oura ? get(oura) : null;
    const w = againstNormal(days, get, date);
    return { label, value: v, text: fmtN(v, dp, unit), better, ...(w ? { where: w.where, usual: { lo: w.lo, hi: w.hi } } : {}) };
  };
  const plain = (label: string, v: number | null, dp = 0, unit = ''): DayNumber => ({ label, value: v, text: fmtN(v, dp, unit) });

  const sleepGroup: NumberGroup = {
    title: 'The night before',
    rows: [
      body('Sleep score', (d) => d.sleepScore, 0, '', 'high'),
      body('Asleep', (d) => (d.sleepMin != null ? d.sleepMin / 60 : null), 1, 'h', 'high'),
      body('Deep sleep', (d) => d.deepMin, 0, 'min', 'high'),
      body('Overnight HRV', (d) => d.hrv, 0, 'ms', 'high'),
      body('Lowest heart rate', (d) => d.lowestHr, 0, 'bpm', 'low'),
      { label: 'Bed to up', value: null, text: oura?.bedtime && oura?.wake ? `${oura.bedtime} – ${oura.wake}` : '–' },
    ],
  };
  const bodyGroup: NumberGroup = {
    title: 'Body',
    rows: [
      body('Readiness', (d) => d.readiness, 0, '', 'high'),
      body('Daytime heart rate', (d) => d.daytimeHr, 0, 'bpm', 'low'),
      plain('Steps', oura?.steps ?? null),
      plain('Weight', n(row?.f.weight), 1, 'kg'),
      { label: 'Morning BP', value: n(row?.f.bpAmSys), text: n(row?.f.bpAmSys) != null && n(row?.f.bpAmDia) != null ? `${n(row?.f.bpAmSys)}/${n(row?.f.bpAmDia)}` : '–' },
      plain('Ketosis', n(row?.f.ketosis), 1),
    ],
  };
  const food = model.food.byDate.get(date);
  const eatH = eat.bars.filter((b) => b.kind === 'eat').reduce((a, b) => a + (b.b - b.a), 0);
  const dd = model.food.drinks.filter((x) => x.date === date);
  const foodGroup: NumberGroup = {
    title: 'Food and drink',
    rows: [
      plain('Calories', food?.kcal ?? n(row?.f.calories), 0, 'kcal'),
      plain('Carbs', food?.carbs ?? n(row?.f.carbs), 0, 'g'),
      plain('Protein', food?.protein ?? n(row?.f.protein), 0, 'g'),
      plain('Fasting', model.fastDaily.get(date) ?? n(row?.f.fastHours), 1, 'h'),
      plain('Eating window', eatH > 0 ? eatH : null, 1, 'h'),
      plain('Drinks', dd.length ? dd.reduce((a, d) => a + d.ml, 0) / 1000 : null, 1, 'L'),
      plain('Caffeine', dd.length ? dd.reduce((a, d) => a + (d.caffeine ?? 0), 0) : null, 0, 'mg'),
      plain('Alcohol', dd.length ? dd.reduce((a, d) => a + (d.alcohol ?? 0), 0) : null, 1, 'std'),
    ],
  };
  const g = model.glucose.find((x) => x.date === date);
  const groups = [sleepGroup, bodyGroup, foodGroup];
  if (g) groups.push({ title: 'Glucose', rows: [plain('Average', g.avg, 1, 'mmol/L'), plain('Highest', g.high, 1), plain('In range', g.inRange, 0, '%')] });

  let checkinOut: DayView['checkin'] = null;
  if (ci) {
    const answers: { label: string; text: string }[] = [];
    for (const [k, v] of Object.entries(ci.values)) {
      const [base, ...rest] = k.split('_');
      const item = CHECK_ITEMS.find((x) => x.key === k) ?? CHECK_ITEMS.find((x) => k.startsWith(`${x.key}_`)) ?? CHECK_ITEMS.find((x) => x.key === base);
      const part = item && k !== item.key ? k.slice(item.key.length + 1).replace(/_/g, ' ') : rest.join(' ');
      const label = `${item?.label ?? base}${part ? ` (${part})` : ''}`;
      const text = item ? answerText(item, v) : String(v);
      answers.push({ label, text });
    }
    checkinOut = { answers, tags: ci.tags, note: ci.note };
  }

  const ev = model.lifeEvents.find((e) => e.from <= date && (e.to ?? '9999-12-31') >= date);
  const hasData = !!(row || oura || food || g || ci || lanes.some((l) => l.bars.length || l.marks.length || l.untimed.length));
  return { date, lanes, groups, checkin: checkinOut, event: ev ? `${ev.kind}${ev.note ? `: ${ev.note}` : ''}` : null, hasData };
}

/** Previous and next day, for the arrows. */
export const nearDays = (date: IsoDate) => ({ prev: addDays(date, -1), next: addDays(date, 1) });
