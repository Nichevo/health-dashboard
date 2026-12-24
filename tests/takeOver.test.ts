import { describe, expect, it } from 'vitest';
import type { DeviceCheck, SumsCheck } from '../server/database';
import type { FeedNote } from '../server/feed';
import type { TabApart } from '../server/leads';
import type { DayCheck } from '../server/overview';
import type { PhoneNote } from '../server/phone';
import { feedRows, phoneRows, sheetRow } from '../src/calc/status';
import { gates, type Gate } from '../src/calc/takeOver';
import { addDays } from '../src/data/dates';

// When the dashboard's own database can take over from the sheet, and what the
// Status page says about the sheet after that, about healthsync and about your
// phone. All data is made up.

const TODAY = '2026-03-12';
const day = (back: number) => addDays(TODAY, -back);

/** Compared every day, for this many days. `missed` on some of them, by how many days ago. */
const checks = (days: number, missed: Record<number, number> = {}): DayCheck[] => Array.from({ length: days + 1 }, (_, back) => ({ day: day(back), missed: back === days ? null : missed[back] ?? 0, cells: [] }));
const device = (more: Partial<DeviceCheck> = {}): DeviceCheck => ({ id: 'a', name: 'Android phone', built: 'then', follows: true, day: TODAY, since: day(3), rows: 10, asked: 1, other: 0, examples: [], entered: { cells: 0, other: 0, examples: [] }, ...more });
const sums = (more: Partial<SumsCheck> = {}): SumsCheck => ({ day: TODAY, since: day(3), cells: 1200, own: 2, other: 0, examples: [], ...more });
const feed = (more: Partial<FeedNote> = {}): FeedNote => ({ day: TODAY, how: 'ok', notes: [], before: { day: TODAY, rows: 2400, other: 0, examples: [] }, waiting: 0, at: 'then', since: day(4), ...more });
/** At noon on a day, wherever this runs. */
const noon = (back: number) => new Date(`${day(back)}T12:00:00`).toISOString();
const phone = (more: Partial<PhoneNote> = {}): PhoneNote => ({ at: noon(9), waiting: false, seen: { at: noon(0), app: '1.0.30', shows: true }, check: { day: TODAY, off: [], since: day(5) }, ...more });
const all = () => ({ checks: checks(15), sums: sums() as SumsCheck | null, healthsync: feed() as FeedNote | null, phone: phone() as PhoneNote | null, devices: [device()], backups: { on: true, last: { day: day(2), at: 'then', file: 'made-up', rows: 10, bytes: 10 }, error: null } });
type All = ReturnType<typeof all>;

const look = (change: (o: All) => void = () => {}, waiting: string[] | undefined = [], yours: string | null = day(1)) => {
  const o = all();
  change(o);
  return Object.fromEntries(gates(o as never, waiting, yours, TODAY, 'this-one').map((g) => [g.key, g])) as Record<Gate['key'], Gate>;
};

describe('when the database can take over', () => {
  it('has to be proven, on every count', () => {
    const g = look();
    expect(Object.values(g).filter((x) => !x.ok)).toEqual([]);
    expect([g.kept.how, g.sums.how, g.devices.how, g.backup.how, g.feeds.how, g.phone.how, g.yours.how]).toEqual(['14 days so far, since 26 Feb', '1,200 cells, the same since 9 Mar', 'Android phone', 'Last one 2 days ago', '2,400 rows, the same since 8 Mar', 'The same since 7 Mar', 'You said so on 11 Mar']);
  });

  it('counts the days since something was missed', () => {
    expect(look((o) => { o.checks = checks(20, { 5: 3 }); }).kept).toMatchObject({ ok: false, how: '5 days so far, since 7 Mar' });
    expect(look((o) => { o.checks = checks(20, { 0: 1 }); }).kept).toMatchObject({ ok: false, how: '1 row differed on 12 Mar' });
    expect(look((o) => { o.checks = checks(0); }).kept).toMatchObject({ ok: false, how: 'Compared for the first time tomorrow' });
    expect(look((o) => { o.checks = []; }).kept.ok).toBe(false);
    // Long enough, but the last time was a while ago.
    expect(look((o) => { o.checks = checks(30).slice(5); }).kept.ok).toBe(false);
    expect(look(() => {}, ['Pantry']).kept).toMatchObject({ ok: false, how: 'The first copy isn\'t finished: 1 tab still to come' });
    // Not known yet which tabs that are: the comparisons say enough.
    expect(look(() => {}, undefined).kept.ok).toBe(true);
  });

  it('needs the app to work out what the sheet does', () => {
    expect(look((o) => { o.sums = null; }).sums).toMatchObject({ ok: false, how: 'Not compared yet' });
    expect(look((o) => { o.sums = sums({ other: 2, since: null }); }).sums).toMatchObject({ ok: false, how: 'Something else in 2 cells' });
    expect(look((o) => { o.sums = sums({ day: day(9) }); }).sums.ok).toBe(false);
  });

  it('needs every device, with a version that goes along', () => {
    const { follows: _, ...old } = device({ id: 'b', name: 'iPad' });
    expect(look((o) => { o.devices = []; }).devices).toMatchObject({ ok: false, how: 'None has looked yet' });
    expect(look((o) => { o.devices.push(device({ id: 'b', name: 'iPad', other: 3 })); }).devices).toMatchObject({ ok: false, how: 'Not the same on: iPad' });
    expect(look((o) => { o.devices.push(old); }).devices).toMatchObject({ ok: false, how: 'Tap Update ready on: iPad' });
    // This device was updated after it last looked: the page itself comes with the new version.
    expect(look((o) => { o.devices.push({ ...old, id: 'this-one' }); }).devices).toMatchObject({ ok: true, how: 'Android phone, iPad' });
  });

  it('needs healthsync to put what it fetches in here', () => {
    const feeds = (healthsync: FeedNote | null) => { const { ok, how } = look((o) => { o.healthsync = healthsync; }).feeds; return [ok, how]; };
    expect(feeds(null)).toEqual([false, 'Connect healthsync first']);
    expect(feeds(feed({ before: null, since: null }))).toEqual([false, 'Connected. Compared from its next run on']);
    expect(feeds(feed({ before: { day: day(1), rows: 2400, other: 1, examples: [] }, since: null }))).toEqual([false, 'Something else in 1 row on 11 Mar']);
    // Its computer can be off for a week. A run that failed says nothing about what's here.
    expect(feeds(feed({ day: day(7), how: 'failed', before: { day: day(7), rows: 2400, other: 0, examples: [] }, since: day(9) }))).toEqual([true, '2,400 rows, the same since 3 Mar']);
    expect(feeds(feed({ day: day(8), before: { day: day(8), rows: 2400, other: 0, examples: [] } }))).toEqual([false, 'Last looked at 8 days ago']);
    expect(feeds(feed({ before: { day: day(8), rows: 2400, other: 0, examples: [] } }))[0]).toBe(false);
  });

  it('needs your phone to show the same from here', () => {
    const its = (p: PhoneNote | null) => { const { ok, how } = look((o) => { o.phone = p; }).phone; return [ok, how]; };
    expect(its(null)).toEqual([false, 'Connect your phone first']);
    expect(its(phone({ waiting: true, seen: null, check: null }))).toEqual([false, 'Tap Connect Android app on your phone']);
    expect(its(phone({ check: null }))).toEqual([false, 'Connected. It compares the two once a day, after midday']);
    expect(its(phone({ check: { day: day(1), off: ['drinks', 'sleep'], since: null } }))).toEqual([false, 'Not the same on 11 Mar: drinks, sleep']);
    expect(its(phone({ seen: { at: noon(4), app: '1.0.30', shows: true } }))).toEqual([false, 'Not heard from since 8 Mar']);
    expect(its(phone({ check: { day: day(3), off: [], since: day(8) } }))).toEqual([true, 'The same since 4 Mar']);
    expect(its(phone({ check: { day: day(4), off: [], since: day(8) } }))).toEqual([false, 'The same since 4 Mar, last compared on 8 Mar']);
  });

  it('needs a backup, and you', () => {
    expect(look((o) => { o.backups.on = false; }).backup).toMatchObject({ ok: false, how: 'Connect Dropbox in Settings first' });
    expect(look((o) => { o.backups.last.day = day(8); }).backup).toMatchObject({ ok: false, how: 'Last one 8 days ago' });
    expect(look((o) => { o.backups.last = null as never; }).backup).toMatchObject({ ok: false, how: 'None yet' });
    expect(look(() => {}, [], null).yours).toMatchObject({ ok: false, how: 'Only you can tell' });
  });
});

describe('the sheet on the Status page, once the database leads', () => {
  const NOW = new Date('2026-03-12T10:00:00Z');
  const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000).toISOString();
  const apart = (name: string, more: Partial<TabApart> = {}): TabApart => ({ name, rows: 1, more: 1, less: 0, other: 0, missing: false, cells: [], ...more });
  const row = (waiting: string | null, found: { taken?: TabApart[]; apart?: TabApart[] } = {}) =>
    sheetRow({ inSheet: { mark: '1 then', at: hoursAgo(60), left: [], waiting }, apart: { day: TODAY, taken: [], apart: [], ...found } }, NOW);

  it('is fine while it follows', () => {
    expect(row(null)).toMatchObject({ level: 'ok', value: 'Up to date', sub: undefined });
    expect(row(hoursAgo(30))).toMatchObject({ level: 'ok', value: 'Nearly up to date' });
    expect(row(null, { taken: [apart('Tracking', { more: 9 }), apart('Pantry')] })).toMatchObject({ level: 'ok', sub: '10 new cells brought across from it on 12 Mar' });
    // You took that tab out of the sheet yourself.
    expect(row(null, { apart: [apart('Old plans', { missing: true })] }).level).toBe('ok');
  });

  it('speaks up when it stays behind, or when you have to choose', () => {
    expect(row(hoursAgo(50))).toMatchObject({ level: 'due', value: '2 days behind' });
    expect(row(hoursAgo(200)).level).toBe('late');
    expect(row(hoursAgo(50), { apart: [apart('Pantry', { other: 1 })] })).toMatchObject({ level: 'due', value: 'Not the same', sub: 'choose which is right: Pantry' });
  });
});

describe('healthsync on the Status page', () => {
  const row = (more: Partial<FeedNote> = {}) => feedRows(feed(more), TODAY)[0];

  it('is there once it comes here itself', () => {
    expect(feedRows(null, TODAY)).toEqual([]);
    expect(row()).toMatchObject({ level: 'ok', value: 'Today', sub: undefined });
    expect(row({ day: day(1), waiting: 1 })).toMatchObject({ level: 'ok', value: 'Yesterday', sub: '1 day of food still to come' });
  });

  it('speaks up when something is wrong, but not because its computer was off for a few days', () => {
    expect(row({ day: day(7) })).toMatchObject({ level: 'ok', value: '7 days ago' });
    expect(row({ day: day(8) })).toMatchObject({ level: 'due', value: '8 days ago' });
    expect(row({ how: 'warning', notes: ['Oura was busy', 'and more'], waiting: 12 })).toMatchObject({ level: 'due', value: 'Today', sub: 'Oura was busy · 12 days of food still to come' });
    expect(row({ day: day(1), how: 'failed', notes: ['Oura wants you to log in'] })).toMatchObject({ level: 'late', value: 'Failed', sub: 'yesterday · Oura wants you to log in' });
    // What it notes when all went well isn't for this page.
    expect(row({ notes: ['1 tab was made'] }).sub).toBeUndefined();
  });
});

describe('your phone on the Status page', () => {
  const row = (more: Partial<PhoneNote> = {}, leads: 'sheet' | 'database' = 'sheet') => phoneRows(phone(more), leads, TODAY)[0];

  it('is there once it has its key', () => {
    expect([phoneRows(null, 'sheet', TODAY), phoneRows(phone({ waiting: true, seen: null }), 'sheet', TODAY)]).toEqual([[], []]);
    expect(row()).toMatchObject({ level: 'ok', value: 'Fine', sub: undefined });
    expect(row({ check: null })).toMatchObject({ level: 'ok', value: 'Fine' });
  });

  it('speaks up when it stays away, or would show something else', () => {
    expect(row({ seen: { at: noon(3), app: '1.0.30', shows: true } })).toMatchObject({ level: 'ok' });
    expect(row({ seen: { at: noon(4), app: '1.0.30', shows: true } })).toMatchObject({ level: 'due', value: 'Not heard from', sub: 'last 8 Mar' });
    const off = { check: { day: day(1), off: ['drinks'], since: null } };
    expect(row(off)).toMatchObject({ level: 'due', value: 'Not the same', sub: 'drinks · 11 Mar' });
    // From then on there's nothing to compare it with.
    expect(row(off, 'database')).toMatchObject({ level: 'ok', value: 'Fine' });
  });
});
