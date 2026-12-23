import { addDays, daysBetween, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { hasScale } from '../data/dailyNumbers';
import { PART_FROM, PART_LABEL, answerOf, answerText, checkItemsFrom, parseWhen, partsInUse, partsOf, type Part } from '../data/checkins';
import { bpPage, overLabel } from './bp';
import { walkMinutesByDay } from './oura';
import { activityTargets, strengthLevels } from './exerciseModel';
import { buildStatus } from './status';
import { evaluateAlert } from './testKinds';
import { todayView, SLOT_LABEL, type Slot } from './supplements';
import { summaryWeek } from './week';
import { chosenGoals } from './goals';
import { coffeeNudge, dayDrinks } from './drinks';
import { paceShare } from '../data/drinks';

// What Today shows first: a short heads-up list and one "To do today" list.
// Pure, so Today and the wide-screen side menu read the same thing.

export interface HeadsUp {
  key: string;
  title: string;
  text: string;
  href: string;
}

export interface TodoItem {
  key: string;
  label: string;
  detail: string;
  done: boolean;
  /** Where the row's button goes. */
  href?: string;
  /** A row that opens something in place on Today instead of a link. */
  action?: 'checkin' | 'supps' | 'review' | 'water';
  /** Button text when not done. */
  cta?: string;
  /** Left out of the "x of y done" count (reminders like going to bed). */
  uncounted?: boolean;
  /** Which part of the day it belongs to, for the groups on Today. */
  when?: TodoWhen;
  /** A check-in row: which part. */
  part?: Part;
  /** A supplements row: which slot. */
  slot?: Slot;
  /** Not yet: shown greyed with this note (e.g. "from 17:00"). */
  later?: string;
}

export type TodoWhen = 'morning' | 'day' | 'evening';
export const WHEN_LABEL: Record<TodoWhen, string> = { morning: 'Morning', day: 'Daytime', evening: 'Evening' };
export const WHEN_FROM: Record<TodoWhen, number> = { morning: 0, day: 11, evening: 17 };
const PART_WHEN: Record<Part, TodoWhen> = { morning: 'morning', mid_morning: 'morning', midday: 'day', evening: 'evening' };
export const SLOT_WHEN: Record<Slot, TodoWhen> = { fasting: 'morning', am: 'morning', any: 'day', lunch: 'day', bed: 'evening' };
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Things worth a look today: BP over your limit, a rising early warning, sheet columns that no longer match. */
export function headsUp(model: Model, today: IsoDate): HeadsUp[] {
  const s = model.settings;
  const out: HeadsUp[] = [];
  if (model.cols.problems.length) {
    out.push({ key: 'columns', title: 'Sheet columns', text: `${plural(model.cols.problems.length, 'column')} couldn't be matched in your sheet`, href: '#/setup' });
  }
  const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
  const bp = bpPage(model.days, today, { limits, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule }).last7;
  const over = overLabel(bp);
  if (over && bp.sys != null && bp.dia != null) {
    out.push({ key: 'bp', title: 'Blood pressure', text: `7-day ${Math.round(bp.sys)}/${Math.round(bp.dia)}, ${over.toLowerCase()} at or above your ${limits.sys}/${limits.dia} limit`, href: '#/trends/bp' });
  }
  for (const t of model.tests) {
    if (t.kind !== 'alert' || /done|off/i.test(t.status)) continue;
    const a = evaluateAlert(t, model.testByDate, today);
    if (a.state !== 'rising') continue;
    const ch = a.change == null ? '' : a.pct ? `${a.change > 0 ? '+' : '−'}${Math.abs(a.change).toFixed(0)}%` : `${a.change > 0 ? '+' : '−'}${Math.abs(a.change).toFixed(1)}`;
    out.push({ key: `alert-${t.id}`, title: t.name, text: `rising${ch ? `, ${ch}` : ''} on the 28 days before`, href: `#/tests/${t.id}` });
  }
  return out;
}

/** The supplement slot that matters now: the one for this time of day, or the next with something left. */
export function suppNow(model: Model, today: IsoDate, hour: number) {
  const items = model.supps.items;
  if (!items.length) return null;
  const v = todayView(items, model.supps.log, model.byDate.get(today), today);
  if (!v.due) return { view: v, slot: null as Slot | null, left: 0 };
  const order: Slot[] = ['fasting', 'any', 'am', 'lunch', 'bed'];
  const nowSlot: Slot = hour < 11 ? 'am' : hour < 16 ? 'lunch' : 'bed';
  const open = (sl: Slot) => (v.slots.find((x) => x.slot === sl)?.rows ?? []).filter((r) => !r.taken).length;
  const present = v.slots.map((x) => x.slot);
  // Anything left from earlier in the day comes first, then now, then later.
  const earlier = order.slice(0, order.indexOf(nowSlot)).filter((sl) => present.includes(sl) && open(sl) > 0);
  const later = order.slice(order.indexOf(nowSlot)).filter((sl) => present.includes(sl));
  const slot = earlier[0] ?? later.find((sl) => open(sl) > 0) ?? (present.includes(nowSlot) ? nowSlot : present[present.length - 1]) ?? null;
  return { view: v, slot, left: slot ? open(slot) : 0 };
}

/** One list of what's left to do today, each thing once. */
export function todayTodo(model: Model, today: IsoDate, hour: number, minute?: number): TodoItem[] {
  const s = { ...model.settings, ...activityTargets(model.exercise, model.settings) };
  const f = model.cols.fields;
  const row = model.byDate.get(today);
  const out: TodoItem[] = [];

  // Check-ins: one row per part of the day that asks anything.
  const ci = model.checkins.find((c) => c.date === today);
  const items = checkItemsFrom(s.checkinItems);
  const when = parseWhen(s.checkinWhen);
  for (const part of partsInUse(items, when)) {
    const asked = items.filter((it) => partsOf(when, it.key).includes(part));
    const key = (k: string) => (part === 'morning' ? k : `${k}_${part}`);
    const got = ci ? asked.filter((it) => ci.values[key(it.key)] != null) : [];
    const tagsHere = when.tags === part && !!ci && (ci.tags.length > 0 || !!ci.note);
    const done = got.length > 0 || tagsHere;
    const summary = got.slice(0, 4).map((it) => `${it.label.replace(' (Bristol)', '')} ${answerText(it, ci!.values[key(it.key)])}`).concat(when.tags === part && ci ? ci.tags : []).join(' · ');
    const names = asked.slice(0, 5).map((it) => it.label.replace(' (Bristol)', '').toLowerCase()).join(', ') + (when.tags === part ? ', day tags' : '');
    const later = hour < PART_FROM[part] ? `from ${hh(PART_FROM[part])}` : undefined;
    out.push({ key: `checkin-${part}`, label: `${PART_LABEL[part]} check-in`, detail: done ? summary || 'Saved' : later ? `${names} · ${later}` : `${names[0].toUpperCase()}${names.slice(1)}. All optional.`, done, action: 'checkin', part, cta: 'Check in', href: '#/quick/checkin', when: PART_WHEN[part], later: done ? undefined : later });
  }

  if (f.weight) {
    const w = row?.f.weight;
    const last = [...model.days].reverse().find((d) => d.date < today && typeof d.f.weight === 'number');
    out.push({
      key: 'weight', label: 'Weigh in', done: typeof w === 'number',
      detail: typeof w === 'number' ? `${w.toFixed(1)} kg` : last ? `Last ${daysBetween(last.date, today) === 1 ? 'yesterday' : `${daysBetween(last.date, today)} days ago`}` : 'No weigh-ins yet',
      href: hasScale(model.map, s) ? `#/data/${today}` : '#/log', cta: 'Log', when: 'morning',
    });
  }

  if (f.bpAmSys) {
    const sch = bpPage(model.days, today, { limits: { sys: s.bpLimitSys, dia: s.bpLimitDia }, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule }).schedule;
    const sys = row?.f.bpAmSys;
    const dia = row?.f.bpAmDia;
    if (typeof sys === 'number' || sch.dueToday) {
      out.push({
        key: 'bp', label: 'Blood pressure', done: typeof sys === 'number',
        detail: typeof sys === 'number' ? `${sys}${typeof dia === 'number' ? `/${dia}` : ''} this morning${sch.target ? ` · ${sch.mornings} of ${sch.target} this week` : ''}` : `Due this morning${sch.target ? ` · ${sch.mornings} of ${sch.target} this week` : ''}`,
        href: '#/log', cta: 'Log', when: 'morning',
      });
    }
  }

  // Supplements: one row per time of day, each with its own tick.
  if (model.supps.items.length) {
    const v = todayView(model.supps.items, model.supps.log, model.byDate.get(today), today);
    for (const { slot, rows } of v.slots) {
      const left = rows.filter((r) => !r.taken);
      const w = SLOT_WHEN[slot];
      const later = hour < WHEN_FROM[w] && left.length ? `from ${hh(WHEN_FROM[w])}` : undefined;
      const names = left.slice(0, 3).map((r) => r.item.name.toLowerCase()).join(', ') + (left.length > 3 ? ` +${left.length - 3}` : '');
      out.push({
        key: `supps-${slot}`, label: `Supplements · ${SLOT_LABEL[slot].toLowerCase()}`, done: !left.length, slot, when: w, later,
        detail: `${rows.length - left.length} of ${rows.length}${left.length ? ` · ${names}` : ' · all taken'}${later ? ` · ${later}` : ''}`,
        action: 'supps', href: '#/supplements',
      });
    }
  }

  // Drinks, once there is a drinks tab or any drink logged.
  if (model.food.drinks.length || model.snapshot.tabs?.includes(s.tabs.drinks)) {
    const dd = dayDrinks(model, today);
    const L = (ml: number) => `${(ml / 1000).toFixed(1)} L`;
    const nowMin = minute ?? hour * 60 + 30;
    const behind = Math.round(paceShare(nowMin) * dd.goal - dd.total);
    const nudge = coffeeNudge(model, nowMin);
    const pace = dd.total >= dd.goal ? 'goal reached' : behind > 150 ? `about ${behind} ml behind` : 'on pace';
    const caf = dd.caffeine > 0 ? ` · caffeine ${Math.round(dd.caffeine / 10) * 10} mg` : '';
    out.push({ key: 'drinks', label: `Drinks ${L(dd.total)} of ${L(dd.goal)}`, detail: nudge ?? `${pace}${caf}`, done: dd.total >= dd.goal, action: 'water', href: '#/track', when: 'day' });
  }

  const strength = strengthLevels(model.exercise, today).filter((x) => x.target != null);
  if (strength.length) {
    const hit = strength.filter((x) => x.actual != null && x.actual >= (x.target as number));
    const left = strength.filter((x) => !hit.includes(x)).map((x) => x.label.toLowerCase());
    out.push({ key: 'strength', label: 'Strength', done: hit.length === strength.length, detail: `${hit.length} of ${strength.length}${left.length ? ` · ${left.join(', ')} left` : ''}`, href: '#/exercise', cta: 'Log', when: 'day' });
  }

  if (model.oura.days.length) {
    const walk = walkMinutesByDay(model.oura.workouts).get(today) ?? 0;
    const steps = model.oura.byDate.get(today)?.steps ?? null;
    out.push({
      key: 'walk', label: `Walk ${s.walkTargetMin} min`, done: walk >= s.walkTargetMin,
      detail: `${Math.round(walk)} min so far · steps ${steps != null ? steps.toLocaleString('en-NZ') : '–'} / ${s.stepsTarget.toLocaleString('en-NZ')} · from Oura`,
      href: '#/trends/activity', when: 'day',
    });
  }

  // Feeds that need you (weigh-in, BP and supplements are above). Tests and
  // retests stay off this list: it is for daily data collection only. They
  // live in Tests and findings at the bottom of Today and on Insights.
  for (const u of buildStatus(model, today).updates) {
    if (u.level !== 'due' && u.level !== 'late') continue;
    if (u.key === 'weight' || u.key === 'bp' || u.key === 'supps') continue;
    if (u.key.startsWith('test-') || u.key.startsWith('retest-')) continue;
    out.push({ key: `status-${u.key}`, label: u.label, detail: [u.value, u.sub].filter(Boolean).join(' · '), done: false, href: u.href ?? '#/setup/status', cta: 'Open', when: 'day' });
  }

  // Evening: a reminder to tap Going to bed, then Lights out, on Track.
  if (hour >= 18) out.push({ key: 'bed', label: 'Bed, then lights out', detail: 'Two taps on Track. Not counted.', done: false, href: '#/track', cta: 'Open', uncounted: true, when: 'evening' });

  // Sunday (and Monday, if missed): the 2-minute review at the bottom of Today.
  const week = summaryWeek(today);
  if ((today === week.to || today === addDays(week.to, 1)) && chosenGoals(s).length) {
    const saved = model.reviews.some((r) => !r.period && r.week === week.from);
    out.push({ key: 'review', label: 'Sunday review', detail: saved ? 'Saved' : '2 minutes · on the Reviews page', done: saved, action: 'review', cta: 'Go', when: 'evening' });
  }
  return out;
}

export function doneCount(items: TodoItem[]) {
  const counted = items.filter((i) => !i.uncounted);
  return { done: counted.filter((i) => i.done).length, total: counted.length };
}

/** Average of one check-in item over the last n days (null when none). */
export function checkinAverage(model: Model, key: string, today: IsoDate, n = 7): { avg: number; days: number } | null {
  const from = addDays(today, -(n - 1));
  const vals = model.checkins.filter((c) => c.date >= from && c.date <= today).map((c) => answerOf(c, key)).filter((v): v is number => typeof v === 'number');
  if (!vals.length) return null;
  return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, days: vals.length };
}
