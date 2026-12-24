import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeGoogle, type Google, type Worked } from './google';
import { keepStorage, world } from './world';
import { fakeD1 } from './d1';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import { makeTables, noteSums, type SumsCheck } from '../server/database';
import { overview } from '../server/overview';

// Once a day the app holds its own sums against the sheet's formulas. The sheet
// here is made up, formulas included.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

const ID = 'made-up-sheet';
const today = todayIso();
const DAYS = 10;
const day = (i: number) => isoToSerial(addDays(today, i - DAYS + 1));
const kg = (i: number) => 90 - i / 2;
/** Tracking with a row per day up to today, and the formulas that go with it. */
const madeUp = (): Record<string, unknown[][]> => ({
  Tracking: [['Date', 'Weight (Kg)', 'Chg', 'Lost so far', 'Fast start', 'Fast end', 'Fast hours', 'Meal'], ...Array.from({ length: DAYS }, (_, i): unknown[] => {
    const n = i + 2;
    return [
      day(i), kg(i),
      i ? { v: -0.5, f: `=IF(B${n}<>"",B${n}-B${n - 1},"")` } : '',
      i ? { v: -i / 2, f: `=IF(B${n}<>"",B${n}-$B$2,"")` } : '',
      0.75, 0.5, i ? { v: 18 } : { v: 18, f: '=ARRAYFORMULA(ROUND(MOD(F2:F-E2:E,1)*24,2))' }, i % 2 ? '' : 'Toasts',
    ];
  })],
  Settings: [['key', 'value', 'note'], ['journey_start', addDays(today, 2 - DAYS)]],
  Tests: [['id']],
  'Food scores': [
    ['Setting', 'Histamine', 'FODMAP', 'Lactose', '', 'Date', 'Histamine', 'Hist low', 'Hist high', 'FODMAP', 'FODMAP low', 'FODMAP high', 'Lactose', 'Date (Tracking)', 'Meal note, tidied', 'Notes raw hist', 'Notes raw FODMAP', 'Notes raw lactose'],
    ...Array.from({ length: DAYS }, (_, i): unknown[] => {
      const foods = [['Keyword', 'Histamine pts', 'FODMAP pts', 'Lactose pts'], ['toast$', 2, 1, 0]][i] ?? ['', '', '', ''];
      const note = i % 2 ? [{ v: '' }, { v: '' }, { v: '' }, { v: '' }] : [{ v: 'toast' }, { v: 2 }, { v: 1 }, { v: 0 }];
      return [...foods, ...Array(9).fill(''), i ? { v: day(i) } : { v: day(0), f: '=ARRAYFORMULA(LET(t,REGEXREPLACE(LOWER(Tracking!H2:H),"toasts","toast"),HSTACK(Tracking!A2:A,t)))' }, ...note];
    }),
  ],
});

beforeEach(() => { vi.resetModules(); idb.clear(); keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); });

async function start(change?: (tabs: Record<string, unknown[][]>) => void) {
  const { calls } = await world();
  const site = globalThis.fetch;
  const tabs = madeUp();
  change?.(tabs);
  const g: Google = fakeGoogle(tabs);
  const google = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (/^\/api\/|\/cdn-cgi\//.test(String(url)) ? site : google)(url, init));
  const store = await import('../src/data/store');
  const { tabCopies } = await import('../src/data/snapshot');
  const { checkSums } = await import('../src/data/sumsCheck');
  const { readOverview } = await import('../src/data/database');
  const copies = tabCopies(await store.fetchSnapshot(ID, { full: true }));
  g.asked.length = calls.length = 0;
  return { g, calls, check: () => checkSums(ID, copies), kept: async () => (await readOverview()).sums };
}
const cell = (v: unknown, f?: string): Worked => ({ v, f });

describe('holding the sums against the sheet', () => {
  it('finds them all the same, and keeps that with the database', async () => {
    const { check, kept, g } = await start();
    const found = await check();
    // Three columns of Tracking for 10 days, the days beside the notes, and four more next to those.
    expect(found).toEqual({ day: today, cells: 3 * DAYS + (DAYS - 1) + 4 * DAYS, own: 0, other: 0, examples: [], since: today });
    expect(await kept()).toEqual(found);
    // The tabs in one request, and one for the words that are tidied.
    expect(g.asked).toEqual([["'Tracking'!A1:ZZ", "'Food scores'!A1:ZZ"], ["'Food scores'!N2:N2"]]);
  });

  it('knows a cell that was changed by hand from one that comes out differently', async () => {
    const { check } = await start((t) => {
      t.Tracking[4][2] = 0.1; // typed over
      t.Tracking[5][2] = cell(-1, '=B6-B4'); // a formula of its own
      t.Tracking[7][3] = cell(-9, '=IF(B8<>"",B8-$B$2,"")'); // the usual formula
    });
    expect(await check()).toMatchObject({
      own: 2, other: 1, since: null,
      examples: [{ tab: 'Tracking', cell: 'D8', day: addDays(today, 7 - DAYS), column: 'Lost so far', sheet: -9, app: -3 }],
    });
  });

  it('does not take a cell that another formula fills for one typed by hand', async () => {
    const { check } = await start((t) => { t.Tracking[6][6] = cell(3); t['Food scores'][3][15] = cell(5); });
    expect(await check()).toMatchObject({ own: 0, other: 2, examples: [{ column: 'Fast hours', sheet: 3, app: 18 }, { column: 'Notes raw hist', sheet: 5, app: 2 }] });
  });

  it('shows the days nearest to today first, two for each column', async () => {
    const { check } = await start((t) => { for (let i = 2; i < DAYS; i++) t.Tracking[i][6] = cell(3); });
    const found = await check();
    expect([found!.other, found!.examples.map((x) => x.cell)]).toEqual([DAYS - 2, ['G10', 'G9']]);
  });

  it('does nothing for a sheet without such columns', async () => {
    const { check, g, calls } = await start((t) => { t.Tracking = t.Tracking.map((r) => r.slice(0, 2)); delete t['Food scores']; });
    expect(await check()).toBeNull();
    expect([g.asked, calls]).toEqual([[], []]);
  });
});

describe('the front door', () => {
  it('keeps since when it has all been the same', async () => {
    const { db } = fakeD1();
    await makeTables(db);
    const since = async (n: number, other = 0) => (await noteSums(db, { day: addDays(today, n), cells: 9, own: 0, other, examples: [] })).since;
    expect([await since(0), await since(1), await since(2, 3), await since(3, 1), await since(4), await since(5)])
      .toEqual([today, today, null, null, addDays(today, 4), addDays(today, 4)]);
    expect((await overview(db)).sums).toEqual({ day: addDays(today, 5), cells: 9, own: 0, other: 0, examples: [], since: addDays(today, 4) });
  });

  it('only takes a result that makes sense', async () => {
    const { door, d1 } = await world();
    const good = { day: today, cells: 5, own: 1, other: 1, examples: [{ tab: 'Tracking', cell: 'B4', day: today, column: 'Chg', sheet: 1, app: '' }] };
    const status = async (body: object) => (await door('sums', body)).status;
    expect(await status(good)).toBe(200);
    for (const bad of [{ day: '2001-01-01' }, { cells: -1 }, { own: 'x' }, { examples: 'x' }, { examples: [null] }, { examples: Array(11).fill(good.examples[0]) }, { examples: [{ ...good.examples[0], sheet: 'x'.repeat(201) }] }, { examples: [{ ...good.examples[0], app: {} }] }]) {
      expect(await status({ ...good, ...bad })).toBe(400);
    }
    // Nothing else is kept along with it.
    await door('sums', { ...good, other: 0, examples: [], more: 'x' });
    expect(JSON.parse(d1.sql(`SELECT value FROM facts WHERE name = 'sums'`)[0].value as string)).toEqual({ day: today, cells: 5, own: 1, other: 0, examples: [], since: today });
  });
});

describe('what the Status page says about it', () => {
  it('only speaks up when something is different', async () => {
    const { sumsRows } = await import('../src/calc/status');
    const s: SumsCheck = { day: '2033-06-20', cells: 900, own: 4, other: 0, examples: [], since: '2033-06-01' };
    expect([...sumsRows(null), ...sumsRows(s)]).toEqual([]);
    expect(sumsRows({ ...s, other: 1, since: null })).toMatchObject([{ level: 'due', value: '1 cell differs', sub: 'on 20 Jun', href: '#/setup/database' }]);
    expect(sumsRows({ ...s, other: 12, since: null })[0].value).toBe('12 cells differ');
  });
});
