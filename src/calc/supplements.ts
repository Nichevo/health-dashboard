import { addDays, daysBetween, isoToSerial, type IsoDate } from '../data/dates';
import type { Column } from '../data/headers';
import type { PlanItem } from '../data/food';
import type { DayRow } from '../data/tracking';
import type { Bottle } from '../data/bottles';
import { convert, parseDose, parsePill, vsPlan, type DoseRange, type SuppSetting, type SuppStatus, type SuppTake } from '../data/supplements';

// Works out, from the Plan tab, the Supplement list tab, the Supplement log and
// the Tracking x marks, which supplements you take, what each one's usual
// amount is, and which are due today.

export type Slot = 'am' | 'lunch' | 'bed' | 'fasting' | 'any';
export const SLOT_LABEL: Record<Slot, string> = { am: 'Morning', lunch: 'Lunch', bed: 'Bed', fasting: 'While fasting', any: 'Any time' };
export const SLOT_ORDER: Slot[] = ['am', 'lunch', 'bed', 'fasting', 'any'];

export type Rule =
  | { kind: 'daily' }
  /** Daily with a "5 days ON / 2 days OFF" cycle: Monday to Friday. */
  | { kind: 'weekdays' }
  | { kind: 'every'; days: number }
  | { kind: 'weekly'; times: number }
  /** Monthly, or a monthly pulse of `times` days. */
  | { kind: 'monthly'; times: number }
  | { kind: 'asNeeded' };

export function parseRule(frequency: string, cycle = ''): Rule {
  const f = frequency.trim().toLowerCase();
  const c = cycle.trim().toLowerCase();
  if (!f || /need|occasional/.test(f) || /as needed/.test(c)) return { kind: 'asNeeded' };
  const every = f.match(/every\s*(\d+)/);
  if (every) return { kind: 'every', days: Math.max(1, Number(every[1])) };
  if (f.includes('month')) {
    const n = c.match(/(\d+)\s*days?\s*(?:a|per|each)\s*month/) ?? f.match(/(\d+)\s*(?:days|x|times)/);
    return { kind: 'monthly', times: n ? Math.max(1, Number(n[1])) : 1 };
  }
  if (f.includes('week')) {
    const n = f.match(/(\d+)\s*(?:x|times|days)/);
    return { kind: 'weekly', times: n ? Math.max(1, Number(n[1])) : 1 };
  }
  if (f.includes('daily') || f.includes('day')) {
    return /5\s*days?\s*on\s*\/\s*2\s*days?\s*off/.test(c) || /5\s*on\s*\/?\s*2\s*off/.test(c) ? { kind: 'weekdays' } : { kind: 'daily' };
  }
  return { kind: 'asNeeded' };
}

export function ruleLabel(r: Rule): string {
  switch (r.kind) {
    case 'daily': return 'Daily';
    case 'weekdays': return '5 on, 2 off (Mon–Fri)';
    case 'every': return r.days === 1 ? 'Daily' : `Every ${r.days} days`;
    case 'weekly': return r.times === 1 ? 'Weekly' : `${r.times} times a week`;
    case 'monthly': return r.times === 1 ? 'Monthly' : `Monthly, ${r.times} days`;
    default: return 'As needed';
  }
}

/** Morning, lunch, bed or while fasting, from the Plan's Timing ("AM/PM (Split)" is morning and bed). */
export function parseSlots(timing: string): { slots: Slot[]; withFood: boolean } {
  const t = timing.toLowerCase().replace(/_/g, ' ');
  const slots: Slot[] = [];
  if (/fast/.test(t.replace(/breakfast/g, ''))) slots.push('fasting');
  else {
    if (/\bam\b|morning|breakfast/.test(t)) slots.push('am');
    if (/lunch|midday|noon/.test(t)) slots.push('lunch');
    if (/bed|\bpm\b|night|evening|dinner/.test(t)) slots.push('bed');
  }
  return { slots: slots.length ? slots : ['any'], withFood: /with food|with a meal|with meal/.test(t) };
}

export interface SuppItem {
  name: string;
  key: string;
  plan: PlanItem | null;
  /** The Tracking column that holds this supplement's x, if there is one. */
  column: Column | null;
  setting: SuppSetting | null;
  status: SuppStatus;
  rule: Rule;
  slots: Slot[];
  withFood: boolean;
  range: DoseRange | null;
  unit: string;
  usual: number | null;
  pill: number | null;
  /** Days with an x or a log row, oldest first. */
  takenDays: IsoDate[];
  /** Set when this supplement only comes from a mixed bottle (not on the plan, list or Tracking): that bottle's name. */
  viaBottle: string | null;
}

export const keyOf = (s: string) => s.trim().toLowerCase();

export interface SuppInputs {
  plan: PlanItem[];
  columns: Column[];
  list: SuppSetting[];
  log: SuppTake[];
  days: DayRow[];
  today: IsoDate;
  bottles?: Bottle[];
}

export function buildSuppItems({ plan, columns, list, log, days, today, bottles = [] }: SuppInputs): SuppItem[] {
  const colBy = new Map(columns.map((c) => [keyOf(c.name), c]));
  const setBy = new Map(list.map((s) => [keyOf(s.name), s]));
  const logDays = new Map<string, Set<IsoDate>>();
  for (const t of log) {
    const k = keyOf(t.name);
    if (!logDays.has(k)) logDays.set(k, new Set());
    logDays.get(k)!.add(t.date);
  }
  const names: { name: string; plan: PlanItem | null }[] = [];
  const seen = new Set<string>();
  const add = (name: string, p: PlanItem | null) => {
    const k = keyOf(name);
    if (!k || seen.has(k)) return;
    seen.add(k);
    names.push({ name, plan: p });
  };
  plan.forEach((p) => add(p.name, p));
  columns.forEach((c) => add(c.name, null));
  list.forEach((s) => add(s.name, null));
  const fromBottle = new Map<string, string>();
  for (const b of bottles) for (const g of b.ings) {
    const k = keyOf(g.countsAs);
    if (!seen.has(k)) fromBottle.set(k, b.name);
    add(g.countsAs, null);
  }

  const listExists = list.length > 0;
  return names.map(({ name, plan: p }) => {
    const key = keyOf(name);
    const column = colBy.get(key) ?? null;
    const setting = setBy.get(key) ?? null;
    const rule = parseRule(setting?.howOften || p?.frequency || '', p?.cycle ?? '');
    const { slots, withFood } = parseSlots(setting?.timing || p?.timing || '');
    const range = p ? parseDose(p.dose) : null;
    const pillText = p?.pill ?? '';
    const unit = setting?.unit || range?.unit || parseDose(pillText)?.unit || '';
    const pill = setting?.pill ?? (pillText ? parsePill(pillText, unit) : null);
    const set = new Set<IsoDate>(logDays.get(key) ?? []);
    if (column) for (const d of days) if (d.supps[column.name]) set.add(d.date);
    const takenDays = [...set].filter((d) => d <= today).sort();
    const viaBottle = fromBottle.get(key) ?? null;
    const status = setting?.status ?? (viaBottle ? 'needed' : defaultStatus(rule, !!p, takenDays, today, listExists));
    const unit2 = unit || (viaBottle ? bottles.flatMap((b) => b.ings).find((g) => keyOf(g.countsAs) === key)?.unit ?? '' : '');
    return { name, key, plan: p, column, setting, status, rule, slots, withFood, range, unit: unit2, usual: setting?.usual ?? defaultUsual(range, unit2, pill), pill, takenDays, viaBottle };
  });
}

/**
 * Before the Supplement list tab exists, "Taking" is what you took on 4+ of the
 * last 30 days (2+ for every-few-days items, any in the last 5 weeks for
 * monthly ones). Once the tab exists, anything new on the Plan starts as Taking.
 */
export function defaultStatus(rule: Rule, onPlan: boolean, takenDays: IsoDate[], today: IsoDate, listExists: boolean): SuppStatus {
  if (listExists) return !onPlan || rule.kind === 'asNeeded' ? 'needed' : 'taking';
  const since = (n: number) => takenDays.filter((d) => d > addDays(today, -n)).length;
  const n30 = since(30);
  if (!onPlan || rule.kind === 'asNeeded') return n30 > 0 ? 'needed' : 'paused';
  if (rule.kind === 'monthly') return since(35) > 0 ? 'taking' : 'paused';
  if (rule.kind === 'every' || rule.kind === 'weekly') return n30 >= 2 ? 'taking' : 'paused';
  return n30 >= 4 ? 'taking' : 'paused';
}

/** Your pill (or whole pills reaching the plan's low end), else the plan's low end. */
export function defaultUsual(range: DoseRange | null, unit: string, pill: number | null): number | null {
  const lo = range ? convert(range.lo, range.unit, unit) : null;
  if (pill && lo != null) return Math.max(1, Math.round(lo / pill)) * pill;
  if (pill) return pill;
  if (lo != null) return lo;
  return unit === 'capsule' || unit === 'tablet' || unit === 'serve' ? 1 : null;
}

// ---------- due ----------

export type DueState = 'due' | 'later' | 'asNeeded' | 'paused';

const dow = (d: IsoDate) => (isoToSerial(d) + 5) % 7; // Monday 0 … Sunday 6 (serial 0 = 30 Dec 1899, a Saturday)

/** Whether a supplement is due on `date` from its rule and the days it was taken before that date. */
export function dueOn(item: Pick<SuppItem, 'rule' | 'status' | 'takenDays'>, date: IsoDate): { state: DueState; next?: IsoDate; last?: IsoDate } {
  if (item.status === 'paused') return { state: 'paused' };
  const r = item.rule;
  if (item.status === 'needed' || r.kind === 'asNeeded') return { state: 'asNeeded' };
  const before = item.takenDays.filter((d) => d < date);
  const last = before[before.length - 1];
  switch (r.kind) {
    case 'daily':
      return { state: 'due', last };
    case 'weekdays': {
      const w = dow(date);
      return w <= 4 ? { state: 'due', last } : { state: 'later', next: addDays(date, 7 - w), last };
    }
    case 'every': {
      if (!last || daysBetween(last, date) >= r.days) return { state: 'due', last };
      return { state: 'later', next: addDays(last, r.days), last };
    }
    case 'weekly': {
      const start = addDays(date, -dow(date));
      const n = before.filter((d) => d >= start).length;
      return n < r.times ? { state: 'due', last } : { state: 'later', next: addDays(start, 7), last };
    }
    case 'monthly': {
      const month = date.slice(0, 7);
      const n = before.filter((d) => d.startsWith(month)).length;
      if (n < r.times) return { state: 'due', last };
      const [y, m] = month.split('-').map(Number);
      return { state: 'later', next: m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, last };
    }
  }
}

/** Planned days in the `n` days up to and including `end`; null for as-needed items. */
export function plannedDays(rule: Rule, end: IsoDate, n: number): number | null {
  switch (rule.kind) {
    case 'daily': return n;
    case 'weekdays': {
      let c = 0;
      for (let i = 0; i < n; i++) if (dow(addDays(end, -i)) <= 4) c++;
      return c;
    }
    case 'every': return Math.ceil(n / r(rule.days));
    case 'weekly': return Math.round((n / 7) * rule.times);
    case 'monthly': return Math.round((n / 30.4) * rule.times);
    default: return null;
  }
}
const r = (n: number) => Math.max(1, n);

// ---------- today ----------

export interface TodayRow {
  item: SuppItem;
  slot: Slot;
  taken: boolean;
  /** The amount taken in this slot (from the log), or the usual amount. */
  amount: number | null;
  unit: string;
  take?: SuppTake;
  /** Bottles this slot's amount came from, when more than one. */
  from?: string[];
  /** Ticked in Tracking but no log row: the usual amount is assumed. */
  xOnly: boolean;
  /** An extra dose at a time of day this supplement isn't usually taken. */
  extra?: boolean;
}

export interface TodayView {
  slots: { slot: Slot; rows: TodayRow[] }[];
  later: { item: SuppItem; next?: IsoDate }[];
  needed: { item: SuppItem; taken: boolean; take?: SuppTake }[];
  due: number;
  done: number;
  warnings: string[];
}

export function todayView(items: SuppItem[], log: SuppTake[], day: DayRow | undefined, date: IsoDate): TodayView {
  const takesToday = log.filter((t) => t.date === date);
  const slots = new Map<Slot, TodayRow[]>();
  const later: TodayView['later'] = [];
  const needed: TodayView['needed'] = [];
  const takenNames: string[] = [];
  let due = 0;
  let done = 0;
  for (const item of items) {
    const mine = takesToday.filter((t) => keyOf(t.name) === item.key);
    const x = !!(item.column && day?.supps[item.column.name]);
    const takenToday = x || mine.length > 0;
    if (takenToday) takenNames.push(item.name);
    // Ingredients that only come with a mixed bottle are ticked through that bottle.
    if (item.viaBottle && item.status !== 'taking') continue;
    const d = dueOn(item, date);
    if (d.state === 'paused' && !takenToday) continue;
    if (d.state === 'asNeeded' || (d.state === 'paused' && takenToday)) {
      needed.push({ item, taken: takenToday, take: mine[0] });
      continue;
    }
    if (d.state === 'later' && !takenToday) {
      later.push({ item, next: d.next });
      continue;
    }
    // Extra doses at other times of day get a row of their own in that slot.
    const extraSlots = [...new Set(mine.filter((t) => knownSlot(t.slot) && !item.slots.includes(slotOf(t.slot))).map((t) => slotOf(t.slot)))];
    for (const slot of [...item.slots, ...extraSlots]) {
      const inSlot = mine.filter((t) => knownSlot(t.slot) && slotOf(t.slot) === slot);
      // Takes with no recognisable time of day belong to a once-a-day supplement's one slot.
      const owns = inSlot.length ? inSlot : item.slots.length === 1 && !extraSlots.includes(slot) ? mine.filter((t) => !knownSlot(t.slot)) : [];
      // Several takes in one slot (say, two bottles that both hold it) add up when the units match.
      const own = owns[0];
      const sum = owns.length > 1 && owns.every((t) => t.amount != null && t.unit === own.unit) ? Math.round(owns.reduce((s, t) => s + (t.amount ?? 0), 0) * 1000) / 1000 : null;
      const taken = !!own || (x && !mine.length);
      const row: TodayRow = { item, slot, taken, amount: sum ?? own?.amount ?? item.usual, unit: own?.unit || item.unit, take: own, xOnly: taken && !own };
      if (!item.slots.includes(slot)) row.extra = true;
      const from = [...new Set(owns.map((t) => t.bottle ?? '').filter(Boolean))];
      if (from.length > 1) row.from = from;
      if (!slots.has(slot)) slots.set(slot, []);
      slots.get(slot)!.push(row);
      due++;
      if (taken) done++;
    }
  }
  return {
    slots: SLOT_ORDER.filter((s) => slots.has(s)).map((slot) => ({ slot, rows: slots.get(slot)! })),
    later: later.sort((a, b) => (a.next ?? '').localeCompare(b.next ?? '')),
    needed,
    due,
    done,
    warnings: pairWarnings(items, takenNames),
  };
}

/** Whether a log row's Slot text names one of the slots (Morning, Lunch, Bed…). */
export const knownSlot = (s: string) => {
  const t = s.trim().toLowerCase();
  return !!t && SLOT_ORDER.some((k) => SLOT_LABEL[k].toLowerCase() === t || k === t);
};

/** The slot a log row's Slot text names. */
export function slotOf(s: string): Slot {
  const t = s.toLowerCase();
  const hit = SLOT_ORDER.find((k) => SLOT_LABEL[k].toLowerCase() === t || k === t);
  return hit ?? parseSlots(s).slots[0];
}

/** Warning (!) and conflict (C) pairs from the Plan grid among what was taken. */
export function pairWarnings(items: SuppItem[], taken: string[]): string[] {
  const keys = new Set(taken.map(keyOf));
  const out: string[] = [];
  const done = new Set<string>();
  for (const it of items) {
    if (!keys.has(it.key) || !it.plan) continue;
    for (const [other, m] of Object.entries(it.plan.pairs)) {
      if (m === 'S' || !keys.has(keyOf(other))) continue;
      const id = [it.key, keyOf(other)].sort().join('|');
      if (done.has(id)) continue;
      done.add(id);
      out.push(`${it.name} and ${other}: ${m === '!' ? 'your plan marks this pair as a warning' : 'your plan says these work against each other'}.`);
    }
  }
  return out;
}

/** Amount checked against the plan range, for the log's "vs plan" column. */
export const checkPlan = (item: SuppItem, amount: number | null, unit: string) => vsPlan(amount, unit, item.range);

/** A step for the − / + buttons: a pill, else a sensible step for the unit. */
export function amountStep(item: Pick<SuppItem, 'pill' | 'unit' | 'usual'>): number {
  if (item.pill) return item.pill;
  switch (item.unit) {
    case 'g': return 0.5;
    case 'mg': return (item.usual ?? 0) >= 1000 ? 250 : (item.usual ?? 0) >= 100 ? 50 : 5;
    case 'mcg': return 50;
    case 'IU': return 1000;
    case 'billion CFU': return 5;
    default: return 1;
  }
}

/** Taken days and amounts over the last `n` days to `end`. */
export function suppStats(item: SuppItem, log: SuppTake[], end: IsoDate, n = 30) {
  const from = addDays(end, -n + 1);
  const taken = item.takenDays.filter((d) => d >= from && d <= end).length;
  const amounts = log.filter((t) => keyOf(t.name) === item.key && t.date >= from && t.date <= end && t.amount != null)
    .map((t) => convert(t.amount!, t.unit || item.unit, item.unit))
    .filter((v): v is number => v != null);
  const avg = amounts.length ? amounts.reduce((a, b) => a + b, 0) / amounts.length : null;
  return { taken, planned: plannedDays(item.rule, end, n), avg, logged: amounts.length };
}
