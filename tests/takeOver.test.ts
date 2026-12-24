import { describe, expect, it } from 'vitest';
import type { DeviceCheck, SumsCheck } from '../server/database';
import type { TabApart } from '../server/leads';
import type { DayCheck } from '../server/overview';
import { sheetRow } from '../src/calc/status';
import { gates, type Gate } from '../src/calc/takeOver';
import { addDays } from '../src/data/dates';

// When the dashboard's own database can take over from the sheet, and what the
// Status page says about the sheet after that. All data is made up.

const TODAY = '2026-03-12';
const day = (back: number) => addDays(TODAY, -back);

/** Compared every day, for this many days. `missed` on some of them, by how many days ago. */
const checks = (days: number, missed: Record<number, number> = {}): DayCheck[] => Array.from({ length: days + 1 }, (_, back) => ({ day: day(back), missed: back === days ? null : missed[back] ?? 0, cells: [] }));
const device = (more: Partial<DeviceCheck> = {}): DeviceCheck => ({ id: 'a', name: 'Android phone', built: 'then', follows: true, day: TODAY, since: day(3), rows: 10, asked: 1, other: 0, examples: [], entered: { cells: 0, other: 0, examples: [] }, ...more });
const sums = (more: Partial<SumsCheck> = {}): SumsCheck => ({ day: TODAY, since: day(3), cells: 1200, own: 2, other: 0, examples: [], ...more });
const all = () => ({ checks: checks(15), sums: sums() as SumsCheck | null, devices: [device()], backups: { on: true, last: { day: day(2), at: 'then', file: 'made-up', rows: 10, bytes: 10 }, error: null } });
type All = ReturnType<typeof all>;

const look = (change: (o: All) => void = () => {}, waiting: string[] | undefined = [], yours: string | null = day(1)) => {
  const o = all();
  change(o);
  return Object.fromEntries(gates(o as never, waiting, yours, TODAY, 'this-one').map((g) => [g.key, g])) as Record<Gate['key'], Gate>;
};

describe('when the database can take over', () => {
  it('has to be proven, on every count', () => {
    const g = look();
    // The last two come with steps that aren't there yet.
    expect(Object.values(g).filter((x) => !x.ok).map((x) => x.key)).toEqual(['feeds', 'phone']);
    expect([g.kept.how, g.sums.how, g.devices.how, g.backup.how, g.yours.how]).toEqual(['14 days so far, since 26 Feb', '1,200 cells, the same since 9 Mar', 'Android phone', 'Last one 2 days ago', 'You said so on 11 Mar']);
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
