import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedNote } from '../server/feed';
import { BULK } from '../server/limits';
import { isoToSerial, todayIso } from '../src/data/dates';
import { accessSetup, keepStorage, world } from './world';

// The front door for healthsync, the program that fetches Oura and FatSecret.
// It comes in with a key instead of a login. All data is made up.

beforeEach(() => { vi.resetModules(); keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); });

const DAY = isoToSerial('2026-01-05');
/** Two heading rows above the names, as in the real one. "Protein" is there twice. */
const TRACKING = [
  ['Body', '', 'Measures', 'Food (Cal)', '', '', '', '', 'Notes'],
  [],
  ['Date', 'Weight (Kg)', 'Protein', 'Meal', 'Calories', 'Fat', 'Carbs', 'Protein', 'Private'],
  [DAY, 80.1, 17, 'soup', 1900, 80, 90.25, 100, 'a secret'],
  [DAY + 1, 80, '', '', '', '', '', '', 'a secret'],
  [DAY + 2, '', '', '', 2100],
  // The same day once more, further down.
  [DAY + 1, '', '', '', 1],
];

/** A database with these tabs, in which the sheet leads. */
async function start(tabs: Record<string, unknown[][]> = { Tracking: TRACKING, 'Oura Daily': [['Date', 'Score'], [DAY, 80], [DAY + 1, 81]] }) {
  const w = await world();
  for (const [i, [tab, rows]] of Object.entries(tabs).entries()) {
    await w.door('save', { tab, rows: rows.flatMap((r, n) => (r.length ? [[n + 1, typeof r[0] === 'number' ? new Date((r[0] - 25569) * 86_400_000).toISOString().slice(0, 10) : null, r]] : [])) });
    await w.door('note', { tab, position: i, rows: rows.length, copied: true, differences: 0 });
  }
  let n = 0;
  const ask = async (action: string, body: object) => { const res = await w.feedDoor(action, { id: `made-up-save-${++n}`, ...body }); return { status: res.status, ...((await res.json()) as Record<string, unknown>) }; };
  const rows = (tab: string) => w.d1.sql(`SELECT row_no, cells FROM sheet_rows WHERE tab = '${tab}' ORDER BY row_no`).map((r) => [r.row_no, JSON.parse(String(r.cells))]);
  return { ...w, ask, rows };
}
const set = (tab: string, row = 2, cells: unknown[] = [1]) => ({ do: 'set', tab, row, first: 1, cells });

describe('the key', () => {
  it('opens this door and no other, and a login doesn\'t open it', async () => {
    const { door, feedDoor, jwt, key } = await start();
    expect((await feedDoor('changes', { mark: '0', tabs: [] })).status).toBe(200);
    expect((await feedDoor('changes', { mark: '0', tabs: [] }, { jwt })).status).toBe(403);
    for (const action of ['overview', 'leads', 'read', 'changes', 'edit', 'lead', 'dropbox']) expect((await door(action, { tab: 'Tracking', mark: '0', to: 'database' }, { jwt: key })).status).toBe(403);
    // Nor what else the site has: Google's sign-in, and reading labels.
    const [auth, bottles] = [await import('../functions/api/auth/[action]'), await import('../functions/api/bottle-read')];
    const env = { ACCESS_TEAM_DOMAIN: 'team.example.com', ACCESS_AUD: 'aud-123', GOOGLE_CLIENT_SECRET: 'x', GOOGLE_CLIENT_ID: 'x', ANTHROPIC_API_KEY: 'x' };
    const request = (as: string) => new Request('https://health.example.com/api', { method: 'POST', headers: { 'x-hd': '1', 'cf-access-jwt-assertion': as }, body: '{}' });
    expect((await auth.onRequestPost({ request: request(key), env, params: { action: 'token' } })).status).toBe(403);
    expect((await auth.onRequestPost({ request: request(jwt), env, params: { action: 'token' } })).status).toBe(401);
    expect((await bottles.onRequestPost({ request: request(key), env })).status).toBe(403);
    expect((await bottles.onRequestPost({ request: request(jwt), env })).status).toBe(400);
  });

  it('has to be one that Cloudflare has checked, for this site', async () => {
    const { feedDoor } = await start();
    const come = async (o: object) => (await feedDoor('changes', { mark: '0', tabs: [] }, o)).status;
    expect(await come({ jwt: null })).toBe(403);
    expect(await come({ jwt: (await accessSetup()).key })).toBe(403);
    expect(await come({ headers: { 'x-hd': '' } })).toBe(403);
    expect(await come({ headers: { origin: 'https://elsewhere.example.com' } })).toBe(403);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * 3_600_000 });
    expect(await come({})).toBe(403);
    vi.useRealTimers();
  });
});

describe('what it can do', () => {
  it('reads and writes the tabs that healthsync fills in, and no others', async () => {
    const { ask, rows, door } = await start();
    const before = rows('Tracking');
    expect(await ask('read', { tab: 'Oura Daily', after: 1, limit: 1 })).toEqual({ status: 200, rows: [[2, [DAY, 80]]], more: true });
    expect((await ask('read', { tab: 'Tracking' })).status).toBe(404);
    expect((await ask('changes', { mark: '0', tabs: ['Oura Daily', 'Tracking'] })).status).toBe(400);
    expect((await ask('edit', { leads: 'sheet', edits: [set('Oura Daily'), set('Tracking')] })).status).toBe(400);
    expect((await ask('edit', { leads: 'sheet', edits: [{ do: 'tab', tab: 'Something else' }] })).status).toBe(400);
    for (const action of ['save', 'lead', 'note', 'overview', 'backup']) expect((await ask(action, { tab: 'Oura Daily', to: 'database' })).status).toBe(404);
    expect([rows('Oura Daily')[1], rows('Tracking')]).toEqual([[2, [DAY, 80]], before]);

    // The app hears of what it saves, as with any other save.
    const { mark } = (await (await door('changes', { mark: '', tabs: [] })).json()) as { mark: string };
    expect(await ask('edit', { leads: 'sheet', edits: [set('Oura Daily', 3, [82]), { do: 'set', tab: 'Oura Daily', row: 4, first: 0, cells: [DAY + 2, 83] }] })).toEqual({ status: 200, added: [] });
    expect(await (await door('changes', { mark, tabs: ['Oura Daily'] })).json()).toMatchObject({ rows: { 'Oura Daily': [[3, [DAY + 1, 82]], [4, [DAY + 2, 83]]] } });
    expect(await ask('changes', { mark, tabs: ['Oura Daily'] })).toMatchObject({ status: 200, leads: 'sheet', more: false, rows: { 'Oura Daily': [[3, [DAY + 1, 82]], [4, [DAY + 2, 83]]] } });
  });

  it('only saves when it knows which of the two leads', async () => {
    const { ask, rows, d1 } = await start();
    const days = [['2026-01-05', 1, 2, 3, 4]];
    expect(await ask('edit', { leads: 'database', edits: [set('Oura Daily')] })).toEqual({ status: 409, error: 'leads', leads: 'sheet' });
    expect((await ask('edit', { edits: [set('Oura Daily')] })).status).toBe(400);
    d1.sql(`INSERT INTO facts VALUES ('leads', 'database')`);
    expect(await ask('edit', { leads: 'sheet', edits: [set('Oura Daily')] })).toEqual({ status: 409, error: 'leads', leads: 'database' });
    expect(await ask('food', { leads: 'sheet', days })).toEqual({ status: 409, error: 'leads', leads: 'database' });
    expect(rows('Oura Daily')[1]).toEqual([2, [DAY, 80]]);
    expect((await ask('edit', { leads: 'database', edits: [set('Oura Daily')] })).status).toBe(200);
    expect((await ask('food', { leads: 'database', days })).status).toBe(200);
    expect(rows('Oura Daily')[1]).toEqual([2, [DAY, 1]]);
  });

  it('stops at the same share of the day as a copy', async () => {
    const { ask, d1 } = await start();
    const status = async () => [(await ask('read', { tab: 'Oura Daily' })).status, (await ask('edit', { leads: 'sheet', edits: [set('Oura Daily')] })).status, (await ask('food', { leads: 'sheet', days: [['2026-01-05', 1, 2, 3, 4]] })).status, (await ask('changes', { mark: '0', tabs: [] })).status];
    d1.sql(`UPDATE usage SET rows_read = 0, rows_written = ${BULK.written}`);
    expect(await status()).toEqual([200, 429, 429, 200]);
    d1.sql(`UPDATE usage SET rows_read = ${BULK.read}, rows_written = 0`);
    expect(await status()).toEqual([429, 200, 200, 200]);
  });
});

describe('a day\'s food in Tracking', () => {
  it('goes in the row of that day, under its own headings, and nothing comes back', async () => {
    const { ask, rows } = await start();
    const days = [['2026-01-05', 1900, 90.25, 80, 100], ['2026-01-06', 2000, 50.5, null, 120], ['2026-01-07', 2100, 60, 70, 110], ['2026-02-01', 1, 1, 1, 1]];
    expect(await ask('food', { leads: 'sheet', days })).toEqual({ status: 200, same: 1, changed: 2, kept: 0, without: ['2026-02-01'] });
    expect(rows('Tracking').slice(2)).toEqual([
      [4, TRACKING[3]], [5, [DAY + 1, 80, '', '', 2000, '', 50.5, 120, 'a secret']], [6, [DAY + 2, '', '', '', 2100, 70, 60, 110]], [7, TRACKING[6]],
    ]);
    expect(await ask('food', { leads: 'sheet', days: days.slice(0, 3) })).toMatchObject({ same: 3, changed: 0 });
  });

  it('can leave the days alone that have some of it', async () => {
    const { ask, rows } = await start();
    expect(await ask('food', { leads: 'sheet', onlyEmpty: true, days: [['2026-01-05', 1, 1, 1, 1], ['2026-01-06', 2000, 50, 60, 120], ['2026-01-07', 5, 5, 5, 5]] })).toEqual({ status: 200, same: 0, changed: 1, kept: 2, without: [] });
    expect(rows('Tracking').slice(2, 5).map((r) => (r[1] as unknown[])[4])).toEqual([1900, 2000, 2100]);
  });

  it('says so when the columns aren\'t there', async () => {
    const tracking = structuredClone(TRACKING);
    tracking[2][5] = 'Fats';
    const { ask } = await start({ Tracking: tracking });
    const days = [['2026-01-05', 1, 2, 3, 4]];
    expect(await ask('food', { leads: 'sheet', days })).toEqual({ status: 400, error: 'bad_request', message: 'Tracking has no column “Fat” under “Food (Cal)”.' });
    expect(await (await start({ 'My Water': [['Date']] })).ask('food', { leads: 'sheet', days })).toMatchObject({ status: 400, message: 'Tracking has no column “Calories” under “Food (Cal)”.' });
  });

  it('takes numbers for days, and nothing else', async () => {
    const { ask } = await start();
    for (const days of [undefined, [], [['2026-01-05', 1, 2, 3]], [['2026-01-05', 1, 2, 3, '4']], [['5 Jan', 1, 2, 3, 4]], [[null, 1, 2, 3, 4]], Array.from({ length: 32 }, () => ['2026-01-05', 1, 2, 3, 4])]) expect((await ask('food', { leads: 'sheet', days })).status).toBe(400);
  });
});

describe('how a run went', () => {
  const run = (more: object = {}) => ({ day: todayIso(), how: 'ok', notes: [], before: { rows: 100, other: 0, examples: [] }, waiting: 0, ...more });
  const example = { tab: 'Oura Daily', cell: 'B2', day: '2026-01-05', column: 'Score', sent: 80, database: 81 };

  it('is kept for the app, with the day since when it was all the same', async () => {
    const { ask, door } = await start();
    const seen = async () => ((await (await door('overview', {})).json()) as { healthsync: FeedNote | null }).healthsync;
    expect(await seen()).toBeNull();
    // Connected, but it hasn't looked yet.
    await ask('run', run({ before: null, how: 'failed', notes: ['No connection'] }));
    expect(await seen()).toMatchObject({ how: 'failed', notes: ['No connection'], before: null, since: null });
    await ask('run', run({ waiting: 3 }));
    expect(await seen()).toMatchObject({ how: 'ok', before: { day: todayIso(), rows: 100, other: 0 }, waiting: 3, since: todayIso() });
    expect(Date.parse((await seen())!.at)).toBeGreaterThan(Date.now() - 5_000);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 });
    const tomorrow = todayIso();
    vi.useRealTimers();
    await ask('run', run({ day: tomorrow, before: null }));
    expect(await seen()).toMatchObject({ day: tomorrow, before: { day: todayIso(), rows: 100, other: 0 }, since: todayIso() });
    await ask('run', run({ before: { rows: 100, other: 1, examples: [example] } }));
    expect(await seen()).toMatchObject({ before: { other: 1, examples: [example] }, since: null });
  });

  it('has to make sense', async () => {
    const { ask } = await start();
    for (const more of [{ day: '2020-01-01' }, { how: 'fine' }, { notes: 'x' }, { notes: [{ a: 1 }] }, { waiting: -1 }, { before: {} }, { before: undefined }, { before: { rows: 1, other: 1, examples: [{ ...example, sent: undefined }] } }]) expect((await ask('run', run(more))).status).toBe(400);
  });
});
