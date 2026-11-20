import { addDays, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { CHECK_ITEMS } from '../data/checkins';
import { OUTCOMES } from './testEngine';
import { noticeFor } from './effect';
import { mean, stdev } from './stats';

// Weekdays and seasons: how a measure runs on each day of the week and in
// each season, against your own usual.
//  - weekdays: each value minus the average of its own week (Mon-Sun), so a
//    good or bad stretch doesn't make one weekday look different;
//  - seasons: each value minus the average of its own year, then averaged per
//    season per year, and the years compared, so one unusual year (a keto
//    start, a holiday) counts once rather than for every day of it.

export interface Measure {
  id: string;
  label: string;
  better: 'higher' | 'lower';
  unit: string;
  digits: number;
  value: (byDate: Map<IsoDate, DayRow>, date: IsoDate) => number | null;
  /** The finding outcome it matches, for the smallest change you'd notice. */
  notice?: string;
}

const num = (b: Map<IsoDate, DayRow>, d: IsoDate, k: string) => {
  const v = b.get(d)?.f[k];
  return typeof v === 'number' ? v : null;
};

const fromOutcome = (id: string, label: string, digits = 0): Measure | null => {
  const o = OUTCOMES.find((x) => x.id === id);
  return o ? { id, label, better: o.better, unit: o.unit ?? '', digits, value: o.value, notice: id } : null;
};

/** Night measures sit on the evening they start (a Friday night is Friday). */
export const MEASURES: Measure[] = [
  fromOutcome('sleep_score_night', 'Sleep score (that night)'),
  fromOutcome('sleep_hours_night', 'Hours asleep (that night)', 1),
  fromOutcome('hrv_night', 'HRV (that night)'),
  fromOutcome('lowest_hr_night', 'Lowest heart rate (that night)'),
  fromOutcome('readiness_next', 'Readiness (next morning)'),
  fromOutcome('stress_same', 'High-stress minutes'),
  fromOutcome('steps_same', 'Steps'),
  fromOutcome('walk_same', 'Walking minutes'),
  fromOutcome('net_carbs_same', 'Net carbs', 0),
  fromOutcome('caffeine_same', 'Caffeine'),
  fromOutcome('alcohol_same', 'Alcohol (standard drinks)', 1),
  fromOutcome('kcal_same', 'Calories'),
  fromOutcome('fast_hours_same', 'Fast length', 1),
  fromOutcome('weight_change_next', 'Weight change to next morning', 2),
  fromOutcome('ketosis_same', 'Ketosis', 1),
  ...CHECK_ITEMS.map((it): Measure => it.key === 'stool'
    ? { id: 'check_stool', label: 'Stool, how far from type 4', better: 'lower', unit: '', digits: 1, value: (b, d) => num(b, d, 'check.stoolOff'), notice: 'check_stool_next' }
    : { id: `check_${it.key}`, label: it.label, better: it.better === 'lower' ? 'lower' : 'higher', unit: '', digits: 1, value: (b, d) => num(b, d, `check.${it.key}`), notice: `check_${it.key}_next` }),
].filter((m): m is Measure => !!m);

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const SEASONS = ['Summer', 'Autumn', 'Winter', 'Spring'] as const;

/** 0 = Monday. */
export const weekdayOf = (d: IsoDate) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;

/** Summer is Dec-Feb in the south, Jun-Aug in the north. December counts with the year it leads into. */
export function seasonOf(d: IsoDate, hemisphere: 'south' | 'north'): { season: number; year: number } {
  const m = Number(d.slice(5, 7));
  let y = Number(d.slice(0, 4));
  if (m === 12) y++;
  const southern = m === 12 || m <= 2 ? 0 : m <= 5 ? 1 : m <= 8 ? 2 : 3;
  return { season: hemisphere === 'south' ? southern : (southern + 2) % 4, year: y };
}

export interface Bar {
  label: string;
  /** Difference from your usual, in the measure's units. */
  diff: number | null;
  /** Plain average, for reading. */
  avg: number | null;
  n: number;
  /** How sure the difference isn't luck, 0.5 to 1. */
  sure: number;
}

export interface Pattern {
  measure: Measure;
  usual: number | null;
  sd: number;
  notice: number;
  weekdays: Bar[];
  seasons: Bar[];
  /** Years that had data in at least two seasons. */
  years: number;
}

/** Normal tail: how sure a gap of z standard errors isn't zero. */
const sureOf = (z: number) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return 1 - p;
};

export function pattern(byDate: Map<IsoDate, DayRow>, m: Measure, today: IsoDate, hemisphere: 'south' | 'north', settings?: Record<string, string>): Pattern {
  const dates = [...byDate.keys()].filter((d) => d < today).sort();
  const vals: { d: IsoDate; v: number }[] = [];
  for (const d of dates) {
    const v = m.value(byDate, d);
    if (v != null && Number.isFinite(v)) vals.push({ d, v });
  }
  const all = vals.map((x) => x.v);
  const sd = stdev(all) || 1;
  const notice = m.notice ? noticeFor(m.notice, settings, sd) : sd / 5;

  // Weekdays: minus the week's own average (weeks with 4+ values).
  const weekKey = (d: IsoDate) => addDays(d, -weekdayOf(d));
  const weeks = new Map<string, number[]>();
  for (const x of vals) {
    const k = weekKey(x.d);
    const w = weeks.get(k);
    if (w) w.push(x.v);
    else weeks.set(k, [x.v]);
  }
  const weekMean = new Map([...weeks].map(([k, v]) => [k, v.length >= 4 ? mean(v)! : null]));
  const byDay: { res: number[]; raw: number[] }[] = WEEKDAYS.map(() => ({ res: [], raw: [] }));
  for (const x of vals) {
    const w = weekMean.get(weekKey(x.d));
    if (w == null) continue;
    const i = weekdayOf(x.d);
    byDay[i].res.push(x.v - w);
    byDay[i].raw.push(x.v);
  }
  const weekdays = byDay.map((b, i): Bar => {
    const diff = b.res.length >= 8 ? mean(b.res) : null;
    const se = b.res.length >= 8 ? (stdev(b.res) || sd) / Math.sqrt(b.res.length) : null;
    return { label: WEEKDAYS[i], diff, avg: mean(b.raw), n: b.res.length, sure: diff != null && se ? sureOf(diff / se) : 0.5 };
  });

  // Seasons: minus the year's own average, one number per season per year.
  const years = new Map<number, number[]>();
  const tagged = vals.map((x) => ({ ...x, ...seasonOf(x.d, hemisphere) }));
  for (const x of tagged) {
    const y = years.get(x.year);
    if (y) y.push(x.v);
    else years.set(x.year, [x.v]);
  }
  const yearMean = new Map([...years].map(([k, v]) => [k, v.length >= 60 ? mean(v)! : null]));

  const blocks = new Map<string, { season: number; res: number[]; raw: number[] }>();
  for (const x of tagged) {
    const y = yearMean.get(x.year);
    if (y == null) continue;
    const k = `${x.year}:${x.season}`;
    const b = blocks.get(k) ?? { season: x.season, res: [], raw: [] };
    b.res.push(x.v - y);
    b.raw.push(x.v);
    blocks.set(k, b);
  }
  const usable = [...blocks.values()].filter((b) => b.res.length >= 20);
  const yearsWith = new Set([...blocks.keys()].filter((k) => (blocks.get(k)!.res.length >= 20)).map((k) => k.split(':')[0]));
  const seasons = SEASONS.map((label, s): Bar => {
    const bs = usable.filter((b) => b.season === s);
    const means = bs.map((b) => mean(b.res)!);
    const diff = means.length ? mean(means) : null;
    // With one year, use the days (similar days counted as a week each); with more, the spread between years.
    const se = means.length >= 2 ? (stdev(means) || sd / 3) / Math.sqrt(means.length) : bs.length === 1 ? (stdev(bs[0].res) || sd) / Math.sqrt(bs[0].res.length / 7) : null;
    return { label, diff, avg: mean(bs.flatMap((b) => b.raw)), n: means.length, sure: diff != null && se ? sureOf(diff / se) : 0.5 };
  });
  return { measure: m, usual: mean(all), sd, notice, weekdays, seasons, years: yearsWith.size };
}

export interface Standout {
  measure: Measure;
  what: 'weekday' | 'season';
  bar: Bar;
  /** Whether the difference is the good direction. */
  good: boolean;
  /** Size in units of the measure's spread, for ordering. */
  size: number;
}

/** The weekday and season differences that are big enough to notice and 90%+ sure. */
export function standouts(ps: Pattern[]): Standout[] {
  const out: Standout[] = [];
  for (const p of ps) {
    for (const [what, bars] of [['weekday', p.weekdays], ['season', p.seasons]] as const) {
      for (const b of bars) {
        if (b.diff == null || b.sure < 0.9 || Math.abs(b.diff) < p.notice) continue;
        out.push({ measure: p.measure, what, bar: b, good: (b.diff > 0) === (p.measure.better === 'higher'), size: Math.abs(b.diff) / p.sd });
      }
    }
  }
  return out.sort((a, b) => b.size - a.size);
}
