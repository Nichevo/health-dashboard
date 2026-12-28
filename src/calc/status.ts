import { addDays, daysBetween, formatShort, todayIso, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import type { Model } from '../data/store';
import { isDone, type RoadmapItem } from '../data/roadmap';
import { bpPage } from './bp';
import { firstMonths, fromHistory } from './journeys';
import { retestsDue } from './testKinds';
import type { Backups } from '../../server/backup';
import type { SumsCheck } from '../../server/database';
import type { FeedNote } from '../../server/feed';
import type { Leads } from '../../server/leads';
import type { DayCheck, Overview } from '../../server/overview';
import type { PhoneNote } from '../../server/phone';
import { BULK, FREE, type Usage } from '../../server/limits';

// The Status page: what needs updating, what's missing, and what's planned.
// Everything is worked out from the loaded sheet, so it is always current.

export type Level = 'ok' | 'due' | 'late' | 'info';

export interface StatusRow {
  key: string;
  label: string;
  /** How the data arrives and how often, e.g. "Daily · Log". */
  how: string;
  level: Level;
  value: string;
  sub?: string;
  href?: string;
}

export interface Status {
  updates: StatusRow[];
  missing: StatusRow[];
  planned: RoadmapItem[];
  done: RoadmapItem[];
  roadmapTab: boolean;
  /** Rows in Needs updating that are due or behind. */
  toDo: number;
}

/** The logins behind the app, from when each runs out (ms). Null: nothing noted yet. */
export function loginRows(ends: { dashboard: number; google?: number } | null, now: number): StatusRow[] {
  const left = (t: number) => {
    const d = Math.floor((t - now) / 86_400_000);
    return t <= now ? 'Run out' : d < 1 ? 'Under a day' : plural(d, 'day');
  };
  const until = (t: number) => new Date(t).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const dash: StatusRow = ends
    ? {
      key: 'dashboard', label: 'Dashboard login', how: 'Cloudflare · renewed by the app when it runs out',
      level: ends.dashboard - now < 3 * 86_400_000 ? 'due' : 'ok', value: left(ends.dashboard), sub: `until ${until(ends.dashboard)}`,
    }
    : { key: 'dashboard', label: 'Dashboard login', how: 'Cloudflare · renewed by the app when it runs out', level: 'info', value: 'Not known yet', sub: 'shows within an hour' };
  const google: StatusRow = ends?.google
    ? { key: 'google', label: 'Google sign-in', how: 'Google has put an end on it: publish the app under Google Auth Platform › Audience, then sign in again', level: 'late', value: left(ends.google), sub: `until ${until(ends.google)}` }
    : { key: 'google', label: 'Google sign-in', how: ends ? "Kept on this device, encrypted. Google hasn't given an end date" : 'Kept on this device, encrypted', level: ends ? 'ok' : 'info', value: ends ? 'Kept' : 'Not known yet' };
  return [dash, google];
}

/** The daily Dropbox backup on this device. */
export function backupRow(s: { day?: IsoDate; error?: string } | null, today: IsoDate): StatusRow {
  const base = { key: 'backup', label: 'Backup of your sheet', href: '#/setup' };
  if (!s) return { ...base, how: 'Dropbox · set it up in Settings', level: 'info', value: 'Off' };
  const age = s.day ? daysBetween(s.day, today) : null;
  const level: Level = !s.error && age != null && age <= 1 ? 'ok' : age != null && age < 4 ? 'due' : 'late';
  return { ...base, how: 'Dropbox · daily, when the dashboard is opened', level, value: age == null ? 'None yet' : age === 0 ? 'Today' : age === 1 ? 'Yesterday' : `${age} days ago`, sub: s.error };
}

/** LifeData's time by group, on the device that fetches it. */
export function timeFeedRow(s: { error?: string } | null, last: IsoDate | undefined, today: IsoDate): StatusRow[] {
  if (!s) return [];
  const age = last ? daysBetween(last, today) : null;
  // Yesterday is the newest there can be, and LifeData only sends it when the phone is charging on Wi-Fi.
  const level: Level = !s.error && age != null && age <= 3 ? 'ok' : age != null && age <= 7 ? 'due' : 'late';
  return [{ key: 'timeSpent', label: 'Time spent', how: 'LifeData · daily, through Dropbox', href: '#/setup', level, value: last ? formatShort(last) : 'None yet', sub: s.error }];
}

/** The swap with LifeHelper, on the device that does it. */
export function swapRow(s: { sentOn?: IsoDate; sharing?: boolean; error?: string } | null, lastMood: IsoDate | undefined, today: IsoDate): StatusRow[] {
  if (!s) return [];
  const age = s.sentOn ? daysBetween(s.sentOn, today) : null;
  const level: Level = !s.error && age != null && age <= 1 ? 'ok' : age != null && age <= 7 ? 'due' : 'late';
  const mood = s.sharing === false ? 'Mood sharing is off in LifeHelper' : lastMood ? `Mood up to ${formatShort(lastMood)}` : undefined;
  return [{ key: 'lifeHelper', label: 'Stress out, mood in', how: 'LifeHelper · daily, through Dropbox', href: '#/setup', level, value: age == null ? 'Not sent yet' : age === 0 ? 'Today' : age === 1 ? 'Yesterday' : `${age} days ago`, sub: s.error ?? mood }];
}

const percent = (share: number) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

/** The larger share of the free plan's two daily limits that a day used. */
export const dayShare = (u: Usage) => Math.max(u.read / FREE.read, u.written / FREE.written);

/**
 * How much of Cloudflare's free plan your own database uses. What is usual is
 * the middle one of the last 7 days: one big copy doesn't set it off, use that
 * creeps up does. Once the day's limit is reached, all that's known is which of
 * the two leads.
 */
export function databaseRows(o: { days: (Usage & { day: string })[]; bytes: number } | Leads, now: Date, resets: string): StatusRow[] {
  const allowance = { key: 'allowance', label: 'Free allowance', href: '#/setup/database', how: 'Cloudflare · database rows read and written a day' };
  if (typeof o === 'string') return [{ ...allowance, how: `Cloudflare · your databases there are paused for today. ${o === 'sheet' ? 'The app works from your sheet as usual' : 'What you enter waits on this device until then'}`, level: 'late', value: 'Used up', sub: `until ${resets}` }];
  const week = Array.from({ length: 7 }, (_, back) => {
    const day = new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10);
    return o.days.find((d) => d.day === day) ?? { read: 0, written: 0 };
  });
  const shares = week.map(dayShare).sort((a, b) => a - b);
  const usual = shares[3];
  const level: Level = usual >= 0.5 ? 'late' : usual >= 0.3 ? 'due' : 'ok';
  const paused = week[0].read >= BULK.read || week[0].written >= BULK.written;
  const size = o.bytes / FREE.bytes;
  return [
    {
      ...allowance, level: paused && level === 'ok' ? 'info' : level,
      value: level === 'late' ? 'Too high' : level === 'due' ? 'Going up' : paused ? `Copies wait until ${resets}` : 'Fine',
      sub: `usually ${percent(usual)} a day, busiest ${percent(shares[6])} this week`,
    },
    { key: 'storage', label: 'Database size', href: '#/setup/database', how: `Cloudflare · ${FREE.bytes / 1e6} MB free`, level: size >= 0.8 ? 'late' : size >= 0.5 ? 'due' : 'ok', value: percent(size), sub: `${(o.bytes / 1e6).toFixed(1)} MB` },
  ];
}

/** How long your own database has kept up with the sheet: the last comparison, and since when nothing was missed. */
export interface KeptUp {
  /** Day of the last comparison. */
  last: IsoDate;
  /** Rows missed then. Null when that can't be told yet. */
  missed: number | null;
  /** Nothing was missed since this day: the last one with something, or the first comparison. */
  since: IsoDate | null;
  /** Days from then to the last comparison. */
  days: number;
}

/** `checks` are the daily comparisons, newest first. */
export function keptUp(checks: DayCheck[]): KeptUp | null {
  if (!checks.length) return null;
  const told = checks.filter((c) => c.missed != null);
  const from = told.find((c) => c.missed! > 0) ?? told[told.length - 1];
  return { last: checks[0].day, missed: checks[0].missed ?? (told.length ? 0 : null), since: from?.day ?? null, days: from ? daysBetween(from.day, told[0].day) : 0 };
}

/** Whether everything that goes into the sheet also reaches your own database. `waiting` is how many of the sheet's tabs no copy has reached yet. */
export function databaseMatchRow(checks: DayCheck[], today: IsoDate, waiting = 0): StatusRow {
  const base = { key: 'databaseMatch', label: 'Sheet and database', href: '#/setup/database', how: 'Changes go to both · compared once a day' };
  const k = keptUp(checks);
  const age = k ? Math.max(0, daysBetween(k.last, today)) : 0;
  const ago = age === 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`;
  if (age >= 5) return { ...base, level: 'due', value: `Compared ${ago}` };
  if (k?.missed) return { ...base, level: 'due', value: `${plural(k.missed, 'row')} differed`, sub: `${ago} · put right` };
  if (waiting) return { ...base, level: 'info', value: 'Still copying', sub: `${plural(waiting, 'tab')} to go · carries on by itself` };
  if (!k) return { ...base, level: 'info', value: 'Not compared yet' };
  if (k.missed == null) return { ...base, level: 'info', value: 'Copied', sub: `${ago} · compared from tomorrow` };
  return { ...base, level: 'ok', value: 'Match', sub: k.days ? `${ago} · nothing missed in ${plural(k.days, 'day')}` : ago };
}

/** Columns with formulas in the sheet that the app doesn't get the same for. Only there when that is so. */
export const sumsRows = (s: SumsCheck | null): StatusRow[] => (s?.other
  ? [{ key: 'sums', label: 'What your sheet works out', href: '#/setup/database', how: "The app works it out too · your sheet's answers are used", level: 'due', value: `${plural(s.other, 'cell')} differ${s.other === 1 ? 's' : ''}`, sub: `on ${formatShort(s.day)}` }]
  : []);

/** Days that the sheet can be behind before it's worth a look: it only takes a device that is signed in to Google. */
const BEHIND_DAYS = 2;

/** How your sheet follows, once your own database leads. */
export function sheetRow({ inSheet, apart }: Pick<Overview, 'inSheet' | 'apart'>, now: Date): StatusRow {
  const base = { key: 'sheet', label: 'Your Google sheet', href: '#/setup/database', how: 'Kept up to date from your database · compared once a day' };
  // A tab that you took out of the sheet can stay that way.
  const choose = (apart?.apart ?? []).filter((t) => !t.missing).map((t) => t.name);
  if (choose.length) return { ...base, level: 'due', value: 'Not the same', sub: `choose which is right: ${choose.join(', ')}` };
  const behind = inSheet?.waiting ? Math.floor((now.getTime() - Date.parse(inSheet.waiting)) / 86_400_000) : 0;
  if (behind >= BEHIND_DAYS) return { ...base, level: behind >= 7 ? 'late' : 'due', value: `${behind} days behind`, sub: 'open it on a device that is signed in to Google' };
  const taken = (apart?.taken ?? []).reduce((n, t) => n + t.more, 0);
  return { ...base, level: 'ok', value: inSheet?.waiting ? 'Nearly up to date' : 'Up to date', sub: taken ? `${plural(taken, 'new cell')} brought across from it on ${formatShort(apart!.day)}` : undefined };
}

/** Days that healthsync can go without a run: the computer it's on can be off for a while, and it catches up by itself. */
export const FEED_DAYS = 7;

/** How the last run of healthsync went, once that comes here itself. */
export function feedRows(h: FeedNote | null, today: IsoDate): StatusRow[] {
  if (!h) return [];
  const age = Math.max(0, daysBetween(h.day, today));
  const ran = age === 0 ? 'Today' : age === 1 ? 'Yesterday' : `${age} days ago`;
  const failed = h.how === 'failed';
  const said = [failed && ran.toLowerCase(), h.how !== 'ok' && h.notes[0], h.waiting && `${plural(h.waiting, 'day')} of food still to come`];
  return [{
    key: 'healthsync', label: 'Oura and FatSecret', href: '#/setup/database', how: 'healthsync on your computer · every morning that it is on',
    level: failed ? 'late' : h.how === 'warning' || age > FEED_DAYS ? 'due' : 'ok', value: failed ? 'Failed' : ran, sub: said.filter(Boolean).join(' · ') || undefined,
  }];
}

/** Days that the Android app can go without asking: it does so every quarter of an hour, but a phone can be off. */
const PHONE_DAYS = 3;

/** How the Android app is doing, once it has its key. While your sheet leads, it looks once a day whether both would show the same. */
export function phoneStands({ seen, check }: PhoneNote, today: IsoDate, own: boolean): 'quiet' | 'off' | 'fine' {
  if (!seen || daysBetween(todayIso(new Date(seen.at)), today) > PHONE_DAYS) return 'quiet';
  return !own && check?.off.length ? 'off' : 'fine';
}

/** The widgets, tiles and reminders on your phone, once those come here themselves. */
export function phoneRows(p: PhoneNote | null, leads: Leads, today: IsoDate): StatusRow[] {
  if (!p?.seen) return [];
  const how = phoneStands(p, today, leads === 'database');
  const last = formatShort(todayIso(new Date(p.seen.at)));
  return [{
    key: 'phone', label: 'Widgets on your phone', href: '#/setup/database', how: 'Android app · asks your database all day',
    level: how === 'fine' ? 'ok' : 'due', value: how === 'quiet' ? 'Not heard from' : how === 'off' ? 'Not the same' : 'Fine', sub: how === 'quiet' ? `last ${last}` : how === 'off' ? `${p.check!.off.join(', ')} · ${formatShort(p.check!.day)}` : undefined,
  }];
}

/** The daily backup of your own database. It isn't urgent, so it only speaks up after a week without one. */
export function databaseBackupRow(c: Backups, today: IsoDate): StatusRow {
  const base = { key: 'databaseBackup', label: 'Backup of your database', href: '#/setup/database', how: 'Dropbox · daily, sent by Cloudflare when the dashboard is opened' };
  const age = c.last ? Math.max(0, daysBetween(c.last.day, today)) : null;
  const value = age == null ? 'None yet' : age === 0 ? 'Today' : age === 1 ? 'Yesterday' : `${age} days ago`;
  if (!c.on) return { ...base, level: 'info', value: 'Off', sub: c.last ? `last one ${value.toLowerCase()}` : undefined };
  return { ...base, level: age == null || age <= 7 ? (c.error ? 'due' : age == null ? 'info' : 'ok') : age <= 14 ? 'due' : 'late', value, sub: c.error ?? undefined };
}

type Days = DayRow[];

/** Latest date on or before today where the test holds. */
export function lastWith(days: Days, today: IsoDate, has: (d: DayRow) => boolean): IsoDate | null {
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.date <= today && has(d)) return d.date;
  }
  return null;
}

/** Something you enter: fine inside the rhythm, due for two days after, then behind. */
export function manualLevel(age: number | null, every: number): Level {
  if (age == null) return 'late';
  if (age < every) return 'ok';
  return age < every + 2 ? 'due' : 'late';
}

/** Something that arrives by itself: fine, or behind once it's this many days old. */
export function autoLevel(age: number | null, behindAfter: number): Level {
  if (age == null) return 'late';
  return age < behindAfter ? 'ok' : 'late';
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const every = (n: number) => (n === 1 ? 'Daily' : n === 7 ? 'Weekly' : n >= 28 && n <= 31 ? 'Monthly' : `Every ${n} days`);

function feedRow(key: string, label: string, how: string, last: IsoDate | null, today: IsoDate, level: Level, href?: string, auto = false): StatusRow {
  const age = last ? daysBetween(last, today) : null;
  const value = level === 'ok' ? (age === 0 && !auto ? 'Done' : 'Up to date') : level === 'due' ? 'Due' : last ? `${plural(age!, 'day')} behind` : 'None yet';
  const sub = last ? (age === 0 ? 'today' : `last ${formatShort(last)}`) : undefined;
  return { key, label, how, level, value, sub, href };
}

/** Runs of 2+ days with nothing, between the first and last day that has something, inside the window. */
export function gaps(dates: Set<IsoDate>, from: IsoDate, to: IsoDate): { start: IsoDate; end: IsoDate; days: number }[] {
  const inRange = [...dates].filter((d) => d >= from && d <= to).sort();
  if (inRange.length < 2) return [];
  const out: { start: IsoDate; end: IsoDate; days: number }[] = [];
  for (let i = 1; i < inRange.length; i++) {
    const n = daysBetween(inRange[i - 1], inRange[i]) - 1;
    if (n >= 2) out.push({ start: addDays(inRange[i - 1], 1), end: addDays(inRange[i], -1), days: n });
  }
  return out;
}

const range = (a: IsoDate, b: IsoDate) => (a === b ? formatShort(a) : `${formatShort(a)} – ${formatShort(b)}`);

export function buildStatus(model: Model, today: IsoDate): Status {
  const s = model.settings;
  const days = model.days;
  const f = model.cols.fields;
  const updates: StatusRow[] = [];
  const ageOf = (d: IsoDate | null) => (d ? daysBetween(d, today) : null);

  if (f.weight) {
    const last = lastWith(days, today, (d) => d.f.weight != null);
    updates.push(feedRow('weight', 'Weigh-in', `${every(s.due.weight)} · Log`, last, today, manualLevel(ageOf(last), s.due.weight), '#/log'));
  }

  const bp = bpPage(days, today, { limits: { sys: s.bpLimitSys, dia: s.bpLimitDia }, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule });
  if (f.bpAmSys) {
    const last = lastWith(days, today, (d) => d.f.bpAmSys != null || d.f.bpPmSys != null);
    const age = last ? daysBetween(last, today) : null;
    const { mornings, target, dueToday } = bp.schedule;
    const level: Level = age == null || age >= 7 ? 'late' : mornings >= target ? 'ok' : dueToday ? 'due' : 'ok';
    updates.push({
      key: 'bp',
      label: 'Blood pressure',
      how: `${plural(target, 'morning')} a week · Log`,
      level,
      value: level === 'late' ? (last ? `${plural(age!, 'day')} behind` : 'None yet') : `${mornings} of ${target}`,
      sub: 'mornings this week',
      href: '#/log',
    });
  }

  if (f.ketosis || f.ketosisPpm) {
    const last = lastWith(days, today, (d) => d.f.ketosis != null || d.f.ketosisPpm != null);
    updates.push(feedRow('ketosis', 'Ketosis reading', `${every(s.due.ketosis)} · Log`, last, today, manualLevel(ageOf(last), s.due.ketosis), '#/log'));
  }

  if (f.bodyFat) {
    const last = lastWith(days, today, (d) => d.f.bodyFat != null);
    updates.push(feedRow('measures', 'Body measures', `${every(s.due.measures)} · body fat and scale measures`, last, today, manualLevel(ageOf(last), s.due.measures)));
  }

  const foodDays = model.food.days;
  if (foodDays.length) {
    const last = foodDays.filter((d) => d.date <= today && (d.kcal ?? 0) > 0).pop()?.date ?? null;
    updates.push(feedRow('food', 'Food (FatSecret)', 'Daily · comes in automatically', last, today, autoLevel(ageOf(last), s.due.food), '#/trends/food', true));
  } else if (f.calories) {
    const last = lastWith(days, today, (d) => d.f.calories != null);
    updates.push(feedRow('food', 'Food (calories)', 'Daily · comes in automatically', last, today, autoLevel(ageOf(last), s.due.food), undefined, true));
  }

  const drinks = model.food.drinks;
  if (drinks.length) {
    const last = drinks.filter((d) => d.date <= today).pop()?.date ?? null;
    updates.push(feedRow('drinks', 'Drinks (My Water)', 'Daily · comes in automatically', last, today, autoLevel(ageOf(last), s.due.drinks), '#/trends/drinks', true));
  }

  if (model.cols.supplements.length) {
    const last = lastWith(days, today, (d) => Object.values(d.supps).some(Boolean));
    updates.push(feedRow('supps', 'Supplements', `${every(s.due.supplements)} · Log`, last, today, manualLevel(ageOf(last), s.due.supplements), '#/log'));
  }

  const oura = model.oura.days;
  if (oura.length) {
    const last = oura.filter((d) => d.date <= today).pop()?.date ?? null;
    updates.push(feedRow('oura', 'Oura', 'Daily · comes in automatically', last, today, autoLevel(ageOf(last), s.due.oura), '#/trends/sleep', true));
  }

  for (const t of model.tests) {
    if (t.kind !== 'compare' || !t.start || !t.end) continue;
    if (t.end < today && t.end >= addDays(today, -14) && t.status.toLowerCase() !== 'done') {
      updates.push({ key: `test-${t.id}`, label: `Test: ${t.name}`, how: 'Finished, ready to read', level: 'due', value: 'Read it', sub: `ended ${formatShort(t.end)}`, href: `#/tests/${t.id}` });
    } else if (t.start <= today && t.end >= today) {
      updates.push({ key: `test-${t.id}`, label: `Test: ${t.name}`, how: 'Running', level: 'ok', value: `Until ${formatShort(t.end)}`, href: `#/tests/${t.id}` });
    }
  }

  for (const { test: t, dueSince } of retestsDue(model.tests, today)) {
    updates.push({ key: `retest-${t.id}`, label: `Retest: ${t.name}`, how: `Every ${t.retestAfterDays} days · Tests`, level: 'due', value: 'Run again', sub: `due ${formatShort(dueSince)}`, href: `#/tests/new?again=${t.id}` });
  }

  // ---- missing ----
  const missing: StatusRow[] = [];
  const setting = (key: string, label: string, hides: string, empty: boolean) => {
    if (empty) missing.push({ key: `set-${key}`, label, how: `Settings · ${hides}`, level: 'due', value: 'Not set', href: '#/setup' });
  };
  setting('height', 'Height', 'needed for BMI', s.heightM == null);
  setting('goal', 'Goal weight', 'goal line and "to go" tile', s.goalKg == null);
  setting('journey', 'Journey start', 'Past journeys "from journey start"', !s.journeyStart);
  setting('restart', 'Latest restart', 'restart comparisons and tests', !s.ketoRestart);
  setting('baseline', 'Comparison baseline', 'sleep, activity and heart rate compare with it', !s.baselineStart || !s.baselineEnd);
  setting('bpbase', 'BP baseline week', 'blood pressure compares with it', !s.bpBaselineStart || !s.bpBaselineEnd);

  if (model.cols.problems.length) {
    missing.push({ key: 'columns', label: 'Columns not matched', how: 'Tracking tab · see Column check in Settings', level: 'due', value: plural(model.cols.problems.length, 'column'), href: '#/setup' });
  }

  const tabs = model.snapshot.tabs;
  const tabRow = (name: string, why: string) => {
    if (!tabs.includes(name)) missing.push({ key: `tab-${name}`, label: `${name} tab`, how: why, level: 'info', value: 'Not found' });
  };
  tabRow(s.tabs.ouraDaily, 'Sleep, heart rate and activity read it');
  tabRow(s.tabs.ouraWorkouts, 'Walking minutes read it');
  tabRow(s.tabs.history, 'Past journeys read it');
  tabRow(s.tabs.roadmap, 'The Planned list below reads it');
  tabRow(s.tabs.foodDaily, 'The Food page reads it');
  tabRow(s.tabs.foodEntries, 'Coffee, treats and carb sources read it');
  tabRow(s.tabs.foodFeed, 'The Histamine and FODMAP page reads it');
  tabRow(s.tabs.portions, 'The Portions page reads it');
  tabRow(s.tabs.drinks, 'The Drinks page reads it');
  tabRow(s.tabs.plan, 'The Supplements page compares with it');

  const from = addDays(today, -30);
  const yesterday = addDays(today, -1);
  const gapRows = (key: string, what: string, where: string, dates: Set<IsoDate>) => {
    for (const g of gaps(dates, from, yesterday)) {
      missing.push({ key: `${key}-${g.start}`, label: `${what} ${range(g.start, g.end)}`, how: where, level: 'info', value: plural(g.days, 'day') });
    }
  };
  if (f.weight) gapRows('gap-weight', 'No weigh-ins', 'Tracking tab, last 30 days', new Set(days.filter((d) => d.f.weight != null).map((d) => d.date)));
  if (oura.length) gapRows('gap-oura', 'No Oura data', 'Oura Daily tab, last 30 days', new Set(oura.map((d) => d.date)));

  for (const j of fromHistory(model.history)) {
    if (!firstMonths(j).some((d) => d.calories != null)) {
      missing.push({ key: `journey-${j.name}`, label: `${j.name} food`, how: 'Past journeys · no calories in its first 6 months', level: 'info', value: 'Not available' });
    }
  }

  const items = model.roadmap;
  return {
    updates,
    missing,
    planned: items.filter((r) => !isDone(r)),
    done: items.filter(isDone),
    roadmapTab: tabs.includes(s.tabs.roadmap),
    toDo: updates.filter((u) => u.level === 'due' || u.level === 'late').length,
  };
}
