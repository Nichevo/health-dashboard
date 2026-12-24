import type { Backups } from '../../server/backup';
import type { DeviceCheck } from '../../server/database';
import type { FeedNote } from '../../server/feed';
import type { Overview } from '../../server/overview';
import type { PhoneNote } from '../../server/phone';
import { daysBetween, formatShort, todayIso, type IsoDate } from '../data/dates';
import { FEED_DAYS, keptUp, phoneStands } from './status';

// What has to be so before your own database can take over from the sheet.

/** Days without a miss before the database could take the lead. */
export const PROVEN_DAYS = 14;
/** The last time it was looked at may be this many days ago. */
const LATELY = 3;

export interface Gate {
  key: 'kept' | 'sums' | 'devices' | 'backup' | 'feeds' | 'phone' | 'yours';
  label: string;
  ok: boolean;
  /** How it stands. */
  how: string;
  href?: string;
}

const count = (n: number, what: string) => `${n.toLocaleString('en-NZ')} ${what}${n === 1 ? '' : 's'}`;
const names = (devices: DeviceCheck[]) => devices.map((d) => d.name).join(', ');

/** Whether healthsync puts what it fetches in the database, and finds it there again the next time. */
function feeds(h: FeedNote | null, today: IsoDate): Pick<Gate, 'ok' | 'how'> {
  if (!h) return { ok: false, how: 'Connect healthsync first' };
  const ago = daysBetween(h.before?.day ?? h.day, today);
  if (ago > FEED_DAYS) return { ok: false, how: `Last looked at ${count(ago, 'day')} ago` };
  if (!h.before) return { ok: false, how: 'Connected. Compared from its next run on' };
  const { rows, other, day } = h.before;
  return other ? { ok: false, how: `Something else in ${count(other, 'row')} on ${formatShort(day)}` } : { ok: true, how: `${count(rows, 'row')}, the same since ${formatShort(h.since ?? day)}` };
}

/** Whether the Android app has its key, and would show the same from the database. */
function phone(p: PhoneNote | null, today: IsoDate): Pick<Gate, 'ok' | 'how'> {
  if (!p) return { ok: false, how: 'Connect your phone first' };
  if (p.waiting || !p.seen) return { ok: false, how: 'Tap Connect Android app on your phone' };
  const { seen, check } = p;
  if (phoneStands(p, today, false) === 'quiet') return { ok: false, how: `Not heard from since ${formatShort(todayIso(new Date(seen.at)))}` };
  if (!check) return { ok: false, how: 'Connected. It compares the two once a day, after midday' };
  if (check.off.length) return { ok: false, how: `Not the same on ${formatShort(check.day)}: ${check.off.join(', ')}` };
  return { ok: daysBetween(check.day, today) <= LATELY, how: `The same since ${formatShort(check.since ?? check.day)}${daysBetween(check.day, today) > LATELY ? `, last compared on ${formatShort(check.day)}` : ''}` };
}

/**
 * All of them have to be ok. `waiting` are the tabs that no copy has reached
 * yet, `yours` is the day you said that the Data page does for you what the
 * sheet did, and `me` is the device this is asked on.
 */
export function gates(o: Pick<Overview, 'checks' | 'sums' | 'devices' | 'healthsync' | 'phone'> & { backups: Backups }, waiting: string[] | undefined, yours: IsoDate | null, today: IsoDate, me: string): Gate[] {
  const lately = (day: IsoDate | undefined) => !!day && daysBetween(day, today) <= LATELY;
  const k = keptUp(o.checks);
  const { sums, devices, backups: { on, last } } = o;
  const [off, old] = [devices.filter((d) => d.other), devices.filter((d) => !d.follows && d.id !== me)];
  const age = last ? Math.max(0, daysBetween(last.day, today)) : null;
  return [
    {
      key: 'kept', label: `Nothing missed for ${PROVEN_DAYS} days`, ok: !!k && !k.missed && k.days >= PROVEN_DAYS && lately(k.last) && !waiting?.length,
      how: waiting?.length ? `The first copy isn't finished: ${count(waiting.length, 'tab')} still to come` : !k?.since ? 'Compared for the first time tomorrow' : k.missed ? `${count(k.missed, 'row')} differed on ${formatShort(k.last)}` : `${count(k.days, 'day')} so far, since ${formatShort(k.since)}`,
    },
    {
      key: 'sums', label: 'The app works out the same as your sheet', ok: !!sums && !sums.other && lately(sums.day),
      how: !sums ? 'Not compared yet' : sums.other ? `Something else in ${count(sums.other, 'cell')}` : `${count(sums.cells, 'cell')}, the same since ${formatShort(sums.since ?? sums.day)}`,
    },
    {
      key: 'devices', label: 'Every device reads the same from it', ok: devices.length > 0 && !off.length && !old.length,
      how: !devices.length ? 'None has looked yet' : off.length ? `Not the same on: ${names(off)}` : old.length ? `Tap Update ready on: ${names(old)}` : names(devices),
    },
    {
      key: 'backup', label: 'A backup in Dropbox from the last week', ok: on && age != null && age <= 7, href: '#/setup',
      how: !on ? 'Connect Dropbox in Settings first' : age == null ? 'None yet' : age === 0 ? 'Last one today' : `Last one ${count(age, 'day')} ago`,
    },
    { key: 'feeds', label: 'Oura and FatSecret go straight to it', ...feeds(o.healthsync, today) },
    { key: 'phone', label: 'The widgets and reminders on your phone can use it', ...phone(o.phone, today) },
    { key: 'yours', label: 'Fixing a past day on the Data page is as easy as in the sheet', ok: !!yours, how: yours ? `You said so on ${formatShort(yours)}` : 'Only you can tell' },
  ];
}
