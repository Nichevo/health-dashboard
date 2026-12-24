import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Overview } from '../server/overview';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import { tabCopies } from '../src/data/snapshot';
import type { Side, Tabs } from './twice';
import { ID, startSide } from './twice';

// The switch from a made-up Google sheet to the dashboard's own database, and
// the way back.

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

const DAYS = 10;
/** Ten days in Tracking, the last one today. Formulas do its last days, changes in weight, fast hours and target, and tidy the meals. */
const madeUp = (): Tabs => ({
  Tracking: [['Date', 'Weight (Kg)', 'Chg', 'Lost so far', 'Fast start', 'Fast end', 'Fast hours', 'Meal', 'Kg Target'], ...Array.from({ length: DAYS }, (_, i): unknown[] => {
    const n = i + 2;
    return [
      i > 6 ? { v: serial(DAYS - 1 - i), f: `=A${n - 1}+1` } : serial(DAYS - 1 - i), 90 - i / 2,
      i ? { v: -0.5, f: `=IF(B${n}<>"",B${n}-B${n - 1},"")` } : '',
      i ? { v: -i / 2, f: `=IF(B${n}<>"",B${n}-$B$2,"")` } : '',
      0.75, 0.5, i ? { v: 18 } : { v: 18, f: '=ARRAYFORMULA(ROUND(MOD(F2:F-E2:E,1)*24,2))' }, i % 2 ? '' : 'Toasts',
      i ? { v: 90 - i / 10, f: `=I${n - 1}-0.1` } : 90,
    ];
  })],
  Settings: [['key', 'value', 'note'], ['journey_start', day(DAYS - 2)]],
  Tests: [['id']],
  'My Water': [['Date', 'Time', 'Drink', 'Volume (ml)', 'Water balance (ml)'], [serial(1), 0.5, 'Water', 300, 300]],
  'Food scores': [
    ['Setting', 'Histamine', 'FODMAP', 'Lactose', '', 'Date', 'Histamine', 'Hist low', 'Hist high', 'FODMAP', 'FODMAP low', 'FODMAP high', 'Lactose', 'Date (Tracking)', 'Meal note, tidied', 'Notes raw hist', 'Notes raw FODMAP', 'Notes raw lactose'],
    ...Array.from({ length: DAYS }, (_, i): unknown[] => {
      const foods = [['Keyword', 'Histamine pts', 'FODMAP pts', 'Lactose pts'], ['toast$', 2, 1, 0]][i] ?? ['', '', '', ''];
      const note = i % 2 ? [{ v: '' }, { v: '' }, { v: '' }, { v: '' }] : [{ v: 'toast' }, { v: 2 }, { v: 1 }, { v: 0 }];
      return [...foods, ...Array(9).fill(''), i ? { v: serial(DAYS - 1 - i) } : { v: serial(DAYS - 1), f: '=ARRAYFORMULA(LET(t,REGEXREPLACE(LOWER(Tracking!H2:H),"toasts","toast"),HSTACK(Tracking!A2:A,t)))' }, ...note];
    }),
  ],
  Pantry: [['Food', 'Left', 'Bought'], ['Rice', 3, serial(9)], ['Oats', 1, serial(3)], ['Beans', 4, serial(1)]],
});
/** How the columns show their numbers. */
const FORMATS = { Tracking: { A: 'DATE', E: 'TIME', F: 'TIME' }, 'My Water': { A: 'DATE', B: 'TIME' }, 'Food scores': { N: 'DATE' }, Pantry: { C: 'DATE' } };

/** A device while the sheet leads. The database is still empty. */
async function start(change?: (tabs: Tabs) => void) {
  const tabs = madeUp();
  change?.(tabs);
  const s = await startSide('sheet', tabs, idb);
  for (const [tab, of] of Object.entries(FORMATS)) for (const [letter, format] of Object.entries(of)) for (let row = 2; row <= (tabs[tab]?.length ?? 0); row++) s.google.formats[`${tab}!${letter}${row}`] = format;
  const all = await import('../src/data/handOver');
  const copies = async () => tabCopies(await s.store.fetchSnapshot(ID, { full: true }));
  return {
    ...s, ...all, ...(await import('../src/data/apart')),
    ready: async () => all.getReady(ID, await copies()),
    handOver: async () => all.letDatabaseLead(ID, await copies()),
    overview: async () => (await (await s.door('overview', {})).json()) as Overview,
  };
}
type Device = Awaited<ReturnType<typeof start>>;

describe('getting ready', () => {
  it('copies everything, and writes down what only the sheet knew', async () => {
    const s = await start((tabs) => { tabs.Tracking[4][2] = 0.2; });
    const before = s.inSheet();
    expect(await s.ready()).toEqual({ tabs: 6, rows: 11 + 2 + 1 + 2 + 11 + 4, worked: 8 * DAYS - 2, byHand: 1, only: [{ tab: 'Tracking', columns: ['Kg Target'] }] });
    const { _app: own, ...rest } = s.inDatabase();
    expect(rest).toEqual(before);
    expect(own).toEqual([
      ['sums', 1], ['words', 'toasts', 'toast'], ['by hand', 'Tracking', 2, '5'],
      ['column', 'Tracking', 0, 'DATE', 9], ['column', 'Tracking', 2, '', 6], ['column', 'Tracking', 3, '', 3], ['column', 'Tracking', 4, 'TIME'], ['column', 'Tracking', 5, 'TIME'], ['column', 'Tracking', 6, '', true], ['column', 'Tracking', 8, '', 3],
      ['column', 'My Water', 0, 'DATE'], ['column', 'My Water', 1, 'TIME'],
      ['column', 'Food scores', 13, 'DATE', true], ...[14, 15, 16, 17].map((i) => ['column', 'Food scores', i, '', true]),
      ['column', 'Pantry', 2, 'DATE'],
    ]);
    // Nothing else has changed.
    expect([(await s.overview()).leads, s.google.sent, s.inSheet()]).toEqual(['sheet', [], before]);
  });

  it('leaves out what healthsync works out, once that comes here itself', async () => {
    const s = await start((tabs) => {
      // Two tables that formulas fill, each from its first cell on, and a pattern typed beside the second.
      tabs['Dashboard feed'] = [['Points'], [{ v: 'Date', f: '=QUERY(1)' }, { v: 'Points' }, ...Array(6).fill(''), { v: 'Date', f: '=QUERY(2)' }, ...Array(7).fill(''), { v: 'Mine', f: '=UPPER("mine")' }], [{ v: serial(1) }, { v: 3 }, ...Array(6).fill(''), { v: serial(1) }, ...Array(7).fill(''), { v: 'X' }]];
      tabs['Portion feed'] = [[{ v: 'Date', f: '=QUERY(3)' }, { v: 'Food' }, '', '', '', '', 'Pattern'], [{ v: serial(1) }, { v: 'soup' }, '', '', '', '', 'soup$']];
      // Days written out, the way healthsync does it. That's no formula to keep off.
      tabs.Pantry.slice(1).forEach((r, i) => { r[2] = { v: serial(i), f: `=DATE(2026,3,${12 - i})` }; });
    });
    const target = { tab: 'Tracking', columns: ['Kg Target'] };
    expect((await s.ready()).only).toEqual([target, { tab: 'Dashboard feed', columns: ['Date', 'Points', 'Date', 'Mine'] }, { tab: 'Portion feed', columns: ['Date', 'Food'] }]);
    s.sql(`INSERT INTO facts (name, value) VALUES ('healthsync', '{"day":"${today}"}')`);
    expect((await s.ready()).only).toEqual([target, { tab: 'Dashboard feed', columns: ['Mine'] }]);
    // The sheet's own formulas stay there: what healthsync puts in the database isn't written over them.
    expect(s.inDatabase()._app).toEqual(expect.arrayContaining([['column', 'Dashboard feed', 0, '', true], ['column', 'Portion feed', 1, '', true]]));
  });

  it('can be done over and over, and only writes what is new', async () => {
    const s = await start();
    await s.ready();
    s.calls.length = 0;
    await s.ready();
    expect(s.calls).not.toContain('save');
    s.google.formats['Pantry!B2'] = s.google.formats['Pantry!B3'] = s.google.formats['Pantry!B4'] = 'PERCENT';
    await s.ready();
    expect(s.calls.filter((c) => c === 'save')).toHaveLength(1);
    expect(s.inDatabase()._app).toContainEqual(['column', 'Pantry', 1, 'PERCENT']);
    // The app's own tab isn't one of yours, so nothing says that the sheet lacks it.
    const { compare } = await import('../src/data/databaseSync');
    expect((await compare(ID, undefined, { copy: false })).map((r) => r.name)).toEqual(Object.keys(madeUp()));
  });

  it('starts again when something changes in the sheet meanwhile', async () => {
    const s = await start();
    const real = globalThis.fetch;
    let looked = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      // Google wants no more than so many requests a minute.
      vi.setSystemTime(Date.now() + 2_000);
      // While the columns of the last tab are looked at, you type something there.
      if (String(url).includes('effectiveFormat') && new URL(String(url)).searchParams.get('ranges')?.startsWith("'Pantry'") && !looked++) { s.google.tabs.Pantry[1][1] = 2; s.google.modified = 'm2'; }
      return real(url, init);
    });
    await s.ready();
    expect([looked, s.inDatabase().Pantry[1]]).toEqual([2, ['Rice', 2, serial(9)]]);
    // When that goes on, it doesn't.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { vi.setSystemTime(Date.now() + 2_000); if (String(url).includes('/drive/')) s.google.modified += '+'; return real(url, init); });
    await expect(s.handOver()).rejects.toThrow('Your sheet kept changing while this was going on.');
    expect((await s.overview()).leads).toBe('sheet');
  });

  it('says what has to be put right first', async () => {
    const s = await start((tabs) => { tabs.Tracking[4][2] = { v: 0.2, f: '=IF(B5<>"",B5-B4,"")' }; });
    await expect(s.handOver()).rejects.toThrow('The app works out something else than your sheet does in 1 cell.');
    expect([(await s.overview()).leads, s.inDatabase()._app]).toEqual(['sheet', undefined]);
  });

  it('can do without any formulas, and without a tab that you emptied or took out', async () => {
    const s = await start((tabs) => { for (const name of ['Food scores', 'My Water']) delete tabs[name]; tabs.Tracking = tabs.Tracking.map((r) => [r[0], '', '', '', '', '', '', r[7]]); tabs.Tracking[0] = ['Date', '', '', '', '', '', '', 'Meal']; });
    await s.ready();
    s.google.tabs.Pantry.length = 0;
    delete s.google.tabs.Tests;
    expect(await s.ready()).toEqual({ tabs: 3, rows: 11 + 2 + 1, worked: 0, byHand: 0, only: [] });
    expect(s.inDatabase().Pantry).toHaveLength(4);
  });
});

describe('handing over', () => {
  /** An ordinary morning: a weight, a drink, supplements, a cell typed over on the Data page and a new row. */
  const morning = async (s: Side) => {
    const m = await s.model();
    await s.store.saveEntry(ID, m, { date: day(1), fields: { weight: '84.9' }, exercises: {}, supps: {} });
    await s.store.saveDrinkOp({ kind: 'add', drink: { date: today, time: '08:05', name: 'Coffee', ml: 220 } });
    await s.store.flushDrinkOps(ID, s.model);
    await s.source.append(ID, "'Pantry'!A:C", [['Peas', 2, today]]);
    await s.source.batchUpdateValues(ID, [{ range: "'Pantry'!B2", values: [[5]] }]);
    await s.store.addLifeEvent(ID, await s.model(), { kind: 'Travel', from: day(6), to: null, note: 'By train', leaveOut: true });
  };

  it('saves go to the database from then on, and the sheet follows', async () => {
    const one = await start();
    await morning(one);
    const [want, formats] = [one.inSheet(), one.google.formats];

    const s = await start();
    const before = s.inSheet();
    expect((await s.handOver()).tabs).toBe(6);
    expect(await s.overview()).toMatchObject({ leads: 'database', inSheet: { left: [], waiting: null }, apart: { day: today, taken: [], apart: [] } });
    s.google.asked.length = 0;
    await morning(s);
    expect([s.google.asked, s.google.sent, s.inSheet()]).toEqual([[], [], before]);
    expect(await s.keep()).toBe('ok');
    expect([s.inSheet(), s.google.formats]).toEqual([want, formats]);
    // The two were compared just now, so what you type in the sheet is looked for from tomorrow on.
    s.google.asked.length = 0;
    expect([await s.lookApartIfDue(ID), s.google.asked]).toEqual([false, []]);
  });

  it('what the app works out goes on, but for the cells you changed by hand', async () => {
    const s = await start((tabs) => { tabs.Tracking[4][2] = 0.2; });
    await s.handOver();
    await s.store.saveEntry(ID, await s.model(), { date: day(1), fields: { weight: '86.5' }, exercises: {}, supps: {} });
    await s.source.batchUpdateValues(ID, [{ range: "'Tracking'!H10", values: [['Two toasts']] }, { range: "'Tracking'!B4", values: [[88.5]] }]);
    // A day that has no row yet, with everything that goes with it.
    await s.store.saveEntry(ID, await s.model(), { date: day(-1), fields: { weight: '85' }, exercises: {}, supps: {} });
    await s.model();
    const { Tracking, 'Food scores': scores } = s.inDatabase();
    expect(Tracking.slice(-3).map((r) => r.slice(0, 5))).toEqual([[serial(1), 86.5, 0, -3.5, 0.75], [serial(0), 85.5, -1, -4.5, 0.75], [serial(-1), 85, -0.5, -5]]);
    expect(Tracking.slice(3, 5).map((r) => r[2])).toEqual([-1, 0.2]);
    expect(scores.slice(-3).map((r) => r.slice(13))).toEqual([[serial(1), 'two toast', 2, 1, 0], [serial(0)], [serial(-1)]]);
  });

  it('is done once, also when the answer gets lost', async () => {
    const s = await start();
    const real = globalThis.fetch;
    let lost = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = await real(url, init);
      if (!String(url).endsWith('/lead') || lost++) return answer;
      // Another device was quick to save something.
      await s.door('edit', { id: 'from-another-device', edits: [{ do: 'set', tab: 'Pantry', row: 2, first: 1, cells: [7] }] });
      throw new TypeError('Failed to fetch');
    });
    await s.handOver();
    expect([lost, s.source.isSignedIn(), (await s.overview()).inSheet!.waiting]).toEqual([2, true, expect.any(String)]);
    expect(await s.keep()).toBe('ok');
    expect(s.inSheet().Pantry[1]).toEqual(['Rice', 7, serial(9)]);
  });
});

describe('going back to the sheet', () => {
  /** The sheet has worked out its own formulas again. */
  const calculate = (s: Device) => {
    const { Tracking } = s.inDatabase();
    s.google.tabs.Tracking.forEach((r, i) => r.forEach((x, k) => { if (x && typeof x === 'object') (x as { v: unknown }).v = Tracking[i][k] ?? ''; }));
  };

  it('leaves both as they were, with everything from the time in between', async () => {
    const s = await start();
    await s.handOver();
    await s.store.saveEntry(ID, await s.model(), { date: day(1), fields: { weight: '86.5' }, exercises: {}, supps: {} });
    await s.model();
    s.google.tabs.Pantry[4] = ['Peas', 2];
    await s.letSheetLead(ID);
    calculate(s);
    expect([(await s.overview()).leads, localStorage.getItem('hd.leads'), s.inSheet().Tracking[9][1], s.inDatabase().Pantry[4]]).toEqual(['sheet', 'sheet', 86.5, ['Peas', 2]]);
    const { compare } = await import('../src/data/databaseSync');
    expect((await compare(ID, undefined, { copy: false })).filter((r) => r.differences)).toEqual([]);
    // What's entered goes to the sheet again, and from there to the database.
    await s.store.saveEntry(ID, await s.model(), { date: today, fields: { weight: '86' }, exercises: {}, supps: {} });
    expect([s.inSheet().Tracking[10][1], s.inDatabase().Tracking[10][1]]).toEqual([86, 85.5]);
    // And it can be handed over once more.
    calculate(s);
    s.google.tabs.Tracking[10][2] = { v: -0.5, f: '=IF(B11<>"",B11-B10,"")' };
    s.google.tabs.Tracking[10][3] = { v: -4, f: '=IF(B11<>"",B11-$B$2,"")' };
    await s.handOver();
    expect([(await s.overview()).leads, s.inDatabase().Tracking[10].slice(1, 4)]).toEqual(['database', [86, -0.5, -4]]);
  });

  it('waits for your choice where the sheet has something else', async () => {
    const s = await start();
    await s.handOver();
    await s.model();
    s.google.tabs.Pantry[1][1] = 8;
    delete s.google.tabs.Tests;
    await expect(s.letSheetLead(ID)).rejects.toThrow('Your sheet has something else in Pantry. Choose which of the two is right first.');
    expect((await s.overview()).leads).toBe('database');
    await s.settleApart(ID, 'Pantry', 'sheet');
    // The tab that you took out of the sheet stays out of it.
    await s.letSheetLead(ID);
    expect([(await s.overview()).leads, Object.keys(s.google.tabs).includes('Tests'), s.inDatabase().Pantry[1][1]]).toEqual(['sheet', false, 8]);
  });

  it('takes along what is saved on another device in the meantime', async () => {
    const s = await start();
    await s.handOver();
    await s.model();
    const real = globalThis.fetch;
    let n = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/lead') && ++n === 1) await s.door('edit', { id: 'from-another-device', edits: [{ do: 'set', tab: 'Pantry', row: 2, first: 1, cells: [7] }] });
      return real(url, init);
    });
    await s.letSheetLead(ID);
    expect([n, s.inSheet().Pantry[1][1], (await s.overview()).leads]).toEqual([2, 7, 'sheet']);
  });

  it('needs the sheet', async () => {
    const s = await start();
    await s.handOver();
    (await import('../src/google/auth')).dropToken();
    await expect(s.letSheetLead(ID)).rejects.toThrow('Sign in to Google first');
    expect((await s.overview()).leads).toBe('database');
  });
});
