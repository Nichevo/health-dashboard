import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';

// Made-up rows only. Where a Day log save lands when this device's copy of the
// sheet is out of date, and what happens to entries waiting to be sent.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(idb.get(k))),
}));
vi.mock('../src/google/auth', () => ({
  getToken: async () => 'tok',
  dropToken: () => {},
  NeedsSignIn: class extends Error {},
  CantReach: class extends Error {},
}));

const ID = 'sheet-id-00000000000000000000';
const today = todayIso();
const day = (n: number) => addDays(today, -n);
let rows: unknown[][];
/** Runs just before a write is answered. */
let onWrite: () => Promise<void> | void;

const num = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function fakeApi() {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    if (url.includes('/drive/v3/files/')) return json({ modifiedTime: 'm1' });
    if (u.pathname.endsWith('values:batchUpdate')) {
      const { data } = JSON.parse(String(init!.body)) as { data: { range: string; values: unknown[][] }[] };
      if (!data.every((d) => d.range.startsWith("'Tracking'"))) return json({}); // tabs the app adds itself
      for (const d of data) {
        const m = d.range.match(/!([A-Z]+)(\d+)/)!;
        if (d.values[0][0] === 666) return json({ error: { message: 'Invalid value' } }, 400);
        (rows[Number(m[2]) - 1] ??= [])[num(m[1])] = d.values[0][0];
      }
      await onWrite();
      return json({});
    }
    if (u.pathname.includes(':append')) {
      if (!decodeURIComponent(u.pathname).includes("'Tracking'")) return json({ updates: {} });
      const { values } = JSON.parse(String(init!.body)) as { values: unknown[][] };
      rows.push([isoToSerial(String(values[0][0]))]);
      return json({ updates: { updatedRange: `'Tracking'!A${rows.length}` } });
    }
    if (!u.pathname.endsWith('values:batchGet')) return json({ sheets: [{ properties: { title: 'Tracking' } }] });
    return json({
      valueRanges: u.searchParams.getAll('ranges').map((range) => {
        const a1 = range.slice(range.indexOf("'!") + 2);
        if (!range.startsWith("'Tracking'")) return { range };
        const whole = a1.match(/^(\d+):(\d+)$/);
        if (whole) return { range, values: rows.slice(Number(whole[1]) - 1, Number(whole[2])) };
        const m = a1.match(/^([A-Z]+)(\d+):([A-Z]+)(\d*)$/)!;
        return { range, values: rows.slice(Number(m[2]) - 1, m[4] ? Number(m[4]) : undefined).map((r) => (r ?? []).slice(num(m[1]), num(m[3]) + 1)) };
      }),
    });
  }));
}

beforeEach(() => {
  vi.resetModules();
  idb.clear();
  onWrite = () => {};
  vi.stubGlobal('navigator', { onLine: true });
  rows = [['Date', 'Weight (Kg)'], [''], [''], [''], [''], ...[3, 2, 1].map((n) => [isoToSerial(day(n)), 80 + n])];
  fakeApi();
});
afterEach(() => vi.unstubAllGlobals());

const open = async () => {
  const store = await import('../src/data/store');
  return { store, model: store.buildModel(await store.fetchSnapshot(ID)) };
};
const entry = (date: string, weight: string, clear?: string[]) => ({ date, fields: { weight }, exercises: {}, supps: {}, ...(clear ? { clear } : {}) });
const weightOn = (date: string) => rows.filter((r) => r?.[0] === isoToSerial(date)).map((r) => r[1]);

describe('saving a day', () => {
  it('finds the day again when rows moved since the copy was read', async () => {
    const { store, model } = await open();
    rows.splice(5, 0, [isoToSerial(day(9)), 99]);
    await store.saveEntry(ID, model, entry(day(2), '70'));
    expect(weightOn(day(2))).toEqual([70]);
    expect(weightOn(day(3))).toEqual([83]);
  });

  it("uses today's row when another device already added it", async () => {
    const { store, model } = await open();
    rows.push([isoToSerial(today)]);
    await store.saveEntry(ID, model, entry(today, '70'));
    expect(weightOn(today)).toEqual([70]);
  });

  it('adds the day when it really is missing', async () => {
    const { store, model } = await open();
    await store.saveEntry(ID, model, entry(today, '70'));
    expect(weightOn(today)).toEqual([70]);
  });

  it('clears a cell only when you emptied it yourself', async () => {
    const { store, model } = await open();
    await store.saveEntry(ID, model, entry(day(1), ''));
    expect(weightOn(day(1))).toEqual([81]);
    await store.saveEntry(ID, model, entry(day(1), '', ['weight']));
    expect(weightOn(day(1))).toEqual(['']);
  });
});

describe('entries waiting to be sent', () => {
  it('keeps one added while the others are being sent', async () => {
    const { store, model } = await open();
    await store.saveEntry(ID, model, entry(day(1), '70'), true);
    onWrite = async () => { onWrite = () => {}; await store.saveEntry(ID, model, entry(day(2), '71'), true); };
    expect(await store.flushOutbox(ID, model)).toBe(1);
    expect((await store.pendingEntries()).map((e) => e.date)).toEqual([day(2)]);
  });

  it("doesn't let one the sheet refuses hold up the rest", async () => {
    const { store, model } = await open();
    await store.saveEntry(ID, model, entry(day(3), '666'), true);
    await store.saveEntry(ID, model, entry(day(1), '70'), true);
    await expect(store.flushOutbox(ID, model)).rejects.toThrow('Invalid value');
    expect(weightOn(day(1))).toEqual([70]);
    expect((await store.pendingEntries()).map((e) => e.date)).toEqual([day(3)]);
  });

  it('signing out removes everything kept on the device', async () => {
    const { store, model } = await open();
    await store.saveEntry(ID, model, entry(day(1), '70'), true);
    idb.set('hd.glucoseReadings', {}).set('hd.findings', {});
    expect(await store.waitingCount()).toBe(1);
    await store.clearCache();
    expect([...idb.keys()]).toEqual([]);
  });
});
