import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeD1 } from './d1';

// The front door to the dashboard's own database, and the copy from the sheet
// through it. Cloudflare Access and Google are faked, D1 is Node's SQLite, and
// all data is made up.

const TEAM = 'team.example.com';
const AUD = 'aud-123';
const SITE = 'https://health.example.com';
const b64url = (b: Uint8Array | string) =>
  btoa(String.fromCharCode(...(typeof b === 'string' ? new TextEncoder().encode(b) : b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function accessSetup(aud = AUD) {
  const pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const head = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
  const body = b64url(JSON.stringify({ aud: [aud], exp: Math.floor(Date.now() / 1000) + 600, iss: `https://${TEAM}`, sub: 'user-1' }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`)));
  return { jwt: `${head}.${body}.${b64url(sig)}`, jwk };
}

type Sheet = Record<string, unknown[][]>;

/** Everything `fetch` reaches: the site's own server (with its database), Access's keys and Google Sheets. */
async function world(sheet: Sheet = {}) {
  const { onRequestPost } = await import('../functions/api/data/[action]');
  const d1 = fakeD1();
  const { jwt, jwk } = await accessSetup();
  const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, HEALTH_DB: d1.db };
  const calls: string[] = [];
  const door = (action: string, body: unknown, o: { jwt?: string | null; headers?: Record<string, string>; env?: object } = {}) => {
    const headers: Record<string, string> = { 'x-hd': '1', origin: SITE, ...(o.jwt === null ? {} : { 'cf-access-jwt-assertion': o.jwt ?? jwt }), ...o.headers };
    return onRequestPost({ request: new Request(`${SITE}/api/data/${action}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env: (o.env ?? env) as typeof env, params: { action } });
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('/api/data/')) {
      calls.push(u.slice('/api/data/'.length));
      return door(u.slice('/api/data/'.length), String(init?.body));
    }
    if (u.endsWith('/cdn-cgi/access/certs')) return Response.json({ keys: [jwk] });
    if (u.includes('/values:batchGet')) {
      const [, name, from, to] = new URL(u).searchParams.get('ranges')!.match(/^'(.*)'!A(\d+):[A-Z]+(\d+)$/)!;
      // Like Google: rows after the last one with something in it are left off.
      const rows = (sheet[name.replace(/''/g, "'")] ?? []).slice(Number(from) - 1, Number(to));
      while (rows.length && !rows[rows.length - 1].length) rows.pop();
      return Response.json({ valueRanges: [{ range: '', values: rows }] });
    }
    if (u.includes('sheets.googleapis.com')) {
      return Response.json({ sheets: Object.entries(sheet).map(([title, rows]) => ({ properties: { title, gridProperties: { rowCount: Math.max(rows.length, 1) + 5, columnCount: 30 } } })) });
    }
    throw new Error(`Unexpected request to ${u}`);
  });
  return { door, d1, calls, env };
}

beforeEach(() => {
  vi.resetModules();
  const kept = new Map<string, string>([['hd.token', JSON.stringify({ value: 't', expiresAt: Date.now() + 3_600_000 })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the front door', () => {
  it('turns away anything without a verified login from the dashboard itself', async () => {
    const { door, d1 } = await world();
    expect((await door('overview', {}, { jwt: null })).status).toBe(403);
    expect((await door('overview', {}, { jwt: (await accessSetup()).jwt })).status).toBe(403); // signed by someone else
    expect((await door('overview', {}, { headers: { 'x-hd': '' } })).status).toBe(403);
    expect((await door('overview', {}, { headers: { origin: 'https://elsewhere.example.com' } })).status).toBe(403);
    // Turned away before the database is touched.
    expect(d1.sql(`SELECT name FROM sqlite_master`)).toEqual([]);
  });

  it('says when it is not set up: no database, or no Access settings to check a login with', async () => {
    const { door, env } = await world();
    expect((await door('overview', {}, { env: { ...env, HEALTH_DB: undefined } })).status).toBe(501);
    expect((await door('overview', {}, { env: { ...env, ACCESS_AUD: '' } })).status).toBe(501);
  });

  it('refuses rows that are not plain cells', async () => {
    const { door } = await world();
    const save = async (rows: unknown, gone?: unknown) => (await door('save', { tab: 'Log', rows, gone })).status;
    expect(await save([[1, null, ['a']]])).toBe(200);
    for (const bad of ['x', [], [[0, null, ['a']]], [[1.5, null, ['a']]], [[1, '1 Jan', ['a']]], [[1, null, []]], [[1, null, [{ a: 1 }]]], [[1, null, [null]]], [[1, null]]]) expect(await save(bad)).toBe(400);
    expect(await save([], ['1; DROP TABLE tabs'])).toBe(400);
    expect((await door('save', '{nope')).status).toBe(400);
    expect((await door('save', { rows: [[1, null, ['a']]] })).status).toBe(404);
    expect((await door('drop', { tab: 'Log' })).status).toBe(404);
  });

  it('writes only the rows that changed', async () => {
    const { door, d1 } = await world();
    const save = async (body: object) => ((await (await door('save', { tab: 'Log', ...body })).json()) as { usage: { written: number } }).usage.written;
    // Three rows and the count itself.
    expect(await save({ rows: [[1, null, ['Date', 'Kg']], [2, '2026-01-05', [46027, 80.1]], [3, null, ["it's", true, '', 'é “x”']]] })).toBe(4);
    expect(d1.sql('SELECT cells FROM sheet_rows WHERE row_no = 3')).toEqual([{ cells: '["it\'s",true,"","é “x”"]' }]);
    // One the same, one changed, one removed, one that was never there.
    expect(await save({ rows: [[1, null, ['Date', 'Kg']], [2, '2026-01-05', [46027, 79.9]]], gone: [3, 99] })).toBe(4 + 3);
    expect(d1.sql('SELECT row_no, day, cells FROM sheet_rows')).toEqual([{ row_no: 1, day: null, cells: '["Date","Kg"]' }, { row_no: 2, day: '2026-01-05', cells: '[46027,79.9]' }]);
  });

  it('stops reading and saving at its share of the day, whatever the app asks', async () => {
    const { door, d1 } = await world();
    await door('save', { tab: 'Log', rows: [[1, null, ['a']]] });
    const { BULK } = await import('../server/limits');
    const status = async () => [(await door('read', { tab: 'Log' })).status, (await door('save', { tab: 'Log', rows: [[1, null, ['b']]] })).status, (await door('overview', {})).status];
    d1.sql(`UPDATE usage SET rows_read = 0, rows_written = ${BULK.written}`);
    expect(await status()).toEqual([200, 429, 200]);
    d1.sql(`UPDATE usage SET rows_read = ${BULK.read}, rows_written = 0`);
    expect(await status()).toEqual([429, 200, 200]);
    // Yesterday's use doesn't count.
    d1.sql(`UPDATE usage SET day = '2026-01-01', rows_written = ${BULK.written}`);
    expect(await status()).toEqual([200, 200, 200]);
  });

  it('still answers an app that has not updated yet', async () => {
    // The first version read only `usage`, and left counting a tab's rows to the server.
    const { door } = await world();
    await door('save', { tab: 'Log', rows: [[1, null, ['a']], [2, null, ['b']]] });
    expect(await (await door('note', { tab: 'Log', position: 0, copied: true, differences: 0 })).json()).toMatchObject({ tab: { name: 'Log', rows: 2, differences: 0 } });
    expect(await (await door('overview', {})).json()).toMatchObject({ usage: { read: 3, written: 5 } });
  });

  it('finds saved rows by their number instead of going through the whole tab', async () => {
    // Going through the tab for every sent row would use up the free plan's reads in one copy.
    const { door, d1 } = await world();
    await door('save', { tab: 'Log', rows: [[1, null, ['a']]] });
    await door('save', { tab: 'Log', rows: [[1, null, ['b']]], gone: [2] });
    await door('read', { tab: 'Log', after: 1, limit: 10 });
    const lookups = [...d1.plans].filter((p) => /\b(r|sheet_rows)\b/.test(p));
    expect(lookups.length).toBeGreaterThan(1);
    for (const p of lookups) expect(p).toMatch(/^SEARCH (r|sheet_rows) USING PRIMARY KEY \(tab=\? AND row_no[=>]\?\)$/);
  });

  it('says plainly when the daily allowance is used up, and can still be read', async () => {
    const { door, d1 } = await world();
    await door('save', { tab: 'Log', rows: [[1, null, ['a']]] });
    d1.fail("Your account has exceeded D1's free tier daily row write limit. Upgrade to a paid plan or wait until midnight UTC.");
    const res = await door('save', { tab: 'Log', rows: [[1, null, ['b']]] });
    expect([res.status, await res.json()]).toEqual([429, { error: 'allowance' }]);
    expect(await (await door('read', { tab: 'Log' })).json()).toEqual({ rows: [[1, ['a']]], more: false });
    expect((await door('overview', {})).status).toBe(200);
  });
});

describe('copying the sheet', () => {
  const sheet = (): Sheet => ({
    // A heading block, a blank row in the middle, numbers with awkward decimals, text that looks like a number.
    Tracking: [['Body', '', 'Notes'], ['Date', 'Kg'], [], [46027, 0.1 + 0.2, 'It’s "fine"\nreally', '', ''], [46028, 1e-7, '007', true, '#N/A'], [46029, '', '', '']],
    'Oura Daily': [['day', 'score'], ...Array.from({ length: 1200 }, (_, i) => [`2023-01-${String((i % 28) + 1).padStart(2, '0')}`, i])],
    'It\'s mine': [['only']],
    Empty: [],
    _sync_test: [['skip me']],
  });

  it('copies every tab, then finds every cell the same', async () => {
    const s = sheet();
    const { d1 } = await world(s);
    const { run, readOverview } = await import('../src/data/database');
    const done = await run('sheet-1', { copy: true });
    expect(done.map((r) => [r.name, r.rows, r.sent, r.differences])).toEqual([['Tracking', 5, 5, 0], ['Oura Daily', 1201, 1201, 0], ["It's mine", 1, 1, 0], ['Empty', 0, 0, 0]]);
    expect(d1.sql(`SELECT row_no, day FROM sheet_rows WHERE tab = 'Tracking'`)).toEqual([{ row_no: 1, day: null }, { row_no: 2, day: null }, { row_no: 4, day: '2026-01-05' }, { row_no: 5, day: '2026-01-06' }, { row_no: 6, day: '2026-01-07' }]);
    const o = await readOverview();
    expect(o.tabs.map((t) => [t.name, t.rows, t.differences])).toEqual([['Tracking', 5, 0], ['Oura Daily', 1201, 0], ["It's mine", 1, 0], ['Empty', 0, 0]]);
    expect(o.tabs[0].copiedAt).toBeTruthy();
    // One write for each row, plus a little counting.
    expect(o.usage.written).toBeGreaterThan(1207);
    expect(o.usage.written).toBeLessThan(1260);
    expect(o.days).toEqual([{ day: new Date().toISOString().slice(0, 10), ...o.usage }]);
  });

  it('reads each row once in a check, and after a small copy only from the first change down', async () => {
    const s = sheet();
    const { d1 } = await world(s);
    const { run, readOverview } = await import('../src/data/database');
    await run('sheet-1', { copy: true });
    const reads = async (copy: boolean) => {
      d1.sql('DELETE FROM usage');
      const done = await run('sheet-1', { copy });
      expect(done.every((r) => !r.differences)).toBe(true);
      return (await readOverview()).usage.read;
    };
    const rows = 5 + 1201 + 1;
    const check = await reads(false);
    expect(check).toBeGreaterThanOrEqual(rows);
    expect(check).toBeLessThan(rows + 40);
    s['Oura Daily'][1190][1] = 5; // the 11th row from the end
    expect(await reads(true)).toBeLessThan(check + 20);
    expect(d1.sql(`SELECT cells FROM sheet_rows WHERE tab = 'Oura Daily' AND row_no = 1191`)[0].cells).toContain(',5]');
  });

  it('sends only what changed the next time, and a check alone changes nothing', async () => {
    const s = sheet();
    const { calls } = await world(s);
    const { run } = await import('../src/data/database');
    await run('sheet-1', { copy: true });
    s.Tracking[3][1] = 81.5;
    s.Tracking[4] = [];
    s['Oura Daily'].push(['2026-01-08', 77]);
    calls.length = 0;
    const checked = await run('sheet-1', { copy: false });
    expect(calls).not.toContain('save');
    expect(checked[0]).toMatchObject({ name: 'Tracking', sent: 0, differences: 2 });
    expect(checked[0].cells[0]).toEqual({ cell: 'B4', sheet: 81.5, database: 0.1 + 0.2 });
    expect(checked[1].cells).toEqual([{ cell: 'A1202', sheet: '2026-01-08', database: '' }, { cell: 'B1202', sheet: 77, database: '' }]);
    const again = await run('sheet-1', { copy: true });
    expect(again.map((r) => [r.sent, r.differences])).toEqual([[2, 0], [1, 0], [0, 0], [0, 0]]);
  });

  it('leaves the copy alone when a tab comes back empty', async () => {
    const s = sheet();
    const { d1 } = await world(s);
    const { run } = await import('../src/data/database');
    await run('sheet-1', { copy: true });
    s['Oura Daily'] = [];
    const [, oura] = await run('sheet-1', { copy: true });
    expect(oura).toMatchObject({ empty: true, sent: 0, differences: 1201 });
    expect(d1.sql(`SELECT COUNT(*) AS n FROM sheet_rows WHERE tab = 'Oura Daily'`)).toEqual([{ n: 1201 }]);
  });

  it('keeps the copy of a tab that was renamed, and says the sheet no longer has it', async () => {
    const s = sheet();
    const { d1 } = await world(s);
    const { run, readOverview } = await import('../src/data/database');
    await run('sheet-1', { copy: true });
    s['Oura days'] = s['Oura Daily'];
    delete s['Oura Daily'];
    const done = await run('sheet-1', { copy: true });
    expect(done.map((r) => [r.name, r.differences, !!r.missing])).toEqual([['Tracking', 0, false], ["It's mine", 0, false], ['Empty', 0, false], ['Oura days', 0, false], ['Oura Daily', 1201, true]]);
    expect(d1.sql(`SELECT COUNT(*) AS n FROM sheet_rows WHERE tab LIKE 'Oura%'`)).toEqual([{ n: 2402 }]);
    expect((await readOverview()).tabs.map((t) => [t.name, t.differences]).at(-1)).toEqual(['Oura Daily', 1201]);
  });

  it('stops at its share of the daily allowance and carries on from there', async () => {
    const s = sheet();
    const { d1 } = await world(s);
    const { run, readOverview, stillToCopy, AllowanceUsed } = await import('../src/data/database');
    const { BULK } = await import('../server/limits');
    await readOverview(); // makes the tables
    const today = new Date().toISOString().slice(0, 10);
    d1.sql(`INSERT INTO usage VALUES ('${today}', 0, ${BULK.written - 100})`);
    await expect(run('sheet-1', { copy: true })).rejects.toBeInstanceOf(AllowanceUsed);
    expect(d1.sql('SELECT tab, COUNT(*) AS n FROM sheet_rows GROUP BY tab')).toEqual([{ tab: 'Oura Daily', n: 500 }, { tab: 'Tracking', n: 5 }]);
    // The tabs it didn't finish are named, also the one it was half way through.
    expect(await stillToCopy('sheet-1', (await readOverview()).tabs)).toEqual(['Oura Daily', "It's mine", 'Empty']);
    d1.sql('DELETE FROM usage'); // the next day
    const done = await run('sheet-1', { copy: true });
    expect(done.map((r) => [r.sent, r.differences])).toEqual([[0, 0], [701, 0], [1, 0], [0, 0]]);
    expect(await stillToCopy('sheet-1', (await readOverview()).tabs)).toEqual([]);
  });
});

describe('when the server says no', () => {
  const answers = (res: () => Response | object) => vi.stubGlobal('fetch', async () => res());
  it('tells a missing database, an ended login and a refusal apart', async () => {
    await world();
    const { readOverview, NotSetUp, LoginEnded } = await import('../src/data/database');
    answers(() => Response.json({ error: 'not_set_up' }, { status: 501 }));
    await expect(readOverview()).rejects.toBeInstanceOf(NotSetUp);
    // Local development: the app's own page comes back instead of an answer.
    answers(() => new Response('<!doctype html>'));
    await expect(readOverview()).rejects.toBeInstanceOf(NotSetUp);
    // What a browser gives for Access's redirect to its login page.
    answers(() => ({ status: 0, ok: false, type: 'opaqueredirect', text: async () => '' }));
    await expect(readOverview()).rejects.toBeInstanceOf(LoginEnded);
    answers(() => Response.json({ error: 'access' }, { status: 403 }));
    await expect(readOverview()).rejects.toThrow('(403)');
  });

  it('does not take an answer lost half way for a missing database', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await world();
    const { readOverview, NotSetUp } = await import('../src/data/database');
    answers(() => ({ status: 200, ok: true, type: 'basic', text: async () => { throw new TypeError('network error'); } }));
    const got = readOverview().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await got).not.toBeInstanceOf(NotSetUp);
    expect(String(await got)).toContain("Can't reach the database");
  });

  it('tries passing problems again before giving up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await world();
    const { readOverview } = await import('../src/data/database');
    let n = 0;
    answers(() => (++n < 3 ? new Response('busy', { status: 503 }) : Response.json({ tabs: [], usage: { read: 0, written: 0 }, days: [], bytes: 0 })));
    const got = readOverview();
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await got).tabs).toEqual([]);
    expect(n).toBe(3);
  });
});

describe('the warning on the Status page', () => {
  const now = new Date('2026-12-23T20:00:00Z');
  const day = (back: number, read: number, written: number) => ({ day: new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10), read, written });
  const row = async (days: ReturnType<typeof day>[], bytes = 25e6) => (await import('../src/calc/status')).databaseRows({ days, bytes }, now, '1:00 pm');

  it('is not set off by one or two big copies', async () => {
    const [allowance, size] = await row([day(1, 300_000, 80_100), day(2, 200_000, 15_000), day(3, 90_000, 900)]);
    expect(allowance).toMatchObject({ level: 'ok', value: 'Fine', sub: 'usually 0% a day, busiest 80% this week' });
    expect(size).toMatchObject({ level: 'ok', value: '5%', sub: '25.0 MB' });
  });

  it('speaks up when everyday use grows, by reads or by writes', async () => {
    const week = (read: number, written: number) => Array.from({ length: 7 }, (_, i) => day(i, read, written));
    expect((await row(week(350_000, 1_000)))[0]).toMatchObject({ level: 'ok', sub: 'usually 7% a day, busiest 7% this week' });
    expect((await row(week(1_600_000, 1_000)))[0]).toMatchObject({ level: 'due', value: 'Going up' });
    expect((await row(week(1_000, 55_000)))[0]).toMatchObject({ level: 'late', value: 'Too high' });
    expect((await row([], 300e6))[1]).toMatchObject({ level: 'due', value: '60%' });
    expect((await row([], 450e6))[1].level).toBe('late');
  });

  it('says when copies wait for the next day, and when the whole account does', async () => {
    expect((await row([day(0, 0, 80_050)]))[0]).toMatchObject({ level: 'info', value: 'Copies wait until 1:00 pm' });
    const { databaseRows } = await import('../src/calc/status');
    expect(databaseRows('used up', now, '1:00 pm')).toMatchObject([{ level: 'late', value: 'Used up', sub: 'until 1:00 pm' }]);
  });
});

describe('small parts', () => {
  it('starts the allowance again at the next midnight UTC', async () => {
    const { allowanceResets } = await import('../src/data/database');
    expect(allowanceResets(new Date('2026-12-31T23:59:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('splits rows into requests by size as well as number', async () => {
    const { batches } = await import('../src/data/database');
    const rows = new Map(Array.from({ length: 1100 }, (_, i) => [i + 1, [i < 3 ? 'x'.repeat(120_000) : i]] as [number, (string | number)[]]));
    const out = batches(rows, [...rows.keys()]);
    expect(out.map((b) => b.length)).toEqual([1, 1, 1, 500, 500, 97]);
    expect(out.flat().map((r) => r[0])).toEqual([...rows.keys()]);
    expect(batches(rows, [])).toEqual([]);
  });
});
