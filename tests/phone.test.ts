import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Overview } from '../server/overview';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import { PHONE_ID, keepStorage, world } from './world';

// The front door for the Android app: its widgets, tiles and reminders. It comes
// in with a key of its own. All data is made up.

beforeEach(() => { vi.resetModules(); keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const SECRET = 'made-up-secret';
const DAY = isoToSerial('2026-01-05');
const iso = (serial: number) => new Date((serial - 25569) * 86_400_000).toISOString().slice(0, 10);

const TABS: Record<string, unknown[][]> = {
  Settings: [['Key', 'Value', 'Note'], ['fast_goal_hours', 16], ['remind_water', 'on 11:00'], ['bp_limit_sys', 135], ['quiet_hours', 'off']],
  Tracking: [
    ['Body', '', 'Fasting', '', 'Vits', '', 'Notes'],
    ['', '', '', '', 'Daily_AM', 'Weekly'],
    ['Date', 'Weight (Kg)', 'Fast start', 'Fast end', 'Zinc', 'Iron', 'Private'],
    [DAY, 80.1, 0.75, 0.5, 'x', '', 'a secret'],
    [DAY + 1, 80, '', '', '', '', 'a secret'],
    [DAY + 2],
  ],
  Fasts: [['Started', 'Ended', 'Hours'], [DAY + 0.75, DAY + 1.5, 18], [DAY + 1.75]],
  'My Water': [['Date', 'Time', 'Drink', 'Volume (ml)'], [DAY, 0.5, 'Tea', 200]],
  Plan: [['Supplement', 'Dose'], [], ['Zinc', '15 mg']],
  Labs: [['Date', 'Test'], [DAY, 'something private']],
};

/** A database with these tabs, in which the sheet leads, and a phone that has its key. */
async function start(tabs = TABS, connect = true) {
  const w = await world();
  const put = async (tab: string, rows: unknown[][], position = 0) => {
    await w.door('save', { tab, rows: rows.flatMap((r, n) => (r.length ? [[n + 1, typeof r[0] === 'number' ? iso(r[0]) : null, r]] : [])) });
    await w.door('note', { tab, position, rows: rows.length, copied: true, differences: 0 });
  };
  for (const [i, [tab, rows]] of Object.entries(tabs).entries()) await put(tab, rows, i);
  if (connect) await w.door('phone', { id: PHONE_ID, secret: SECRET });
  let n = 0;
  const ask = async (action: string, body: object = {}) => { const res = await w.phoneDoor(action, { id: `made-up-save-${++n}`, leads: 'sheet', ...body }); return { ...((await res.json()) as Record<string, unknown>), status: res.status } as { status: number; mark?: string; values?: unknown[][][]; tabs?: string[] }; };
  const read = async (ranges: string[], since?: string) => (await ask('read', { ranges, since })).values;
  const rows = (tab: string) => w.d1.sql(`SELECT row_no, cells FROM sheet_rows WHERE tab = '${tab}' ORDER BY row_no`).map((r) => [r.row_no, JSON.parse(String(r.cells))]);
  const overview = async () => (await (await w.door('overview', {})).json()) as Overview;
  const kept = () => JSON.parse(String(w.d1.sql(`SELECT value FROM facts WHERE name = 'phone'`)[0]?.value ?? 'null')) as Record<string, unknown> | null;
  return { ...w, put, ask, read, rows, overview, kept };
}
const LOOK = { mark: '', app: '1.0.30', shows: true };

describe('the key of your phone', () => {
  it('opens its own door, once you have entered it, and no other', async () => {
    const { ask, door, feedDoor, phoneDoor, jwt, key, phoneKey } = await start(TABS, false);
    expect(await ask('hello')).toEqual({ status: 403, error: 'access' });
    expect(await (await door('phone', { id: PHONE_ID, secret: SECRET })).json()).toEqual({ key: { id: PHONE_ID, secret: SECRET } });
    expect(await ask('hello')).toEqual({ status: 200, ok: true });
    // Not with another key, or your login.
    for (const other of [key, jwt]) expect((await phoneDoor('hello', {}, { jwt: other })).status).toBe(403);
    expect((await phoneDoor('hello', {}, { headers: { 'x-hd': '' } })).status).toBe(403);
    // And the other doors stay shut.
    for (const action of ['overview', 'leads', 'read', 'phone', 'edit']) expect((await door(action, { tab: 'Labs' }, { jwt: phoneKey })).status).toBe(403);
    for (const action of ['changes', 'read', 'edit', 'run']) expect((await feedDoor(action, { tab: 'My Water', mark: '', tabs: [] }, { jwt: phoneKey })).status).toBe(403);
    expect((await feedDoor('changes', { mark: '', tabs: [] })).status).toBe(200);
  });

  it('is kept until the phone has it, and only half of it after that', async () => {
    const { ask, door, overview, kept } = await start();
    const key = async () => ((await (await door('phone', {})).json()) as { key: unknown }).key;
    expect(await key()).toEqual({ id: PHONE_ID, secret: SECRET });
    expect((await overview()).phone).toEqual({ at: expect.any(String), waiting: true, seen: null, check: null });
    // Trying the key out in the app isn't the phone.
    await ask('hello');
    expect(await key()).not.toBeNull();
    await ask('look', LOOK);
    expect(await key()).toBeNull();
    expect((await overview()).phone).toEqual({ at: expect.any(String), waiting: false, seen: { at: expect.any(String), app: '1.0.30', shows: true }, check: null });
    expect(JSON.stringify([kept(), await overview()])).not.toContain(SECRET);

    // Another one takes its place, and it can be taken away.
    await door('phone', { id: 'another-phone.access', secret: 'another-secret' });
    expect((await ask('hello')).status).toBe(403);
    expect((await overview()).phone).toMatchObject({ waiting: true, seen: null });
    await door('phone', { off: true });
    expect([kept(), (await overview()).phone]).toEqual([null, null]);
  });

  it('can\'t be the one that healthsync has, or something else', async () => {
    const { door, feedDoor } = await start(TABS, false);
    await feedDoor('run', { day: todayIso(), how: 'ok', notes: [], before: null, waiting: 0 });
    expect(await (await door('phone', { id: 'made-up.access', secret: SECRET })).json()).toEqual({ key: null, ofHealthsync: true });
    expect((await feedDoor('changes', { mark: '', tabs: [] })).status).toBe(200);
    for (const [id, secret] of [['x', SECRET], [PHONE_ID, ''], [PHONE_ID, 'two words'], [1, SECRET]]) expect((await door('phone', { id, secret })).status).toBe(400);
  });
});

describe('what it can read', () => {
  it('gives cells the way Google does', async () => {
    const { read } = await start();
    expect(await read([`'Fasts'!A:I`, `'Fasts'!B2:B3`, `'Fasts'!3:3`, `'Plan'!A1:Z200`, `'My Water'!A5:H`, `'My Water'!C2`])).toEqual([
      TABS.Fasts,
      [[DAY + 1.5]],
      [[DAY + 1.75]],
      [['Supplement', 'Dose'], [], ['Zinc', '15 mg']],
      [],
      [['Tea']],
    ]);
  });

  it('is only what the widgets use', async () => {
    const { ask, read } = await start();
    for (const range of [`'Labs'!A:B`, `'Nowhere'!A:B`, `'_app'!A:Z`, 'Fasts!A:I', '']) expect((await ask('read', { ranges: [`'Fasts'!A:I`, range] })).status).toBe(400);
    // Of Tracking the headings, the days, the supplements, and where fasts start and end.
    expect(await read([`'Tracking'!1:6`, `'Tracking'!A:A`, `'Tracking'!B4:G4`])).toEqual([
      [...TABS.Tracking.slice(0, 3), [DAY, '', 0.75, 0.5, 'x'], [DAY + 1], [DAY + 2]],
      [['Body'], [], ['Date'], [DAY], [DAY + 1], [DAY + 2]],
      [['', 0.75, 0.5, 'x']],
    ]);
    expect(JSON.stringify(await read([`'Tracking'!A:ZZ`, `'Tracking'!1:200`, `'Tracking'!G:G`]))).not.toContain('a secret');
  });

  it('goes by the names in Settings', async () => {
    const { ask, read, put, kept } = await start({
      ...TABS,
      Settings: [['Key', 'Value'], ['tab.fasts', 'My fasts'], ['supplement_group', 'Notes'], ['column.fastStart', 'Body › Weight (Kg)'], ['bp_limit_sys', 135]],
      'My fasts': [['Started'], [DAY + 0.5]],
    });
    expect(kept()?.names).toEqual({ 'tab.fasts': 'My fasts', supplement_group: 'Notes', 'column.fastStart': 'Body › Weight (Kg)' });
    expect(await read([`'My fasts'!A:I`, `'Tracking'!4:4`])).toEqual([[['Started'], [DAY + 0.5]], [[DAY, 80.1, '', 0.5, '', '', 'a secret']]]);
    expect((await ask('read', { ranges: [`'Fasts'!A:I`] })).status).toBe(400);
    // Another name counts once the phone has read the settings.
    await put('Settings', [['Key', 'Value'], ['tab.fasts', 'Fasts'], [], [], []]);
    expect((await ask('read', { ranges: [`'Settings'!A:B`, `'Fasts'!A:I`] })).status).toBe(400);
    await ask('read', { ranges: [`'Settings'!A:B`] });
    expect(await read([`'Fasts'!A:A`])).toEqual([[['Started'], [DAY + 0.75], [DAY + 1.75]]]);
  });

  it('is the end of a long tab, with every row in its place', async () => {
    const days = Array.from({ length: 1_000 }, (_, i) => [DAY + i, 0.5, 'Tea', i]);
    const { read, d1 } = await start({ ...TABS, 'My Water': [TABS['My Water'][0], ...days] });
    const used = () => Number(d1.sql(`SELECT rows_read AS n FROM usage`)[0].n);
    const before = used();
    const [some] = (await read([`'My Water'!A:H`], iso(DAY + 750))) as unknown[][][];
    expect(some).toHaveLength(1_001);
    expect(some[0]).toEqual(TABS['My Water'][0]);
    // The headings, and as many rows at a time as it takes to get to that day.
    expect(some.map((r, i) => (r.length ? i + 1 : 0)).filter(Boolean)).toEqual([...Array.from({ length: 10 }, (_, i) => i + 1), ...Array.from({ length: 400 }, (_, i) => 602 + i)]);
    expect(some[1_000]).toEqual([DAY + 999, 0.5, 'Tea', 999]);
    expect(used() - before).toBeLessThan(450);
    // Without a day, or in a tab that isn't in the order of days, all of it.
    expect((await read([`'My Water'!A:H`])) as unknown[][][]).toEqual([[TABS['My Water'][0], ...days]]);
    expect(await read([`'Plan'!A:B`], iso(DAY + 750))).toEqual([TABS.Plan]);
  });
});

describe('what it can save', () => {
  it('becomes what the sheet would make of it', async () => {
    const { ask, rows } = await start();
    expect(await ask('add', { range: `'My Water'!A:H`, values: [['2026-01-06', '07:30', 'Coffee', 250, 250, 100, 0, 'App']] })).toEqual({ status: 200, range: `'My Water'!A3:H3` });
    expect(await ask('set', { data: [{ range: `'Fasts'!A3:I3`, values: [['2026-01-06 18:00', '2026-01-07 12:00', 18, '', `'=Food`, '']] }, { range: `'Tracking'!E5`, values: [['x']] }] })).toEqual({ status: 200 });
    expect(rows('My Water')[2]).toEqual([3, [DAY + 1, 0.3125, 'Coffee', 250, 250, 100, 0, 'App']]);
    expect(rows('Fasts')[2]).toEqual([3, [DAY + 1.75, DAY + 2.5, 18, '', '=Food']]);
    expect(rows('Tracking')[4]).toEqual([5, [DAY + 1, 80, '', '', 'x', '', 'a secret']]);
    // A day that isn't there yet, and a tab.
    expect(await ask('add', { range: `'Tracking'!A:A`, values: [['2026-01-08']] })).toEqual({ status: 200, range: `'Tracking'!A7:A7` });
    expect(await ask('tab', { name: 'Check-ins' })).toEqual({ status: 200 });
    expect(await ask('set', { data: [{ range: `'Check-ins'!A1`, values: [['Date', 'Time', 'Mood']] }] })).toEqual({ status: 200 });
    expect(await ask('add', { range: `'Check-ins'!A:A`, values: [['2026-01-08']] })).toEqual({ status: 200, range: `'Check-ins'!A2:A2` });
    expect(rows('Check-ins')).toEqual([[1, ['Date', 'Time', 'Mood']], [2, [DAY + 3]]]);
  });

  it('is only what the widgets save', async () => {
    const { ask, rows } = await start();
    const before = ['Settings', 'Tracking', 'Plan', 'Labs'].map(rows);
    const set = async (range: string, ...line: unknown[]) => (await ask('set', { data: [{ range, values: [line] }] })).status;
    // Other columns of Tracking, its days, and its headings.
    expect([await set(`'Tracking'!B4`, 1), await set(`'Tracking'!A4`, 1), await set(`'Tracking'!E3`, 'x'), await set(`'Tracking'!D4:G4`, 0.5, 'x', 'x', 'x')]).toEqual([400, 400, 400, 400]);
    // Settings that aren't about reminders, and the names of these.
    expect([await set(`'Settings'!B4`, 1), await set(`'Settings'!A3`, 'tab.fasts'), await set(`'Settings'!B9`, 1), await set(`'Settings'!B3:C3`, 'on', 'x'), await set(`'Settings'!A9`, 'tab.fasts', 'Labs', '')]).toEqual([400, 400, 400, 400, 400]);
    expect([await set(`'Plan'!A3`, 'x'), await set(`'Labs'!B2`, 'x')]).toEqual([400, 400]);
    const add = async (range: string, ...line: unknown[]) => (await ask('add', { range, values: [line] })).status;
    expect([await add(`'Settings'!A:C`, 'tab.fasts', 'Labs', ''), await add(`'Tracking'!A:B`, '2026-01-08', 1), await add(`'Plan'!A:B`, 'x'), await add(`'Labs'!A:B`, 'x')]).toEqual([400, 400, 400, 400]);
    expect([(await ask('tab', { name: 'Something else' })).status, (await ask('tab', { name: 'Plan' })).status, (await ask('tab', { name: '' })).status]).toEqual([400, 400, 400]);
    for (const body of [{ range: `'Fasts'!A:I` }, { range: `'Fasts'!A:I`, values: [] }, { range: `'Fasts'!A:I`, values: [[null]] }, { range: `'Fasts'!A:I`, values: [['x'.repeat(6_000)]] }]) expect((await ask('add', body)).status).toBe(400);
    expect(['Settings', 'Tracking', 'Plan', 'Labs'].map(rows)).toEqual(before);

    expect([await set(`'Settings'!B3`, 'on 10:00'), await add(`'Settings'!A:C`, 'remind_bed', 'off', 'Phone reminders')]).toEqual([200, 200]);
    expect(rows('Settings').slice(2)).toEqual([[3, ['remind_water', 'on 10:00']], ...before[0].slice(3), [6, ['remind_bed', 'off', 'Phone reminders']]]);
    // One that went below the last row of your sheet first goes in the same place here.
    expect(await set(`'Settings'!A7`, 'remind_fast', 'on', 'Phone reminders')).toBe(200);
    expect(rows('Settings').at(-1)).toEqual([7, ['remind_fast', 'on', 'Phone reminders']]);
  });

  it('goes by which of the two leads, and is saved once', async () => {
    const { ask, rows, d1 } = await start();
    const drink = { range: `'My Water'!A:H`, values: [['2026-01-06', '07:30', 'Coffee', 250]] };
    expect(await ask('add', { ...drink, leads: 'database' })).toEqual({ status: 409, error: 'leads', leads: 'sheet' });
    expect((await ask('add', { ...drink, leads: 'x' })).status).toBe(400);
    d1.sql(`INSERT INTO facts VALUES ('leads', 'database')`);
    for (const [action, body] of [['add', drink], ['set', { data: [{ range: `'Fasts'!A3`, values: [['x']] }] }], ['tab', { name: 'Sleep times' }]] as const) expect(await ask(action, body)).toEqual({ status: 409, error: 'leads', leads: 'database' });
    expect(await ask('add', { ...drink, leads: 'database', id: 'the-same-save' })).toEqual({ status: 200, range: `'My Water'!A3:D3` });
    // Its answer got lost, so it asks again.
    expect(await ask('add', { ...drink, leads: 'database', id: 'the-same-save' })).toEqual({ status: 200, range: `'My Water'!A3:D3` });
    expect(rows('My Water')).toHaveLength(3);
  });
});

describe('what it asks first', () => {
  it('is who leads, whether anything changed, and how healthsync did', async () => {
    const { ask, put, feedDoor, d1 } = await start();
    const first = await ask('look', LOOK);
    expect(first).toEqual({ status: 200, leads: 'sheet', mark: expect.any(String), changed: true, tabs: expect.any(Array), run: null });
    expect(first.tabs!.sort()).toEqual(['Fasts', 'My Water', 'Plan', 'Settings', 'Tracking']);
    const look = async () => ask('look', { ...LOOK, mark: first.mark });
    expect(await look()).toMatchObject({ mark: first.mark, changed: false });
    // Something of yours that the phone doesn't show.
    await put('Labs', [['Date', 'Test'], [DAY, 'another']]);
    expect(await look()).toMatchObject({ changed: false });
    await put('My Water', [TABS['My Water'][0], [DAY, 0.5, 'Tea', 300]]);
    expect(await look()).toMatchObject({ changed: true, mark: expect.not.stringMatching(String(first.mark)) });
    // A mark from before a backup was put back says nothing.
    expect(await ask('look', { ...LOOK, mark: `${String((await look()).mark).split(' ')[0]} 2020-01-01` })).toMatchObject({ changed: true });

    await feedDoor('run', { day: todayIso(), how: 'failed', notes: ['no luck'], before: null, waiting: 2 });
    d1.sql(`INSERT INTO facts VALUES ('leads', 'database')`);
    expect(await look()).toMatchObject({ leads: 'database', run: { at: expect.any(String), how: 'failed', notes: ['no luck'] } });
    for (const body of [{ ...LOOK, mark: 1 }, { ...LOOK, app: 'x'.repeat(201) }]) expect((await ask('look', body)).status).toBe(400);
  });

  it('is noted now and then, not each time', async () => {
    const { ask, kept, d1 } = await start();
    const seen = () => kept()!.seen as { at: string; app: string; shows: boolean };
    /** As if it was this many hours ago, and then once more. */
    const after = async (hours: number, body = LOOK) => {
      const at = new Date(Date.now() - hours * 3_600_000).toISOString();
      d1.sql(`UPDATE facts SET value = json_set(value, '$.seen.at', '${at}') WHERE name = 'phone'`);
      await ask('look', body);
      return seen().at === at;
    };
    await ask('look', LOOK);
    expect([await after(1), await after(5), await after(7)]).toEqual([true, true, false]);
    // Unless there's something new about it.
    expect([await after(1, { ...LOOK, shows: false }), await after(1, { ...LOOK, app: '1.0.31' })]).toEqual([false, false]);
    expect(seen()).toEqual({ at: expect.any(String), app: '1.0.31', shows: true });
  });

  it('says to healthsync whether an email is still needed', async () => {
    const { ask, feedDoor, d1 } = await start();
    const run = async () => ((await (await feedDoor('run', { day: todayIso(), how: 'warning', notes: ['x'], before: null, waiting: 0 })).json()) as { phone: boolean }).phone;
    expect(await run()).toBe(false);
    await ask('look', { ...LOOK, shows: false });
    expect(await run()).toBe(false);
    await ask('look', LOOK);
    expect(await run()).toBe(true);
    d1.sql(`UPDATE facts SET value = json_set(value, '$.seen.at', '${new Date(Date.now() - 3 * 86_400_000).toISOString()}') WHERE name = 'phone'`);
    expect(await run()).toBe(false);
  });
});

describe('its daily look at both', () => {
  it('is kept, with since when they were the same', async () => {
    const { ask, overview } = await start();
    const [today, tomorrow] = [todayIso(), addDays(todayIso(), 1)];
    const check = async (day: string, off: string[]) => { expect((await ask('check', { day, off })).status).toBe(200); return (await overview()).phone?.check; };
    expect(await check(today, ['drinks'])).toEqual({ day: today, off: ['drinks'], since: null });
    expect(await check(today, [])).toEqual({ day: today, off: [], since: today });
    expect(await check(tomorrow, [])).toEqual({ day: tomorrow, off: [], since: today });
    for (const body of [{ day: '2020-01-01', off: [] }, { day: today, off: 'x' }, { day: today }]) expect((await ask('check', body)).status).toBe(400);
  });
});
