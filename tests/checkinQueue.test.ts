import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckIn } from '../src/data/checkins';
import type { Model } from '../src/data/store';

// Check-ins waiting on this device, against a made-up Check-ins tab.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(idb.get(k))),
}));
vi.mock('../src/google/auth', () => ({ getToken: async () => 'tok', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));

const D = '2033-06-15';
let rows: unknown[][];
let online = true;
beforeEach(() => {
  vi.resetModules();
  idb.clear();
  online = true;
  rows = [['Date', 'Time', 'Mood', 'Energy', 'Tags', 'Note']];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError('offline');
    const p = new URL(url).pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (p.endsWith('values:batchUpdate')) {
      for (const d of body.data as { range: string; values: unknown[][] }[]) rows[Number(d.range.match(/![A-Z]+(\d+)/)![1]) - 1] = d.values[0];
      return new Response('{}');
    }
    if (p.includes(':append')) { rows.push(...body.values); return new Response(JSON.stringify({ updates: {} })); }
    return new Response(JSON.stringify({ valueRanges: [{ values: rows }] }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const model = () => ({
  settings: { tabs: { checkins: 'Check-ins' }, checkinItems: 'Mood, Energy, Allergy', checkinWhen: 'Everything else: morning; Allergy: off; Day tags: morning' },
  snapshot: { tabs: ['Check-ins'], checkinRows: rows },
  checkins: [],
}) as unknown as Model;
const c = (values: Record<string, number>, x: Partial<CheckIn> = {}) => ({ date: D, time: '07:00', values, tags: [], note: '', ...x });
const cell = (h: string) => rows.filter((r) => r[0] === D).map((r) => r[(rows[0] as string[]).indexOf(h)]);

describe('check-ins with no signal', () => {
  it('stay on the device, show at once and reach the sheet once', async () => {
    const s = await import('../src/data/store');
    online = false;
    await s.queueCheckIn({ c: c({ mood: 4 }) });
    const shown = s.withPendingCheckIns([], await s.pendingCheckIns());
    expect(shown).toMatchObject([{ date: D, values: { mood: 4 } }]);
    await s.queueCheckIn({ c: c({ mood: 4, energy: 3 }), known: shown[0] });
    await expect(s.flushCheckIns('id', async () => model())).rejects.toThrow('offline');
    expect(await s.waitingCount()).toBe(2);
    online = true;
    expect(await s.flushCheckIns('id', async () => model())).toBe(2);
    expect([cell('Mood'), cell('Energy')]).toEqual([['4'], ['3']]);
    expect(await s.waitingCount()).toBe(0);
  });

  it('leave the columns as they are in the sheet when this device has no copy of them', async () => {
    const s = await import('../src/data/store');
    rows = [['Date', 'Eczema', 'Note'], ['2020-01-01', '3', 'old']];
    const m = model();
    m.snapshot.checkinRows = [];
    await s.queueCheckIn({ c: c({ mood: 4 }) });
    await s.flushCheckIns('id', async () => m);
    expect((rows[0] as string[]).slice(0, 3)).toEqual(['Date', 'Eczema', 'Note']);
    expect(rows[1]).toEqual(['2020-01-01', '3', 'old']);
    expect(cell('Mood')).toEqual(['4']);
  });

  it('keep an answer the phone added meanwhile, and drop one you cleared here', async () => {
    const s = await import('../src/data/store');
    rows.push([D, '06:50', '4', '', '', '']);
    const known: CheckIn = { ...c({ mood: 4 }), row: 2 };
    await s.queueCheckIn({ c: c({}, { note: 'x' }), known }); // mood cleared
    rows[1] = [D, '06:50', '4', '5', '', '']; // energy added on the phone
    await s.flushCheckIns('id', async () => model());
    expect([cell('Mood'), cell('Energy'), cell('Note')]).toEqual([[''], ['5'], ['x']]);
  });
});
