import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { Side, Tabs } from './twice';
import { startSide } from './twice';

// The app with the dashboard's own database in the lead: what it works out,
// what it does when something goes wrong, and how the two change places. That
// every way of saving comes out as with a sheet is in ownSheet.test.ts.
// All data is made up.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

let today: string;
const day = (back: number) => addDays(today, -back);
const serial = (back: number) => isoToSerial(day(back));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 12, 10, 0) });
  today = todayIso();
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile', maxTouchPoints: 5 });
  vi.stubGlobal('__BUILD_TIME__', '2026-01-01T00:00:00.000Z');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Six days with a weight that the journey began with, and three days to come. */
const madeUp = (): Tabs => ({
  Tracking: [
    ['', 'Measures', '', '', 'Fasting', '', '', 'Vits'],
    ['Date', 'Weight (Kg)', 'Chg', 'Kg FCST', 'Fast start', 'Fast end', 'Fast hours', 'Iron'],
    [], [], [],
    ...[6, 5, 4, 3, 2, 1, 0, -1, -2].map((back) => [serial(back), back > 0 ? 81 - (6 - back) : '', '', '', back > 0 ? 0.8 : '', back > 0 ? 0.5 : '', '', '']),
  ],
  Settings: [['key', 'value'], ['journey_start', serial(5)]],
  Pantry: [['Food', 'Left'], ['Rice', 3], ['Oats', 1]],
});
const start = (more: Tabs = {}, leads: Side['leads'] = 'database') => startSide(leads, { ...madeUp(), ...more }, idb);
const entry = (back: number, fields: Record<string, string>) => ({ date: day(back), fields, exercises: {}, supps: {} });
/** A column of Tracking from the first day on, as it's stored. */
const column = (s: Side, i: number) => s.tabs().Tracking.slice(5).map((r) => r[i] ?? '');

describe('what the sheet used to work out', () => {
  it('is filled in at the next refresh, and saved', async () => {
    const s = await start();
    const shown = (await s.model()).snapshot.tracking.slice(5);
    const want = ['', -1, -1, -1, -1, -1, '', '', ''];
    expect([shown.map((r) => r[2] ?? ''), column(s, 2)]).toEqual([want, want]);
    // Eighty to start from, then a kilo less each day. The days to come go on like that.
    expect(column(s, 3)).toEqual([81, 80, 79, 78, 77, 76, 75, 74, 73].map((v) => expect.closeTo(v, 6)));
    expect(column(s, 6)).toEqual([16.8, 16.8, 16.8, 16.8, 16.8, 16.8, '', '', '']);
    // Nothing is left to do, so the next refresh is one question.
    s.calls.length = 0;
    await s.model();
    expect(s.calls).toEqual(['changes']);
  });

  it('follows what you change', async () => {
    const s = await start();
    await s.store.saveEntry('x', await s.model(), entry(0, { weight: '74', fastEnd: '13:00' }));
    await s.store.saveEntry('x', await s.model(), entry(1, { fastEnd: '10:00' }));
    await s.model();
    expect(column(s, 2)).toEqual(['', -1, -1, -1, -1, -1, -2, '', '']);
    expect(column(s, 3).slice(-3)).toEqual([75, expect.closeTo(74 - 7 / 6, 6), expect.closeTo(74 - 14 / 6, 6)]);
    expect(column(s, 6).slice(4)).toEqual([16.8, 14.8, '', '', '']);
  });

  it('leaves the cells you changed by hand, and goes by what they say', async () => {
    const s = await start({ _app: [['sums', 1], ['by hand', 'Tracking', 2, '9-10']] });
    s.sql(`UPDATE sheet_rows SET cells = json_set(cells, '$[2]', 0.5) WHERE tab = 'Tracking' AND row_no = 9`);
    await s.model();
    expect(column(s, 2)).toEqual(['', -1, -1, 0.5, '', -1, '', '', '']);
    // The average of the four that are left.
    expect(column(s, 3).slice(6)).toEqual([76 - 2.5 / 4, 76 - 5 / 4, 76 - 7.5 / 4].map((v) => expect.closeTo(v, 6)));
  });

  it('is left alone by an app that has older rules', async () => {
    const s = await start({ _app: [['sums', 2]] });
    const shown = (await s.model()).snapshot.tracking.slice(5);
    expect([shown.map((r) => r[2] ?? ''), column(s, 2)]).toEqual([Array(9).fill(''), Array(9).fill('')]);
    expect(s.calls).not.toContain('edit');
  });

  it('says so when its rules are newer', async () => {
    const s = await start({ _app: [['sums', 0]] });
    await s.model();
    expect(s.tabs()._app).toEqual([['sums', 1]]);
  });

  it('is shown when it can\'t be saved just now, and saved later', async () => {
    const s = await start();
    s.fail('Exceeded daily row write limit');
    expect((await s.model()).snapshot.tracking[6][2]).toBe(-1);
    expect(column(s, 2)[1]).toBe('');
    // Opened again: what's kept is as the database has it.
    expect((idb.get('hd.snapshot') as { tracking: unknown[][] }).tracking[6][2] ?? '').toBe('');
    s.fail(null);
    await s.model();
    expect(column(s, 2)[1]).toBe(-1);
  });
});

describe('when something goes wrong', () => {
  /** Lets one request reach the server, but not its answer back. */
  const loseAnswer = (action: string) => {
    const real = globalThis.fetch;
    let lost = false;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const res = await real(url, init);
      if (lost || !String(url).endsWith(action)) return res;
      lost = true;
      throw new TypeError('Failed to fetch');
    });
  };
  const add = (name: string) => [[name, 1]];

  it('keeps what you enter on the device while there is no connection', async () => {
    const s = await start();
    const m = await s.model();
    s.google.down = true;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'], now: new Date(2026, 2, 12, 10, 0) });
    const saving = s.store.saveEntry('x', m, entry(0, { weight: '74' }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await saving).queued).toBe(true);
    s.google.down = false;
    expect(await s.store.flushOutbox('x', await s.model())).toBe(1);
    expect(column(s, 1)[6]).toBe(74);
  });

  it('adds a row once when the answer got lost', async () => {
    const s = await start();
    loseAnswer('edit');
    expect(await s.source.append('x', "'Pantry'!A:B", add('Beans'))).toBe("'Pantry'!A4:B4");
    expect([s.calls.filter((c) => c === 'edit').length, s.tabs().Pantry.slice(3)]).toEqual([2, [['Beans', 1]]]);
  });

  it('says when the day\'s allowance is used up, and keeps what you entered', async () => {
    const s = await start();
    const m = await s.model();
    s.fail('Exceeded daily row write limit');
    await expect(s.source.append('x', "'Pantry'!A:B", add('Beans'))).rejects.toThrow(/Today's free allowance is used up\. It starts again at .*\d/);
    expect((await s.store.saveEntry('x', m, entry(0, { weight: '74' }))).queued).toBe(true);
    expect((await s.store.pendingEntries()).map((e) => e.fields.weight)).toEqual(['74']);
    // Reading goes on.
    expect((await s.model()).snapshot.tracking).toHaveLength(14);
  });

  it('asks for the dashboard\'s own login when that has run out, and not for Google\'s', async () => {
    const s = await start();
    await s.model();
    expect([s.source.isSignedIn(), s.source.staysSignedIn(), await s.source.quietSignIn()]).toEqual([true, true, 'ok']);
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async () => ({ status: 0, type: 'opaqueredirect', ok: false, text: async () => '' }));
    await expect(s.model()).rejects.toThrow('Your dashboard login has run out.');
    expect([s.source.isSignedIn(), await s.source.quietSignIn()]).toEqual([false, 'needed']);
    vi.stubGlobal('fetch', real);
    expect([await s.source.quietSignIn(), s.source.isSignedIn()]).toEqual(['ok', true]);
  });

  it('says it in words when something can\'t be saved', async () => {
    const s = await start();
    await expect(s.source.append('x', "'Cellar'!A:B", add('Beans'))).rejects.toMatchObject({ status: 400, message: expect.stringContaining('There is no tab “Cellar”.') });
    await expect(s.source.batchGet('x', ["'Cellar'!A:B"])).rejects.toMatchObject({ status: 400, message: expect.stringContaining('Unable to parse range') });
  });
});

describe('a lot at once', () => {
  it('goes in parts, each all or nothing', async () => {
    const s = await start();
    const rows = Array.from({ length: 1200 }, (_, i) => [`Food ${i}`, i]);
    expect(await s.source.append('x', "'Pantry'!A:B", rows)).toBe("'Pantry'!A4:B1203");
    expect([s.calls.filter((c) => c === 'edit').length, s.tabs().Pantry.slice(3)]).toEqual([3, rows]);
    // Written again with a few changed: only those are sent.
    s.calls.length = 0;
    const changed = rows.map(([name, n]) => [name, Number(n) % 100 ? n : -1]);
    await s.source.batchUpdateValues('x', [{ range: "'Pantry'!A4", values: changed }]);
    expect(s.tabs().Pantry.slice(3)).toEqual(changed);
    expect([s.calls.filter((c) => c === 'edit').length, (s.sql(`SELECT rows FROM log ORDER BY no DESC LIMIT 1`)[0].rows as string).split(',').length]).toEqual([1, 12]);
  });
});

describe('how columns show what is in them', () => {
  it('is noted with the first date, time or share that a column gets', async () => {
    const s = await start();
    const m = await s.model();
    await s.store.saveFastOp('x', m, { kind: 'start', start: serial(1) + 0.8, target: 16 });
    await s.store.addExLog('x', m, [{ date: today, exercise: 'lunges', amount: 20, kg: 5, unit: 'reps' }]);
    expect(s.tabs()._app).toEqual([['column', 'Fasts', 0, 'DATE_TIME'], ['column', 'Exercise log', 0, 'DATE']]);
    // As a time in a cell among numbers of other kinds: that says nothing about the column.
    await s.store.saveSettings('x', await s.model(), { 'goal.new': '08:30' });
    await s.store.saveFastOp('x', await s.model(), { kind: 'end', start: serial(1) + 0.8, end: serial(0) + 0.5, brokeWith: 'Food', note: '', target: null });
    expect(s.tabs()._app).toEqual([['column', 'Fasts', 0, 'DATE_TIME'], ['column', 'Exercise log', 0, 'DATE'], ['column', 'Fasts', 1, 'DATE_TIME']]);
    const [[cell]] = (await s.source.ownCells('x', ["'Fasts'!A2:A2"]))[0];
    expect(cell).toEqual({ v: serial(1) + 0.8, format: 'DATE_TIME' });
  });
});

describe('reading', () => {
  const food = (from: number, days: number): unknown[][] => [['Date', 'Meal', 'Food', 'kcal'], ...Array.from({ length: days }, (_, i) => [serial(from - i), 'Lunch', `Soup ${i}`, 200])];

  it('leaves out food from before the days asked for', async () => {
    const s = await start({ 'FatSecret Entries': food(40, 40) });
    const got = await s.store.fetchEntries('x', 'FatSecret Entries', day(3));
    expect(got.entries.map((e) => [e.date, e.kcal])).toEqual([[day(3), 200], [day(2), 200], [day(1), 200]]);
  });

  it('skips a refresh that nobody asked for when nothing has changed', async () => {
    const s = await start();
    const { snapshot } = await s.model();
    expect(await s.store.sheetUnchanged('x', snapshot)).toBe(true);
    await s.source.append('x', "'Pantry'!A:B", [['Beans', 1]]);
    expect(await s.store.sheetUnchanged('x', snapshot)).toBe(false);
  });

  it('starts with what the daily check had read, when the database has just taken over', async () => {
    const s = await start({}, 'sheet');
    await (await import('./twice')).fillDatabase(s.door, madeUp());
    const { readOwn } = await import('../src/data/ownRead');
    await readOwn(undefined, async (own) => void idb.set('hd.own', own));
    await s.model();
    s.sql(`INSERT INTO facts VALUES ('leads', 'database')`);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await expect(s.model()).rejects.toThrow('Your own database has taken over');
    s.calls.length = 0;
    const { snapshot } = await s.model();
    expect(s.calls).toEqual(['changes', 'edit', 'changes']);
    expect([!!snapshot.own, idb.has('hd.own'), (idb.get('hd.snapshot') as { own?: object }).own]).toEqual([true, false, expect.anything()]);
  });

  it('never opens with only some of the tabs, when the first time was cut short', async () => {
    const s = await start({ 'Life events': Array.from({ length: 16_000 }, (_, i) => ['Note', i]), Labs: Array.from({ length: 30_000 }, (_, i) => ['Iron', i]) });
    const real = globalThis.fetch;
    let reads = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/read') && ++reads > 22) return new Response('{"error":"bad_request","message":"Cut short."}', { status: 400 });
      return real(url, init);
    });
    await expect(s.model()).rejects.toThrow('Cut short.');
    expect([idb.has('hd.snapshot'), idb.has('hd.own')]).toEqual([false, true]);
    vi.stubGlobal('fetch', real);
    expect((await s.model()).snapshot.tracking).toHaveLength(14);
    expect([idb.has('hd.snapshot'), idb.has('hd.own')]).toEqual([true, false]);
  });
});

describe('changing places', () => {
  const lead = (s: Side, who: Side['leads']) => s.door('lead', { to: who });

  it('a device that worked with the sheet hears it at a refresh', async () => {
    const s = await start({}, 'sheet');
    await (await import('./twice')).fillDatabase(s.door, { ...madeUp(), Pantry: [['Food', 'Left'], ['Only here', 1]] });
    expect((await s.source.batchGet('x', ["'Pantry'!A:B"]))[0].values).toHaveLength(3);
    await s.model();
    await lead(s, 'database');
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await expect(s.model()).rejects.toThrow('Your own database has taken over from the sheet.');
    await s.model();
    expect((await s.source.batchGet('x', ["'Pantry'!A:B"]))[0].values).toEqual([['Food', 'Left'], ['Only here', 1]]);
    expect(localStorage.getItem('hd.leads')).toBe('database');
  });

  it('nothing goes to the sheet any more, also when the app stayed open', async () => {
    const s = await start({}, 'sheet');
    await (await import('./twice')).fillDatabase(s.door, madeUp());
    const m = await s.model();
    await lead(s, 'database');
    vi.setSystemTime(Date.now() + 11 * 60_000);
    const before = s.tabs();
    await expect(s.store.saveEntry('x', m, entry(0, { weight: '74' }))).rejects.toThrow('Do this once more.');
    expect(s.tabs()).toEqual(before);
    await s.store.saveEntry('x', await s.model(), entry(0, { weight: '74' }));
    expect(s.tabs()).toEqual(before);
    expect(JSON.parse(String(s.sql(`SELECT cells FROM sheet_rows WHERE tab = 'Tracking' AND row_no = 12`)[0].cells))[1]).toBe(74);
  });

  it('a device hears it also when it can\'t get at Google any more', async () => {
    const s = await start({}, 'sheet');
    await (await import('./twice')).fillDatabase(s.door, madeUp());
    await lead(s, 'database');
    const site = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (String(url).includes('google')) throw new TypeError('Failed to fetch'); return site(url, init); });
    await expect(s.model()).rejects.toThrow('Your own database has taken over from the sheet.');
    expect((await s.model()).byDate.get(day(1))?.f.weight).toBe(76);
  });

  it('a device whose sign-in to Google has run out doesn\'t need one any more', async () => {
    const s = await start({}, 'sheet');
    (await import('../src/google/auth')).dropToken();
    expect([await s.source.quietSignIn(), s.source.isSignedIn()]).toEqual(['needed', false]);
    await lead(s, 'database');
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect([await s.source.quietSignIn(), s.source.isSignedIn()]).toEqual(['ok', true]);
  });

  it('a new device gets everything from the database, once that leads', async () => {
    const s = await start({}, 'sheet');
    await s.door('note', { tab: 'Tracking', position: 0, rows: 0, copied: true, differences: 0, sheet: 'made-up-sheet' });
    expect([await s.source.sheetOfOwn(), localStorage.getItem('hd.leads')]).toEqual([undefined, null]);
    await lead(s, 'database');
    expect([await s.source.sheetOfOwn(), localStorage.getItem('hd.leads')]).toEqual(['made-up-sheet', 'database']);
  });

  it('goes back to the sheet when that\'s what you chose', async () => {
    const s = await start();
    const m = await s.model();
    // Not while there's something that the sheet hasn't got.
    expect(await (await lead(s, 'sheet')).json()).toEqual({ done: false });
    expect(await s.keep()).toBe('ok');
    expect(await (await lead(s, 'sheet')).json()).toEqual({ done: true });
    await expect(s.store.saveEntry('x', m, entry(0, { weight: '74' }))).rejects.toThrow('Your sheet is the one that counts again.');
    expect(localStorage.getItem('hd.leads')).toBe('sheet');
    s.google.tabs.Tracking[10][1] = 71;
    expect((await s.model()).byDate.get(day(1))?.f.weight).toBe(71);
  });

  it('carries on with the sheet when it can\'t ask, or when there\'s no database', async () => {
    const s = await start({}, 'sheet');
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (String(url).startsWith('/api/')) throw new TypeError('Failed to fetch'); return real(url, init); });
    await s.source.append('x', "'Pantry'!A:B", [['Beans', 1]]);
    let asked = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (String(url).startsWith('/api/')) { asked++; return new Response('Not found', { status: 404 }); } return real(url, init); });
    for (let i = 1; i <= 3; i++) {
      vi.setSystemTime(Date.now() + 15 * 60_000);
      await s.source.append('x', "'Pantry'!A:B", [['Beans', i]]);
    }
    expect([asked, s.tabs().Pantry.length]).toEqual([1, 7]);
  });
});
