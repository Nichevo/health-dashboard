import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../src/data/snapshot';
import type { OwnCell } from '../src/google/sheets';
import { fakeGoogle } from './google';

// Made-up rows only. Which columns the sheet works out itself, told from a few
// rows, and the tabs that are only read when you open them.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(structuredClone(idb.get(k)))),
}));
vi.mock('../src/google/auth', () => ({ getToken: async () => 'tok', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));

const ID = 'sheet-id-00000000000000000000';
beforeEach(() => { vi.resetModules(); idb.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const open = () => import('../src/data/tableRows');

describe('what a few rows say about the columns', () => {
  const typed = (v: OwnCell['v'], format?: string): OwnCell => ({ v, ...(format ? { format } : {}) });
  const formula = (v: OwnCell['v']): OwnCell => ({ v, auto: 'formula' });
  const filled = (v: OwnCell['v']): OwnCell => ({ v, auto: 'filled' });

  it('finds formulas from the row where they start, and columns that one formula fills in', async () => {
    const { factsOf, worksOut } = await open();
    const facts = factsOf(new Map([
      [2, [typed(1), typed(5), filled(10), formula(1)]],
      [50, [typed(2), formula(6), filled(12), formula(2)]],
      [90, [typed(3), formula(7), typed(null), formula(null)]],
    ]));
    expect(facts).toEqual({ 1: { from: 50 }, 2: { filled: true }, 3: { from: 2, blanks: true } });
    // An empty cell among plain formulas is yours to fill in, unless those show nothing now and then.
    expect([worksOut(facts[1], 49, false), worksOut(facts[1], 50, false), worksOut(facts[1], 60, true), worksOut(facts[3], 60, true), worksOut(facts[2], 2000, true), worksOut(undefined, 5, false)]).toEqual([false, true, false, true, true, false]);
  });

  it('counts a formula among typed values as one typed over later', async () => {
    const { factsOf } = await open();
    expect(factsOf(new Map([[2, [formula(1)]], [3, [typed(2)]]]))).toEqual({});
  });

  it('takes the format most of the filled cells have, or that of the empty ones when nothing is in it yet', async () => {
    const { factsOf } = await open();
    expect(factsOf(new Map([
      [2, [typed(1, 'DATE'), typed(1, 'NUMBER'), typed(null, 'PERCENT')]],
      [3, [typed(2, 'DATE'), typed(2, 'DATE'), typed(null, 'PERCENT')]],
      [4, [typed(null, 'TEXT'), typed(3), typed(null, 'PERCENT')]],
    ]))).toEqual({ 0: { format: 'DATE' }, 2: { format: 'PERCENT' } });
  });

  it('looks at the first and last rows with something in them and some in between', async () => {
    const { rowsToLookAt } = await open();
    const rows = [['Head'], ...Array.from({ length: 100 }, () => [1]), [], ['']];
    const look = rowsToLookAt(1, rows, [77]);
    expect([look[0], look[1], look[look.length - 2], look[look.length - 1], look.includes(77)]).toEqual([2, 3, 100, 101, true]);
    expect(look.length).toBeLessThan(15);
    expect(rowsToLookAt(1, [['Head']])).toEqual([2]);
    expect(rowsToLookAt(1, [['Head'], [1]])).toEqual([2]);
  });
});

describe('asking the sheet', () => {
  const tabs = () => ({ List: [['Name', 'Double'], ['A', { f: '=ARRAYFORMULA(C2:C)', v: 1 }], ['B', { v: 2 }]] as unknown[][], Short: [['Name']] as unknown[][] });

  it('keeps what it says for a day, as long as the headings are the same', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-03-02T08:00:00Z') });
    const g = fakeGoogle(tabs());
    const { readFacts, keptFacts } = await open();
    expect(await readFacts(ID, 'List', 'Name|Double', [2, 3], 2)).toEqual({ 1: { filled: true } });
    expect(g.asked).toEqual([["'List'!A2:B2", "'List'!A3:B3"]]);
    expect(await keptFacts(ID, 'List', 'Name|Double')).toEqual({ facts: { 1: { filled: true } }, old: false });
    expect(await keptFacts(ID, 'List', 'Name|Half')).toBeUndefined();
    vi.setSystemTime(Date.parse('2026-03-03T09:00:00Z'));
    expect((await keptFacts(ID, 'List', 'Name|Double'))?.old).toBe(true);
  });

  it("has nothing to tell about a tab without rows, and doesn't take no connection for an answer", async () => {
    const g = fakeGoogle(tabs());
    const { readFacts, keptFacts } = await open();
    expect(await readFacts(ID, 'Short', 'Name', [50], 1)).toEqual({});
    g.down = true;
    await expect(readFacts(ID, 'List', 'Name|Double', [2], 2)).rejects.toThrow('Failed to fetch');
    expect(await keptFacts(ID, 'List', 'Name|Double')).toBeUndefined();
  });

  it('reads a whole tab once and keeps it while the app is open', async () => {
    fakeGoogle(tabs());
    const { readTab, keptTab, forgetTabs } = await open();
    expect((await readTab(ID, 'List')).rows).toEqual([['Name', 'Double'], ['A', 1], ['B', 2]]);
    expect(keptTab(ID, 'List')?.rows).toHaveLength(3);
    expect(keptTab(ID, 'Short')).toBeUndefined();
    forgetTabs();
    expect(keptTab(ID, 'List')).toBeUndefined();
  });
});

describe("the app's own copy", () => {
  it('counts as the whole tab only when all of it was read', async () => {
    const { wholeTab } = await import('../src/data/snapshot');
    const { parseSettings } = await import('../src/data/settings');
    const { drinks } = parseSettings([]).tabs;
    const copy = (heads: string[]) => ({ loadedAt: 1, header: [], tracking: [], trackingFirstRow: 6, settingsRows: [['key', 'value']], testsRows: [], tabs: ['Fasts', drinks, 'Odds and ends'], fastRows: [['Start', 'End'], [1, 2]], drinkRows: [heads, [1]] }) as unknown as Snapshot;
    const wide = Array.from({ length: 52 }, (_, i) => `C${i}`);
    expect(wholeTab(copy(['Date']), 'Fasts')).toEqual([['Start', 'End'], [1, 2]]);
    // Filled up to the last column that is read, there may be more. And a tab the app doesn't read.
    expect([wholeTab(copy(wide.slice(1)), drinks)?.length, wholeTab(copy(wide), drinks), wholeTab(copy(wide), 'Odds and ends')]).toEqual([2, undefined, undefined]);
  });
});
