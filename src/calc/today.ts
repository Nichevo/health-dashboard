import { addDays, daysBetween, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { checkItemsFrom } from '../data/checkins';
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
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Things worth a look today: BP over your limit, a rising early warning, sheet columns that no longer match. */
export function headsUp(model: Model, today: IsoDate): HeadsUp[] {
  const s = model.settings;
  const out: HeadsUp[] = [];
  if (model.cols.problems.length) {
    out.push({ key: 'columns', title: 'Sheet columns', text: `${plural(model.cols.problems.length, 'column')} couldn't be matched in your sheet`, href: '#/setup' });
  }
  const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
  const bp = bpPage(model.days, today, { limits, morningsPerWeek: s.bpMorningsPerWeek }).last7;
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

  // Morning check-in.
  const ci = model.checkins.find((c) => c.date === today);
  const items = checkItemsFrom(s.checkinItems);
  const ciSummary = ci
    ? items.filter((it) => ci.values[it.key] != null).slice(0, 4).map((it) => `${it.label.replace(' (Bristol)', '')} ${ci.values[it.key] === 0 && it.skip ? it.skip.toLowerCase() : ci.values[it.key]}`).concat(ci.tags).join(' · ')
    : '';
  out.push({ key: 'checkin', label: 'Morning check-in', detail: ci ? ciSummary || 'Saved' : 'How you feel, skin and gut, and what kind of day. All optional.', done: !!ci, action: 'checkin', cta: 'Check in', href: '#/quick/checkin' });

  if (f.weight) {
    const w = row?.f.weight;
    const last = [...model.days].reverse().find((d) => d.date < today && typeof d.f.weight === 'number');
    out.push({
      key: 'weight', label: 'Weigh in', done: typeof w === 'number',
      detail: typeof w === 'number' ? `${w.toFixed(1)} kg` : last ? `Last ${daysBetween(last.date, today) === 1 ? 'yesterday' : `${daysBetween(last.date, today)} days ago`}` : 'No weigh-ins yet',
      href: '#/log', cta: 'Log',
    });
  }

  if (f.bpAmSys) {
    const sch = bpPage(model.days, today, { limits: { sys: s.bpLimitSys, dia: s.bpLimitDia }, morningsPerWeek: s.bpMorningsPerWeek }).schedule;
    const sys = row?.f.bpAmSys;
    const dia = row?.f.bpAmDia;
    if (typeof sys === 'number' || sch.dueToday) {
      out.push({
        key: 'bp', label: 'Blood pressure', done: typeof sys === 'number',
        detail: typeof sys === 'number' ? `${sys}${typeof dia === 'number' ? `/${dia}` : ''} this morning · ${sch.mornings} of ${sch.target} this week` : `Due this morning · ${sch.mornings} of ${sch.target} this week`,
        href: '#/log', cta: 'Log',
      });
    }
  }

  const sn = suppNow(model, today, hour);
  if (sn && sn.view.due > 0) {
    const { done, due } = sn.view;
    const where = sn.slot ? `${SLOT_LABEL[sn.slot].toLowerCase()}: ${sn.left ? `${sn.left} left` : 'done'}` : '';
    out.push({ key: 'supps', label: 'Supplements', detail: `${done} of ${due}${where && done < due ? ` · ${where}` : done === due ? ' · all taken' : ''}`, done: done >= due, action: 'supps', href: '#/supplements' });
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
    out.push({ key: 'drinks', label: `Drinks ${L(dd.total)} of ${L(dd.goal)}`, detail: nudge ?? `${pace}${caf}`, done: dd.total >= dd.goal, action: 'water', href: '#/track' });
  }

  const strength = strengthLevels(model.exercise, today).filter((x) => x.target != null);
  if (strength.length) {
    const hit = strength.filter((x) => x.actual != null && x.actual >= (x.target as number));
    const left = strength.filter((x) => !hit.includes(x)).map((x) => x.label.toLowerCase());
    out.push({ key: 'strength', label: 'Strength', done: hit.length === strength.length, detail: `${hit.length} of ${strength.length}${left.length ? ` · ${left.join(', ')} left` : ''}`, href: '#/log', cta: 'Log' });
  }

  if (model.oura.days.length) {
    const walk = walkMinutesByDay(model.oura.workouts).get(today) ?? 0;
    const steps = model.oura.byDate.get(today)?.steps ?? null;
    out.push({
      key: 'walk', label: `Walk ${s.walkTargetMin} min`, done: walk >= s.walkTargetMin,
      detail: `${Math.round(walk)} min so far · steps ${steps != null ? steps.toLocaleString('en-NZ') : '–'} / ${s.stepsTarget.toLocaleString('en-NZ')} · from Oura`,
      href: '#/trends/activity',
    });
  }

  // Feeds and tests that need you (weigh-in, BP and supplements are above).
  for (const u of buildStatus(model, today).updates) {
    if (u.level !== 'due' && u.level !== 'late') continue;
    if (u.key === 'weight' || u.key === 'bp' || u.key === 'supps') continue;
    out.push({ key: `status-${u.key}`, label: u.label, detail: [u.value, u.sub].filter(Boolean).join(' · '), done: false, href: u.href ?? '#/setup/status', cta: 'Open' });
  }

  // Evening: a reminder to tap Going to bed on the Fast tab.
  if (hour >= 18) out.push({ key: 'bed', label: 'Going to bed', detail: 'Tap it on the Fast tab when you go', done: false, href: '#/fast', cta: 'Open', uncounted: true });

  // Sunday (and Monday, if missed): the 2-minute review at the bottom of Today.
  const week = summaryWeek(today);
  if ((today === week.to || today === addDays(week.to, 1)) && chosenGoals(s).length) {
    const saved = model.reviews.some((r) => r.week === week.from);
    out.push({ key: 'review', label: 'Sunday review', detail: saved ? 'Saved' : '2 minutes · at the bottom of this page', done: saved, action: 'review', cta: 'Go' });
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
  const vals = model.checkins.filter((c) => c.date >= from && c.date <= today && typeof c.values[key] === 'number').map((c) => c.values[key]);
  if (!vals.length) return null;
  return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, days: vals.length };
}
