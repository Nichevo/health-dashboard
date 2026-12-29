import { clockText, isClock, isOwn, type Direction, type Goal } from '../data/targets';
import { MOOD_FIELD } from '../data/moods';
import type { IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import { didStrength } from '../data/tracking';
import type { Model } from '../data/store';
import { CHECK_ITEMS } from '../data/checkins';
import { TIME_FIELD, timeGroups } from '../data/timeSpent';
import { keyOf } from './supplements';
import { FULL_DAY_KCAL } from './food';
import { median } from './stats';

// Everything a target can be about, how to read it from a day, and how to put
// a target into words (and a reward's words back into a target).

export interface TargetMeasure {
  key: string;
  label: string;
  unit: string;
  dp: number;
  group: string;
  dir: Direction;
  /** A number to start from. */
  start: number;
  step: number;
  /** Jumps about from day to day, so reaching or holding a level goes by the 7-day average. */
  smooth?: boolean;
  /** Builds up over the day: a low number before the day is over, or on a thinly logged day, says nothing yet. */
  adds?: 'day' | 'food';
  /** Did it or didn't: there's no number to set. */
  yes?: boolean;
  /** Nights rather than days. */
  night?: boolean;
}

const m = (group: string, key: string, label: string, unit: string, dp: number, dir: Direction, start: number, step: number, more: Partial<TargetMeasure> = {}): TargetMeasure => ({ group, key, label, unit, dp, dir, start, step, ...more });
const smooth = { smooth: true };
const night = { night: true };

const FIXED: TargetMeasure[] = [
  m('Body', 'weight', 'Weight', 'kg', 1, 'under', 80, 0.5, smooth),
  m('Body', 'bodyFat', 'Body fat', '%', 1, 'under', 25, 0.5, smooth),
  m('Body', 'bmi', 'BMI', '', 1, 'under', 25, 0.5, smooth),
  m('Body', 'bpAmSys', 'Morning blood pressure, top number', '', 0, 'under', 130, 1, smooth),
  m('Body', 'bpAmDia', 'Morning blood pressure, bottom number', '', 0, 'under', 85, 1, smooth),
  m('Sleep', 'oura.sleepHours', 'Asleep', 'h', 1, 'over', 7, 0.25, night),
  m('Sleep', 'oura.bedEve', 'In bed', '', 0, 'under', 660, 15, night),
  m('Sleep', 'oura.sleepScore', 'Sleep score', '', 0, 'over', 80, 1, night),
  m('Sleep', 'oura.hrv', 'Overnight HRV', 'ms', 0, 'over', 25, 1, { night: true, smooth: true }),
  m('Sleep', 'oura.lowestHr', 'Lowest heart rate', 'bpm', 0, 'under', 60, 1, { night: true, smooth: true }),
  m('Sleep', 'oura.readiness', 'Readiness', '', 0, 'over', 80, 1),
  m('Food', 'food.netCarbs', 'Net carbs', 'g', 0, 'under', 50, 5, { adds: 'food' }),
  m('Food', 'ketosis', 'Ketosis level', '', 1, 'over', 4, 1),
  m('Food', 'protein', 'Protein', 'g', 0, 'over', 100, 5, { adds: 'food' }),
  m('Food', 'food.kcal', 'Calories', 'kcal', 0, 'under', 2000, 50, { adds: 'food' }),
  m('Food', 'food.fibre', 'Fibre', 'g', 0, 'over', 25, 1, { adds: 'food' }),
  m('Food', 'fast.hours', 'Fast length', 'h', 1, 'over', 16, 0.5),
  m('Food', 'glucose.avg', 'Average glucose', 'mmol/L', 1, 'under', 5.5, 0.1),
  m('Activity', 'strength', 'Strength done', '', 0, 'over', 1, 1, { yes: true, adds: 'day' }),
  m('Activity', 'oura.steps', 'Steps', 'steps', 0, 'over', 8000, 500, { adds: 'day' }),
  m('Activity', 'oura.walkMin', 'Walking', 'min', 0, 'over', 45, 5, { adds: 'day' }),
  m('Drinks', 'drink.litres', 'Drinks', 'L', 1, 'over', 3, 0.1, { adds: 'day' }),
  m('Drinks', 'drink.caffeineMg', 'Caffeine', 'mg', 0, 'under', 400, 25, { adds: 'day' }),
  m('Drinks', 'drink.alcohol', 'Alcohol', 'standard drinks', 1, 'under', 1, 0.5, { adds: 'day' }),
  m('How you feel', 'oura.stressMin', 'High stress', 'min', 0, 'under', 120, 10, { adds: 'day' }),
  m('How you feel', MOOD_FIELD, 'Mood (LifeHelper)', '', 1, 'over', 6, 0.5),
];

/** What you can set a target for: the fixed list, plus your own check-in questions, exercises, supplements and time groups. */
export function targetMeasures(model: Model): TargetMeasure[] {
  const asked = new Set(model.checkins.flatMap((c) => Object.keys(c.values)));
  return [
    ...FIXED,
    ...model.cols.exercises.map(({ def }) => m('Activity', `ex:${def.key}`, `${def.label} in a day`, def.unit === 'reps' ? '' : def.unit, def.unit === 'reps' ? 0 : 1, 'over', 20, 1, { adds: 'day' })),
    ...CHECK_ITEMS.filter((c) => c.better !== 'middle' && asked.has(c.key)).map((c) => m('How you feel', `check.${c.key}`, c.label, `of ${c.max}`, 0, c.better === 'higher' ? 'over' : 'under', c.better === 'higher' ? c.max - 1 : c.min + 2, 1)),
    ...model.supps.items.map((s) => m('Supplements', `supp:${s.key}`, `${s.name} taken`, '', 0, 'over', 1, 1, { yes: true, adds: 'day' })),
    ...timeGroups(model.timeSpent).map((g) => m('Your time', `${TIME_FIELD}${g}`, `Time: ${g}`, 'min', 0, 'over', 60, 15)),
  ];
}

export function measureOf(list: TargetMeasure[], key: string): TargetMeasure {
  return list.find((x) => x.key === key) ?? m('Ticked by you', key, isOwn(key) ? key.slice(4) : key, '', 0, 'over', 1, 1);
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A day's figure for a measure, as it is in your data (null: nothing recorded). */
export function valueOn(model: Model, key: string, date: IsoDate): number | null {
  const d: DayRow | undefined = model.byDate.get(date);
  if (!d) return null;
  if (key === 'bmi') { const kg = kgOf(d); return kg != null && model.settings.heightM ? kg / model.settings.heightM ** 2 : null; }
  if (key === 'weight') return kgOf(d);
  if (key === 'bodyFat') {
    const v = num(d.f.bodyFat);
    if (v == null) return null;
    return (v <= 1 ? v * 100 : v) - scaleShift(model.settings.raw, 'fat', date);
  }
  if (key === 'protein') return model.food.byDate.get(date)?.protein ?? num(d.f.protein);
  if (key === 'drink.litres') { const ml = num(d.f['drink.totalMl']); return ml == null ? null : ml / 1000; }
  if (key === 'strength') return didStrength(d) ? 1 : 0;
  if (key.startsWith('ex:')) return d.ex[key.slice(3)]?.actual ?? null;
  if (key.startsWith('supp:')) { const col = Object.keys(d.supps).find((c) => keyOf(c) === key.slice(5)); return col ? (d.supps[col] ? 1 : 0) : 0; }
  return num(d.f[key]);

  function kgOf(r: DayRow) {
    const kg = num(r.f.weight);
    return kg == null || kg < 40 || kg > 200 ? null : kg - scaleShift(model.settings.raw, 'kg', date);
  }
}

// ---------- a new scale ----------

/** Settings: the day a new scale took over, and the mornings you stood on both. */
export const SCALE_FROM = 'scale_new_from';
export const SCALE_PAIRS = 'scale_both';
/** Mornings on both scales before the difference counts. */
export const SCALE_NEEDED = 5;

export interface ScalePair { date: IsoDate; oldKg: number; newKg: number; oldFat: number; newFat: number }

/** "2027-04-02 95.0 95.4 31.9 33.0; ..." : date, weight on the old and new scale, body fat on the old and new one. */
export function scalePairs(raw: Record<string, string>): ScalePair[] {
  return (raw[SCALE_PAIRS] ?? '').split(';').map((x) => x.trim().split(/\s+/)).filter((p) => p.length === 5 && p.slice(1).every((v) => Number.isFinite(Number(v))))
    .map(([date, ...n]) => { const [oldKg, newKg, oldFat, newFat] = n.map(Number); return { date, oldKg, newKg, oldFat, newFat }; });
}
export const pairsText = (ps: ScalePair[]) => ps.map((p) => [p.date, p.oldKg, p.newKg, p.oldFat, p.newFat].join(' ')).join('; ');

/** How much higher the new scale reads: the middle difference, once there are enough mornings on both. */
export function scaleDifference(raw: Record<string, string>): { kg: number; fat: number } | null {
  const ps = scalePairs(raw);
  if (ps.length < SCALE_NEEDED) return null;
  return { kg: median(ps.map((p) => p.newKg - p.oldKg))!, fat: median(ps.map((p) => p.newFat - p.oldFat))! };
}

let kept: { raw: Record<string, string>; d: ReturnType<typeof scaleDifference> } | undefined;
function scaleShift(raw: Record<string, string>, what: 'kg' | 'fat', date: IsoDate): number {
  if (!raw[SCALE_FROM] || date < raw[SCALE_FROM]) return 0;
  if (kept?.raw !== raw) kept = { raw, d: scaleDifference(raw) };
  return kept.d?.[what] ?? 0;
}

// ---------- days that say too little ----------

const usual = new WeakMap<Model, number>();
/** Food logged below this many calories isn't a whole day: your usual day, a bit over half of it. */
export function thinDay(model: Model): number {
  let k = usual.get(model);
  if (k == null) {
    const last = model.food.days.filter((d) => d.kcal != null && d.kcal >= FULL_DAY_KCAL).slice(-60).map((d) => d.kcal!);
    k = Math.max(FULL_DAY_KCAL, last.length >= 14 ? median(last)! * 0.55 : 0);
    usual.set(model, k);
  }
  return k;
}
/** With a fast this long, little food is what really happened. */
const LONG_FAST = 22;

export type Mark = 'met' | 'missed' | 'unsure' | 'none';

export const satisfies = (g: Pick<Goal, 'dir' | 'value' | 'measure'>, v: number) => (g.dir === 'over' ? v >= g.value : isClock(g.measure) ? v <= g.value : v < g.value);

/** Whether a day met it. A part-logged day only counts when more logging couldn't change the answer. */
export function markOf(model: Model, measure: TargetMeasure, g: Pick<Goal, 'dir' | 'value' | 'measure'>, date: IsoDate, today: IsoDate): Mark {
  if (date > today) return 'none';
  const v = valueOn(model, measure.key, date);
  if (v == null) return 'none';
  const ok = satisfies(g, v);
  if (measure.adds) {
    // More of it can only turn "under" into missed, and "at least" into met.
    const mayTurn = g.dir === 'under' ? ok : !ok;
    if (mayTurn && date === today) return 'unsure';
    if (mayTurn && measure.adds === 'food') {
      const kcal = model.food.byDate.get(date)?.kcal ?? null;
      if (kcal != null && kcal < thinDay(model) && (num(model.byDate.get(date)?.f['fast.hours']) ?? 0) < LONG_FAST) return 'unsure';
    }
  }
  return ok ? 'met' : 'missed';
}

// ---------- in words ----------

const plain = (n: number, dp = 2) => Number(n.toFixed(dp)).toLocaleString('en-NZ');
/** "10:45 pm" from minutes after noon. */
export function clock12(min: number): string {
  const [h, mm] = clockText(min).split(':').map(Number);
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}
export function numberText(measure: TargetMeasure, v: number, dp = 2): string {
  if (isClock(measure.key)) return clock12(v);
  if (measure.key === 'oura.sleepHours') { const t = Math.round(v * 60); return `${Math.floor(t / 60)} h${t % 60 ? ` ${t % 60} min` : ''}`; }
  return `${plain(v, dp)}${measure.unit === '%' ? '%' : measure.unit ? ` ${measure.unit}` : ''}`;
}

/** "Net carbs under 50 g" */
export function levelText(measure: TargetMeasure, g: Pick<Goal, 'dir' | 'value'>): string {
  if (measure.yes) return measure.label;
  if (isOwn(measure.key)) return `${plain(g.value)} ${measure.label}`;
  if (isClock(measure.key)) return `${measure.label} by ${clock12(g.value)}`;
  return `${measure.label} ${g.dir === 'under' ? 'under' : 'at least'} ${numberText(measure, g.value)}`;
}

const months = (n: number) => `${n} month${n === 1 ? '' : 's'}`;
/** The whole target in a line. */
export function goalText(measure: TargetMeasure, g: Goal): string {
  const level = levelText(measure, g);
  if (g.kind === 'days') return `${level}, ${g.days} ${measure.night ? 'night' : 'day'}${g.days === 1 ? '' : 's'} a week`;
  if (g.kind === 'avg') return `${level} on average each week`;
  if (g.kind === 'hold') return `${level} for ${months(g.months)}`;
  return level;
}

/** What earns a reward, the way you write it in the sheet: "<90kg", "Maintain <90 kg for 6 months", "20 pushups". */
export function rewardText(list: TargetMeasure[], g: Goal): string {
  const x = measureOf(list, g.measure);
  const short = g.measure === 'weight' ? 'kg' : g.measure === 'bodyFat' ? '% BF' : null;
  if (short && g.dir === 'under' && g.kind === 'once') return `<${plain(g.value).replace(/,/g, '')}${short}`;
  if (short && g.dir === 'under' && g.kind === 'hold') return `Maintain <${plain(g.value).replace(/,/g, '')}${short === 'kg' ? ' kg' : short} for ${months(g.months)}`;
  if (g.kind === 'days' || g.kind === 'avg') return `${goalText(x, g)}, kept for ${months(g.months)}`;
  return goalText(x, g);
}

/** Reads those words back. Null when they say something the app can't check ("15 years at work"). */
export function readGoal(list: TargetMeasure[], words: string): Goal | null {
  const t = words.trim().replace(/\s+/g, ' ');
  const goal = (g: Partial<Goal> & Pick<Goal, 'measure' | 'value'>): Goal => ({ dir: 'under', kind: 'once', days: 4, months: 6, ...g });
  const body = t.match(/^(maintain |hold )?(?:<|under )=? ?([\d.]+) ?(kgs?|% ?(?:bf|body ?fat))(?: for (\d+) months?)?$/i);
  if (body) return goal({ measure: /kg/i.test(body[3]) ? 'weight' : 'bodyFat', value: Number(body[2]), kind: body[1] || body[4] ? 'hold' : 'once', months: Number(body[4] ?? 6) });
  // The app's own words start with the measure's name.
  for (const x of [...list].sort((a, b) => b.label.length - a.label.length)) {
    if (!t.toLowerCase().startsWith(x.label.toLowerCase())) continue;
    const rest = t.slice(x.label.length).trim();
    const r = x.yes ? rest.match(/^(?:)(?:)(.*)$/) : rest.match(isClock(x.key) ? /^by (\d{1,2}(?::\d{2})? [ap]m)()(.*)$/i : /^(under|at least) (\d+ h(?: \d+ min)?|\d(?:[\d.,]*\d)?)(.*)$/i);
    if (!r) continue;
    const tail = x.yes ? r[1] : r[3];
    const value = x.yes ? 1 : isClock(x.key) ? fromClock12(r[1]) : fromNumber(r[2]);
    if (value == null) continue;
    const kept = Number(tail.match(/kept for (\d+) month/i)?.[1] ?? 3);
    const days = tail.match(/, (\d) (?:day|night)s? a week/i);
    const held = /kept for/i.test(tail) ? null : tail.match(/(?:^| )for (\d+) months?$/i);
    const base = { measure: x.key, value, dir: x.yes ? 'over' as const : isClock(x.key) || /under/i.test(r[1]) ? 'under' as const : 'over' as const };
    if (days) return goal({ ...base, kind: 'days', days: Number(days[1]), months: kept });
    if (/on average each week/i.test(tail)) return goal({ ...base, kind: 'avg', months: kept });
    if (held) return goal({ ...base, kind: 'hold', months: Number(held[1]) });
    return goal(base);
  }
  const count = t.match(/^(\d+) ([a-z][\w ]*)$/i);
  if (count) {
    const what = count[2].toLowerCase();
    const ex = list.find((x) => x.key.startsWith('ex:') && x.label.toLowerCase().replace(/ in a day$/, '').replace(/s$/, '') === what.replace(/s$/, ''));
    if (ex) return goal({ measure: ex.key, value: Number(count[1]), dir: 'over' });
    // "300 days of ..." is about more than one thing at a time: yours to tick.
    if (!/ (of|and|at) /.test(` ${what} `)) return goal({ measure: `own:${count[2]}`, value: Number(count[1]), dir: 'over' });
  }
  return null;
}

function fromClock12(s: string): number | null {
  const r = s.match(/^(\d{1,2})(?::(\d{2}))? ([ap])m$/i);
  return r ? ((Number(r[1]) % 12) * 60 + Number(r[2] ?? 0) + (r[3].toLowerCase() === 'p' ? 0 : 720)) % 1440 : null;
}
function fromNumber(s: string): number | null {
  const h = s.match(/^(\d+) h(?: (\d+) min)?$/);
  const n = h ? Number(h[1]) + Number(h[2] ?? 0) / 60 : Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Whether a reward's result is what this target is about. */
export const sameGoal = (a: Goal, b: Goal) =>
  a.measure === b.measure && a.dir === b.dir && Math.abs(a.value - b.value) < 0.005 && a.kind === b.kind && (a.kind !== 'days' || a.days === b.days) && (a.kind !== 'hold' || a.months === b.months);
