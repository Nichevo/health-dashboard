import { addDays, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { PART_FROM, PART_LABEL, answerText, checkItemsFrom, itemsFor, parseWhen, partKey, partsInUse, type CheckIn, type CheckItem, type Part } from '../data/checkins';
import { isBlank, restOfScale, sayCell } from '../data/dailyNumbers';
import { fmtAmount, type SuppTake } from '../data/supplements';
import { paceShare } from '../data/drinks';
import { bpPage } from './bp';
import { chosenGoals } from './goals';
import { coffeeNudge, dayDrinks } from './drinks';
import { activityTargets, strengthLevels } from './exerciseModel';
import { walkMinutesByDay } from './oura';
import { buildStatus } from './status';
import { SLOT_LABEL, dueOn, keyOf, knownSlot, plannedDays, slotOf, todayView, type Slot, type SuppItem, type TodayRow } from './supplements';
import { LEARN_DAYS, LEARN_MIN, SOME_SHARE, clock, hhmm, learnUsual, minutesOf, usualText, type Usual } from './usual';
import { summaryWeek } from './week';

// The "To do today" list: every question, number and supplement on its own,
// with its value once entered. What isn't entered yet is sorted by when you
// usually enter it: around now or earlier, later today, or only some days.
// Pure, so Today, the side menu and the count in the menu read the same thing.

export type Bucket = 'now' | 'later' | 'some';

interface Base {
  id: string;
  name: string;
  /** What was entered, ready to show; null while it isn't entered. */
  value: string | null;
  bucket: Bucket;
  usual: Usual;
  /** Never counted as missing (day tags, the note). */
  optional?: boolean;
  /** Shown on the pill while it's empty: the usual amount or the target. */
  hint?: string;
}
export type ListItem = Base & (
  | { kind: 'question'; part: Part; check: CheckItem; answer: number | null }
  | { kind: 'tags' | 'note' }
  | { kind: 'supp'; row: TodayRow }
  | { kind: 'number'; field: string; unit: string; number: number | null }
  /** What the scale shows besides the weight, as one entry. */
  | { kind: 'scale'; kg: number | null }
  | { kind: 'bp'; nums: (number | null)[] }
  | { kind: 'reps'; move: string; unit: string; number: number | null }
);

export interface ListRow {
  key: string;
  title: string;
  /** Next to the title: "2 of 5 entered", or when you usually enter it. */
  note: string;
  /** In a fixed order, so nothing jumps while you tap: entered ones have a value. */
  items: ListItem[];
  /** Rows without entries of their own: drinks, walking, a feed to look at, bed, the review. */
  link?: { kind: 'drinks' | 'link'; href: string; detail: string; cta?: string; done: boolean };
  part?: Part;
  from: number;
}

export interface TodayList {
  now: ListRow[];
  entered: ListRow[];
  later: ListRow[];
  some: ListRow[];
  /** How many entries in `now` are still open. */
  toEnter: number;
}

const FIRST_THING: Usual = { from: 0, to: 0, learned: false };
const SLOT_FROM: Record<Slot, number> = { fasting: 0, am: 0, any: 11 * 60, lunch: 11 * 60, bed: 17 * 60 };
const timeOf = (c: CheckIn, p: Part) => (p === 'morning' ? c.time : p === 'mid_morning' ? c.mmTime : p === 'midday' ? c.midTime : c.eveTime);
const plain = (label: string) => label.replace(/\s*\(.*?\)/g, '');

/** The days in the last four weeks you entered anything, so days away don't count as days skipped. */
function activeDays(model: Model, today: IsoDate): IsoDate[] {
  const since = addDays(today, -LEARN_DAYS);
  const out = new Set<IsoDate>();
  const add = (d: IsoDate) => { if (d >= since && d < today) out.add(d); };
  model.checkins.forEach((c) => add(c.date));
  model.supps.log.forEach((t) => add(t.date));
  for (const d of model.days) if (typeof d.f.weight === 'number' || Object.values(d.supps).some(Boolean)) add(d.date);
  return [...out].sort();
}

/** Share of the days you entered anything on which this was entered, from the first time it was. */
function shareOf(days: IsoDate[], active: IsoDate[], first: IsoDate | undefined): number {
  const span = first ? active.filter((d) => d >= first) : active;
  if (!span.length) return 0;
  const got = new Set(days);
  return span.filter((d) => got.has(d)).length / span.length;
}

/**
 * `now` is minutes after midnight. `justSaved` holds numbers saved a moment
 * ago (by field or move) until the fresh copy of the sheet is in. With `past`
 * it's the list of a day that's over: every gap is open at once, except what
 * you only enter some days.
 */
export function todayList(model: Model, today: IsoDate, now: number, justSaved: Record<string, number | null> = {}, past = false): TodayList {
  const s = { ...model.settings, ...activityTargets(model.exercise, model.settings) };
  const f = model.cols.fields;
  const day = model.byDate.get(today);
  const numberOf = (field: string): number | null => {
    const v = field in justSaved ? justSaved[field] : day?.f[field];
    return typeof v === 'number' ? v : null;
  };
  const active = activeDays(model, today);
  const since = addDays(today, -LEARN_DAYS);
  // With less than a week to go by, nothing is put under "some days" yet.
  const canTell = active.length >= 7;
  const when = (u: Usual, someDays = false): Bucket => (someDays ? 'some' : past || u.from <= now ? 'now' : 'later');
  const out: TodayList = { now: [], entered: [], later: [], some: [], toEnter: 0 };

  // A row can show in more than one place: what's open now with what's entered,
  // and the rest under Later or Some days.
  const add = (key: string, title: string, items: ListItem[], part?: Part) => {
    const got = items.filter((i) => i.value != null);
    // Entered or open now, in their own order.
    const here = items.filter((i) => i.value != null || i.bucket === 'now');
    const open = (b: Bucket) => items.filter((i) => i.value == null && i.bucket === b);
    const count = (l: ListItem[]) => l.filter((i) => !i.optional).length;
    const span = (l: ListItem[]): Usual => {
      const us = l.map((i) => i.usual);
      return { from: Math.min(...us.map((u) => u.from)), to: Math.max(...us.map((u) => u.to)), learned: us.every((u) => u.learned) };
    };
    const nowOpen = open('now');
    if (count(nowOpen)) {
      const u = span(nowOpen);
      out.now.push({ key, title, part, items: here, from: u.from, note: got.length ? `${count(got)} of ${count(got) + count(nowOpen)} entered` : past ? '' : usualText(u) });
      out.toEnter += count(nowOpen);
    } else if (got.length) {
      // Tags and the note stay within reach once the questions are answered.
      out.entered.push({ key, title, part, items: here, from: 0, note: '' });
    }
    for (const b of ['later', 'some'] as const) {
      const l = open(b);
      if (!count(l)) continue;
      const u = span(l);
      out[b].push({ key, title, part, items: l, from: u.from, note: b === 'some' ? '' : usualText(u) || `from ${clock(u.from)}` });
    }
  };
  const link = (key: string, title: string, l: NonNullable<ListRow['link']>) =>
    (l.done || past ? out.entered : out.now).push({ key, title, note: '', items: [], link: l, from: 0 });

  // Check-ins, question by question. They're always asked, since you chose them in Settings.
  const ci = model.checkins.find((c) => c.date === today);
  const asked = checkItemsFrom(s.checkinItems);
  const cw = parseWhen(s.checkinWhen);
  const checkRow = (part: Part) => {
    const qs = itemsFor(asked, cw, part);
    const usual = learnUsual(model.checkins.filter((c) => qs.some((q) => c.values[partKey(q.key, part)] != null)).map((c) => ({ date: c.date, time: timeOf(c, part) })), today, PART_FROM[part] * 60);
    const bucket = when(usual);
    // Looking back, a question you mostly skip isn't something you missed.
    const skipped = (key: string) => past && canTell && shareOf(model.checkins.filter((c) => c.date >= since && c.date < today && c.values[partKey(key, part)] != null).map((c) => c.date), active, undefined) < SOME_SHARE;
    const items: ListItem[] = qs.map((check) => {
      const answer = ci?.values[partKey(check.key, part)] ?? null;
      const symptoms = check.key === 'allergy' && (answer ?? 0) > 0 && ci?.symptoms?.length ? ` (${ci.symptoms.join(', ').toLowerCase()})` : '';
      const rare = skipped(check.key);
      return { id: `${part}:${check.key}`, name: plain(check.label), kind: 'question', part, check, answer, value: answer == null ? null : `${answerText(check, answer)}${symptoms}`, bucket: rare ? 'some' : bucket, usual };
    });
    if (cw.tags === part) {
      // With no question of its own in this part, the tags are what's asked.
      const optional = qs.length > 0;
      items.push({ id: `${part}:tags`, name: 'Day tags', kind: 'tags', value: ci?.tags.length ? ci.tags.join(', ') : null, bucket, usual, optional });
      items.push({ id: `${part}:note`, name: 'Note', kind: 'note', value: ci?.note || null, bucket, usual, optional: true });
    }
    add(`checkin-${part}`, `${PART_LABEL[part]} check-in`, items, part);
  };
  const parts = partsInUse(asked, cw);
  if (parts.includes('morning')) checkRow('morning');

  // Weight, ketosis and blood pressure: the sheet keeps no time for these, so they're asked from the morning on.
  const measures: ListItem[] = [];
  const measure = (field: string, name: string, unit: string, dp: number, always: boolean) => {
    if (!f[field]) return;
    const number = numberOf(field);
    const days = model.days.filter((d) => d.date >= since && d.date < today && typeof d.f[field] === 'number').map((d) => d.date);
    if (number == null && !always && !days.length) return;
    const some = canTell && shareOf(days, active, undefined) < SOME_SHARE;
    measures.push({ id: field, name, kind: 'number', field, unit, number, value: number == null ? null : `${dp ? number.toFixed(dp) : number}${unit ? ` ${unit}` : ''}`, bucket: when(FIRST_THING, some && !always), usual: FIRST_THING });
  };
  /** Body fat, muscle and the rest: entered once every number you've filled in lately is there. */
  const scaleItem = () => {
    const at = (d: IsoDate) => { const x = model.days.find((y) => y.date === d); return x && model.snapshot.tracking[x.row - model.snapshot.trackingFirstRow]; };
    const rows = active.map((d) => ({ d, row: at(d) }));
    const cols = restOfScale(model.map, s);
    const lately = cols.filter((c) => rows.some((r) => !isBlank(r.row?.[c.column.index])));
    const use = lately.length ? lately : cols;
    if (!use.length) return;
    const mine = at(today);
    const valueAt = (c: (typeof use)[number]) => { const k = `scale:${c.def.key}`; return k in justSaved ? justSaved[k] : (mine?.[c.column.index] as string | number | null | undefined); };
    const got = use.filter((c) => !isBlank(valueAt(c)));
    const some = !lately.length || (canTell && shareOf(rows.filter((r) => use.some((c) => !isBlank(r.row?.[c.column.index]))).map((r) => r.d), active, undefined) < SOME_SHARE);
    const first = use[0];
    measures.push({
      id: 'scale', name: first.def.key === 'bodyFat' ? 'Body fat and the rest' : 'Rest of the scale', kind: 'scale', kg: numberOf('weight'),
      value: got.length === use.length ? sayCell({ ...first.def, scale: true, column: first.column, def: first.def }, valueAt(first)) : null,
      hint: got.length ? `${got.length} of ${use.length}` : undefined, bucket: when(FIRST_THING, some), usual: FIRST_THING,
    });
  };
  measure('weight', 'Weight', 'kg', 1, true);
  scaleItem();
  measure('ketosis', 'Ketosis', '', 0, false);
  measure('ketosisPpm', 'Ketosis ppm', '', 0, false);
  if (f.bpAmSys) {
    const sch = bpPage(past ? model.days.filter((d) => d.date <= today) : model.days, today, { limits: { sys: s.bpLimitSys, dia: s.bpLimitDia }, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule }).schedule;
    const nums = ['bpAmSys', 'bpAmDia', 'bpAmPulse'].map(numberOf);
    if (nums[0] != null || sch.dueToday) {
      measures.push({ id: 'bp', name: 'Blood pressure', kind: 'bp', nums, value: nums[0] == null ? null : `${nums[0]}${nums[1] == null ? '' : `/${nums[1]}`}`, hint: sch.target ? `${sch.mornings} of ${sch.target} this week` : undefined, bucket: when(FIRST_THING), usual: FIRST_THING });
    }
  }
  if (measures.length) add('measures', 'Measurements', measures);

  const supps = suppItems(model, today, active, canTell, when);
  if (supps.length) add('supps', 'Supplements', supps);

  for (const p of parts) if (p !== 'morning') checkRow(p);

  // Strength: the Exercise tab keeps no times either.
  const strength = strengthLevels(model.exercise, today).filter((x) => x.target != null).map((x) => (x.key in justSaved ? { ...x, actual: justSaved[x.key] } : x));
  if (strength.length) {
    const days = new Set<IsoDate>();
    for (const x of strength) for (const [d, a] of model.exercise.amounts.get(x.key) ?? []) if (a.v > 0 && d >= since && d < today) days.add(d);
    // A day without strength is a day off, not a gap; its target that day isn't known either.
    const some = past || (canTell && shareOf([...days], active, undefined) < SOME_SHARE);
    const usual: Usual = { from: 11 * 60, to: 11 * 60, learned: false };
    const u = (x: { unit: string }) => (x.unit && x.unit !== 'reps' ? ` ${x.unit}` : '');
    add('strength', 'Strength', strength.map((x) => ({
      id: x.key, name: x.label, kind: 'reps' as const, move: x.key, unit: x.unit, number: x.actual,
      value: !x.actual ? null : past ? `${x.actual}${u(x)}` : `${x.actual} of ${x.target}${u(x)}`, hint: past ? undefined : `${x.target}${u(x)}`, bucket: when(usual, some), usual,
    })));
  }

  const nightTime = !past && now >= 20 * 60;
  // Late in the evening the evening's questions come first; before that, the day in order.
  out.now.sort((a, b) => (nightTime ? b.from - a.from : a.from - b.from));
  out.later.sort((a, b) => a.from - b.from);

  // Drinks, once there is a drinks tab or any drink logged.
  if (model.food.drinks.length || model.snapshot.tabs?.includes(s.tabs.drinks)) {
    const dd = dayDrinks(model, today);
    const L = (ml: number) => `${(ml / 1000).toFixed(1)} L`;
    const behind = Math.round(paceShare(now) * dd.goal - dd.total);
    const pace = dd.total >= dd.goal ? 'goal reached' : behind > 150 ? `about ${behind} ml behind` : 'on pace';
    const caf = dd.caffeine > 0 ? ` · caffeine ${Math.round(dd.caffeine / 10) * 10} mg` : '';
    link('drinks', `Drinks ${L(dd.total)} of ${L(dd.goal)}`, { kind: 'drinks', href: past ? '#/trends/drinks' : '#/track', detail: past ? caf.replace(' · ', '') : coffeeNudge(model, now) ?? `${pace}${caf}`, done: dd.total >= dd.goal });
  }

  if (model.oura.days.length) {
    const walk = walkMinutesByDay(model.oura.workouts).get(today) ?? 0;
    const steps = model.oura.byDate.get(today)?.steps ?? null;
    link('walk', `Walk ${Math.round(walk)} of ${s.walkTargetMin} min`, {
      kind: 'link', href: '#/trends/activity', done: walk >= s.walkTargetMin,
      detail: `Steps ${steps != null ? steps.toLocaleString('en-NZ') : '–'} of ${s.stepsTarget.toLocaleString('en-NZ')} · from Oura`,
    });
  }

  // The rest is about now, not about a day.
  if (past) return out;

  // Feeds that need you. Tests and retests stay off this list: it is for daily
  // data only. They live in Tests and findings on Today and on Insights.
  for (const u of buildStatus(model, today).updates) {
    if (u.level !== 'due' && u.level !== 'late') continue;
    if (u.key === 'weight' || u.key === 'bp' || u.key === 'supps' || /^(re)?test-/.test(u.key)) continue;
    link(`status-${u.key}`, u.label, { kind: 'link', href: u.href ?? '#/setup/status', detail: [u.value, u.sub].filter(Boolean).join(' · '), cta: 'Open', done: false });
  }

  if (now >= 18 * 60) link('bed', 'Bed, then lights out', { kind: 'link', href: '#/track', detail: 'Two taps on Track', cta: 'Open', done: false });

  // Sunday (and Monday, if missed): the 2-minute review.
  const week = summaryWeek(today);
  if ((today === week.to || today === addDays(week.to, 1)) && chosenGoals(s).length) {
    const saved = model.reviews.some((r) => !r.period && r.week === week.from);
    link('review', 'Sunday review', { kind: 'link', href: '#/reviews/week', detail: saved ? 'Saved' : '2 minutes, on the Reviews page', cta: 'Go', done: saved });
  }
  return out;
}

/** A supplement's log rows for one time of day: morning and bed doses of the same one are looked at apart. */
const takesOf = (log: SuppTake[], it: SuppItem, slot: Slot) =>
  log.filter((t) => keyOf(t.name) === it.key && (it.slots.length < 2 || !knownSlot(t.slot) || slotOf(t.slot) === slot));

/** Filled in when there's no usual time to go by yet. */
const SLOT_TIME: Record<Slot, string> = { fasting: '08:00', am: '08:00', any: '12:00', lunch: '12:00', bed: '21:30' };

/** The time you'd usually have taken it, for adding it to an earlier day. */
export function suppUsualTime(model: Model, it: SuppItem, slot: Slot, date: IsoDate): string {
  const { typical } = learnUsual(takesOf(model.supps.log, it, slot), date, 0);
  return typical != null ? hhmm(typical) : SLOT_TIME[slot];
}

/** The times it was taken on a day in one slot ("9:05 am, 5:22 pm"), or '' when none is known. */
export function takenTimes(log: SuppTake[], it: SuppItem, slot: Slot, date: IsoDate): string {
  const times = takesOf(log, it, slot).filter((t) => t.date === date).map((t) => minutesOf(t.time)).filter((m): m is number => m != null).sort((a, b) => a - b).map(clock);
  return [...new Set(times)].join(', ');
}

/** Every supplement that's due, one per time of day, plus the as-needed ones you've had lately. */
function suppItems(model: Model, today: IsoDate, active: IsoDate[], canTell: boolean, when: (u: Usual, some?: boolean) => Bucket): ListItem[] {
  const log = model.supps.log;
  const since = addDays(today, -LEARN_DAYS);
  const v = todayView(model.supps.items, log, model.byDate.get(today), today);
  const recent = (it: SuppItem) => it.takenDays.filter((d) => d >= since && d < today);
  const usualFor = (it: SuppItem, slot: Slot) => learnUsual(takesOf(log, it, slot), today, SLOT_FROM[slot]);
  // The times it was taken today, so a second tick can't happen by accident.
  const taken = (it: SuppItem, r: TodayRow): string => takenTimes(log, it, r.slot, today) || 'taken';
  const item = (r: TodayRow, some: boolean): ListItem => {
    const usual = usualFor(r.item, r.slot);
    return {
      id: `${r.item.key}:${r.slot}`, name: r.item.slots.length > 1 || r.extra ? `${r.item.name} (${SLOT_LABEL[r.slot].toLowerCase()})` : r.item.name,
      kind: 'supp', row: r, value: r.taken ? taken(r.item, r) : null,
      hint: r.amount != null ? fmtAmount(r.amount, r.unit) : undefined, bucket: when(usual, some), usual,
    };
  };
  const out: ListItem[] = [];
  for (const { rows } of v.slots) for (const r of rows) {
    // On the plan, but taken on less than half the days the plan asks for.
    const planned = Math.min(1, (plannedDays(r.item.rule, addDays(today, -1), LEARN_DAYS) ?? LEARN_DAYS) / LEARN_DAYS);
    const days = r.item.slots.length < 2 ? recent(r.item) : [...new Set(takesOf(log, r.item, r.slot).map((t) => t.date))].filter((d) => d >= since && d < today).sort();
    // Just set to Taking, or first taken today: no history to go by, so it's asked like any other.
    const fresh = r.item.takenDays[0] === today || (!!r.item.setting?.changedOn && r.item.setting.changedOn >= addDays(today, -14));
    const first = r.item.takenDays.some((d) => d < since) ? undefined : days[0];
    out.push(item(r, canTell && !fresh && shareOf(days, active, first) < SOME_SHARE * planned));
  }
  for (const { item: it, taken: on, take } of v.needed) {
    const days = recent(it);
    if (!on && (!days.length || dueOn(it, today).state === 'paused')) continue;
    const often = days.length >= LEARN_MIN && shareOf(days, active, undefined) >= SOME_SHARE;
    out.push(item({ item: it, slot: take && knownSlot(take.slot) ? slotOf(take.slot) : 'any', taken: on, amount: take?.amount ?? it.usual, unit: take?.unit || it.unit, take, xOnly: on && !take }, !often));
  }
  return out;
}

/** Pair warnings from the plan among what was taken today. */
export const suppWarnings = (model: Model, today: IsoDate) => todayView(model.supps.items, model.supps.log, model.byDate.get(today), today).warnings;
