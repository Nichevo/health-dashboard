import { addDays, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import type { FindingRecord } from '../data/findings';
import { MOOD_OUTCOME, OUTCOMES } from './testEngine';
import { habitSeries, laggedSeries, type Finding, type Habit } from './findings';
import { mean } from './stats';

// The findings part of the weekly summary, broken up so it reads easily:
// one line per habit (or per pair of opposite habits, like early and late
// bedtimes), grouped by what they affect, each with what it changes and
// which way, a 14-day mini chart, and a few warnings: on-and-off findings,
// too few days to chart, and why a finding faded. Findings that only say
// food explains food ("under 1,400 kcal → calories that day") are kept
// aside as obvious.

export type Area = 'Weight' | 'Sleep and recovery' | 'Food, ketosis and glucose' | 'Stress and heart' | 'Activity' | 'Drinks' | 'How you feel' | 'Other';
export const AREA_ORDER: Area[] = ['Weight', 'Sleep and recovery', 'Food, ketosis and glucose', 'Stress and heart', 'Activity', 'Drinks', 'How you feel', 'Other'];

export function areaOf(outcome: string): Area {
  if (outcome.startsWith('weight_')) return 'Weight';
  if (/^(sleep_|awake_|latency_|readiness_|hrv_|lowest_hr_)/.test(outcome)) return 'Sleep and recovery';
  if (/^(ketosis|net_carbs|kcal|calories|glucose|fast_hours)/.test(outcome)) return 'Food, ketosis and glucose';
  if (/^(stress_|daytime_hr)/.test(outcome)) return 'Stress and heart';
  if (/^(steps_|walk_)/.test(outcome)) return 'Activity';
  if (/^(caffeine|alcohol)/.test(outcome)) return 'Drinks';
  if (outcome.startsWith('check_') || outcome === MOOD_OUTCOME) return 'How you feel';
  return 'Other';
}

/** Same-day food outcomes: a food habit "changing" these tells you nothing new. */
const FOOD_OUTCOMES = new Set(['net_carbs_same', 'kcal_same', 'calories_same', 'fast_hours_same']);
const FOOD_SOURCE = /^field:(food\.|day\.eatHours|fast\.|fastStart|fastEnd|histamine|ketosis)/;

/** Food explaining food: obvious, so kept aside by default. */
export function isObvious(f: Pick<Finding, 'habit' | 'outcome' | 'kind'>): boolean {
  if (!FOOD_OUTCOMES.has(f.outcome) || f.kind === 'later') return false;
  return FOOD_SOURCE.test(f.habit.source) || (!!f.habit.and && FOOD_SOURCE.test(f.habit.and.source));
}

/** A finding read on habits 2 or 3 days before: the lag from its key. */
export const lagOf = (key: string) => Number(/~lag(\d)>/.exec(key)?.[1] ?? 0);

/** "Weight change next morning", without the "to". */
const outcomeText = (label: string) => label.replace(/ change to /, ' change ').replace(/ \(FatSecret\)/, '');

export interface WeekEffect {
  f: Finding;
  rec: FindingRecord;
  /** "Hours asleep that night". */
  what: string;
  /** "+0.4 h" style gap, signed, in the outcome's unit. */
  gap: number;
  helps: boolean;
}

export interface WeekHabit {
  habit: Habit;
  /** 1 or 2: the colour on the mini chart. */
  mark: 1 | 2;
  effects: WeekEffect[];
}

export interface WeekLine {
  id: string;
  group: 'confirmed' | 'faded';
  area: Area;
  /** One habit, or two opposite ones on the same measure (early and late bedtime). */
  habits: WeekHabit[];
  /** The finding the mini chart shows: the line's most important. */
  lead: Finding;
  /** Order within its area, lowest first. */
  rank: number;
  obvious: boolean;
  /** Moved in and out of a group several times. */
  onOff: boolean;
  /** For faded lines: why, in a few words. */
  fadedWhy?: string;
}

export interface WeekGroups {
  confirmed: { area: Area; lines: WeekLine[] }[];
  faded: { area: Area; lines: WeekLine[] }[];
  /** Obvious lines, kept aside. */
  obvious: WeekLine[];
  /** Findings this week, counted one per habit and outcome. */
  counts: { confirmed: number; faded: number };
}

/** Group changes counted in the Findings tab from which a finding counts as on and off. */
export const ON_OFF_MOVES = 3;

const opposite = (a: Habit, b: Habit) =>
  a.source === b.source && !a.and && !b.and && a.value !== b.value &&
  ((a.rule === 'below' && b.rule === 'at_least') || (a.rule === 'at_least' && b.rule === 'below') ||
    (a.rule === 'before_time' && b.rule === 'after_time') || (a.rule === 'after_time' && b.rule === 'before_time'));

/** Why a faded finding faded, from its last 12 months and your last 4 weeks. */
export function fadedWhy(f: Finding, byDate: Map<IsoDate, DayRow>, today: IsoDate): string {
  const lag = lagOf(f.key);
  const dates = Array.from({ length: 28 }, (_, i) => addDays(today, i - 28));
  let on = habitSeries(dates, byDate, f.habit);
  if (lag) on = laggedSeries(on, lag);
  if (f.kind !== 'buildup' && f.kind !== 'event' && !on.some((m) => m === true)) return 'Not done in the last 4 weeks';
  const recent = f.eras.find((e) => e.label === 'Last 12 months');
  if (recent && recent.test < 10) return 'Done too rarely in the last 12 months to tell';
  if (f.change === 'reversed') return 'Now goes the other way';
  return 'Weaker in the last 12 months';
}

/**
 * The week's new findings as lines. `news` are the Findings tab records that
 * moved this week; `live` the findings worked out now (for sizes and which
 * way). Records with no live finding are left out.
 */
export function weekLines(news: FindingRecord[], live: Finding[], rankOf: (f: Finding, rec: FindingRecord) => number, byDate: Map<IsoDate, DayRow>, today: IsoDate): WeekGroups {
  const byKey = new Map(live.map((f) => [f.key, f]));
  const counts = { confirmed: 0, faded: 0 };
  const lines = new Map<string, WeekLine>();
  for (const rec of news) {
    const f = byKey.get(rec.key);
    const group = rec.group === 'confirmed' ? 'confirmed' : rec.group === 'faded' ? 'faded' : null;
    if (!f || !group || f.group !== group) continue;
    counts[group]++;
    const area = areaOf(f.outcome);
    const obvious = isObvious(f);
    const hKey = f.key.split('>')[0].replace(/~(lag\d|build|event)$/, '') + (lagOf(f.key) ? `~${lagOf(f.key)}` : '') + (f.kind === 'buildup' ? '~b' : f.kind === 'event' ? '~e' : '');
    const id = `${group}|${area}|${obvious ? 'o' : ''}|${hKey}`;
    const eff: WeekEffect = { f, rec, what: outcomeText(f.outcomeLabel), gap: f.gap, helps: f.helps };
    const rank = rankOf(f, rec);
    const have = lines.get(id);
    if (have) {
      have.habits[0].effects.push(eff);
      if (rank < have.rank) { have.rank = rank; have.lead = f; }
      have.onOff ||= (rec.moves ?? 0) >= ON_OFF_MOVES;
    } else {
      lines.set(id, { id, group, area, habits: [{ habit: f.habit, mark: 1, effects: [eff] }], lead: f, rank, obvious, onOff: (rec.moves ?? 0) >= ON_OFF_MOVES });
    }
  }
  // Two opposite habits on the same measure (before 22:15 / 23:15 or later) become one line.
  const list = [...lines.values()];
  const merged: WeekLine[] = [];
  const used = new Set<string>();
  for (const a of list) {
    if (used.has(a.id)) continue;
    const b = list.find((x) => x !== a && !used.has(x.id) && x.group === a.group && x.area === a.area && x.obvious === a.obvious && lagOf(x.lead.key) === lagOf(a.lead.key) && x.lead.kind === a.lead.kind && opposite(a.habits[0].habit, x.habits[0].habit));
    used.add(a.id);
    if (!b) { merged.push(a); continue; }
    used.add(b.id);
    const [first, second] = a.rank <= b.rank ? [a, b] : [b, a];
    merged.push({ ...first, id: `${first.id}+${second.id}`, habits: [first.habits[0], { ...second.habits[0], mark: 2 }], onOff: a.onOff || b.onOff });
  }
  for (const l of merged) {
    for (const h of l.habits) h.effects.sort((x, y) => rankOf(x.f, x.rec) - rankOf(y.f, y.rec) || y.f.pNotice - x.f.pNotice);
    if (l.group === 'faded') l.fadedWhy = fadedWhy(l.lead, byDate, today);
  }
  const byArea = (group: 'confirmed' | 'faded') =>
    AREA_ORDER.map((area) => ({ area, lines: merged.filter((l) => l.group === group && l.area === area && !l.obvious).sort((x, y) => x.rank - y.rank || y.lead.pNotice - x.lead.pNotice) })).filter((g) => g.lines.length);
  return { confirmed: byArea('confirmed'), faded: byArea('faded'), obvious: merged.filter((l) => l.obvious), counts };
}

export interface MiniDay {
  date: IsoDate;
  value: number | null;
  /** 0 = neither habit, 1 = the first, 2 = the second (a pair). */
  mark: 0 | 1 | 2;
}

export interface MiniChart {
  days: MiniDay[];
  /** Average on days with each habit, and on the other days, over these days. */
  avg: { with1: number | null; with2: number | null; without: number | null };
  n: { with1: number; with2: number; without: number; values: number };
  /** Why a comparison can't be shown, if it can't. */
  thin?: string;
}

export const MINI_DAYS = 14;
const MIN_HABIT_DAYS = 2;
const MIN_VALUES = 5;

/** The last 14 days (to yesterday) of a line's lead outcome, with its habit days marked. */
export function miniChart(byDate: Map<IsoDate, DayRow>, line: Pick<WeekLine, 'habits' | 'lead'>, today: IsoDate): MiniChart {
  const def = OUTCOMES.find((o) => o.id === line.lead.outcome);
  const lag = lagOf(line.lead.key);
  // A little extra before, for habits read 2 or 3 days before.
  const all = Array.from({ length: MINI_DAYS + lag }, (_, i) => addDays(today, i - MINI_DAYS - lag));
  const series = line.habits.map((h) => {
    const on = habitSeries(all, byDate, h.habit);
    return (lag ? laggedSeries(on, lag) : on).slice(lag);
  });
  const dates = all.slice(lag);
  const days: MiniDay[] = dates.map((date, i) => ({
    date,
    value: def ? def.value(byDate, date) : null,
    mark: series[0][i] === true ? 1 : series[1]?.[i] === true ? 2 : 0,
  }));
  const vals = (m: 0 | 1 | 2) => days.filter((d) => d.mark === m && d.value != null).map((d) => d.value!);
  const v1 = vals(1);
  const v2 = vals(2);
  const v0 = vals(0);
  const values = days.filter((d) => d.value != null).length;
  const habitDays = days.filter((d) => d.mark !== 0).length;
  const name = line.habits.length > 1 ? 'either habit' : 'it';
  let thin: string | undefined;
  if (!values) thin = 'No readings in the last 2 weeks';
  else if (values < MIN_VALUES) thin = `Only ${values} reading${values === 1 ? '' : 's'} in the last 2 weeks, too few to compare`;
  else if (habitDays < MIN_HABIT_DAYS) thin = habitDays ? `Only 1 day with ${name} in the last 2 weeks, too few to compare` : `No days with ${name} in the last 2 weeks`;
  else if (!v0.length && line.habits.length === 1) thin = 'Done every day in the last 2 weeks, so nothing to compare with';
  return { days, avg: { with1: mean(v1), with2: mean(v2), without: mean(v0) }, n: { with1: v1.length, with2: v2.length, without: v0.length, values }, thin };
}
