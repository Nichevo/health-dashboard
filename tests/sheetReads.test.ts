import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Counts the requests a refresh makes against a fake Google Sheets API, and
// checks the app's pacing and its retry after "too many requests".

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.get(k),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(idb.get(k))),
}));
vi.mock('../src/google/auth', () => ({
  getToken: async () => 'tok',
  dropToken: () => {},
  NeedsSignIn: class extends Error {},
}));

const TABS = ['Tracking', 'Settings', 'Tests', 'Oura Daily', 'Fasts'];

function fakeApi(opts: { busy?: number } = {}) {
  const urls: string[] = [];
  let busy = opts.busy ?? 0;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url);
    if (busy > 0) {
      busy--;
      return json({ error: { message: 'Quota exceeded for quota metric Read requests' } }, 429);
    }
    const u = new URL(url);
    if (u.pathname.endsWith('values:batchGet')) {
      const ranges = u.searchParams.getAll('ranges');
      return json({
        valueRanges: ranges.map((range) => ({
          range,
          values: range.startsWith("'Tracking'") ? [['Date', 'Weight (Kg)'], [46000, 80]]
            : range.startsWith("'Settings'") ? [['key', 'value', 'note']]
            : [['Date']],
        })),
      });
    }
    // spreadsheets.get: titles plus the header text.
    return json({
      sheets: TABS.map((title) => ({
        properties: { title },
        ...(title === 'Tracking' ? { data: [{ rowData: [{ values: [{ formattedValue: 'Date' }, { formattedValue: 'Weight (Kg)' }, {}] }, {}] }] } : {}),
      })),
    });
  }));
  return urls;
}

describe('reading the sheet', () => {
  beforeEach(() => {
    vi.resetModules();
    idb.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('refreshes with two requests and keeps the header text', async () => {
    const urls = fakeApi();
    const { fetchSnapshot } = await import('../src/data/store');
    const snap = await fetchSnapshot('sheet-id-00000000000000000000');
    expect(urls).toHaveLength(2);
    expect(snap.header).toEqual([['Date', 'Weight (Kg)']]);
    expect(snap.tracking[1]).toEqual([46000, 80]);
    expect(snap.tabs).toEqual(TABS);
    // The default tab names were read in the same batch.
    const ranges = new URL(urls[1]).searchParams.getAll('ranges');
    expect(ranges).toContain("'Oura Daily'!A1:AZ");
    expect(ranges).toContain("'Fasts'!A1:I");
  });

  it('reads a tab Settings newly names with one extra request', async () => {
    const urls = fakeApi();
    const { fetchSnapshot } = await import('../src/data/store');
    // Last time Settings named no Fasts tab (pointed it elsewhere), so the first batch skips it.
    idb.set('hd.snapshot', { settingsRows: [['key', 'value'], ['tab.fasts', 'Elsewhere']] });
    await fetchSnapshot('sheet-id-00000000000000000000');
    expect(urls).toHaveLength(3);
    expect(new URL(urls[2]).searchParams.getAll('ranges')).toEqual(["'Fasts'!A1:I"]);
  });

  it('waits and tries again when Google says too many requests', async () => {
    vi.useFakeTimers();
    const urls = fakeApi({ busy: 2 });
    const { batchGet } = await import('../src/google/sheets');
    const p = batchGet('sheet-id-00000000000000000000', ["'Tracking'!A1:B"]);
    await vi.advanceTimersByTimeAsync(5_000 + 15_000);
    const got = await p;
    expect(urls).toHaveLength(3);
    expect(got[0].values?.[0]).toEqual(['Date', 'Weight (Kg)']);
  });

  it('gives up with a quota error after its retries', async () => {
    vi.useFakeTimers();
    fakeApi({ busy: 10 });
    const { batchGet, isQuotaError } = await import('../src/google/sheets');
    const p = batchGet('sheet-id-00000000000000000000', ["'Tracking'!A1:B"]).catch((e) => e);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(isQuotaError(await p)).toBe(true);
  });

  it('paces itself under the per-minute limit', async () => {
    vi.useFakeTimers();
    const urls = fakeApi();
    const { batchGet, LIMIT_PER_MINUTE } = await import('../src/google/sheets');
    const all = Promise.all(Array.from({ length: LIMIT_PER_MINUTE + 5 }, () => batchGet('sheet-id-00000000000000000000', ["'Tracking'!A1:B"])));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(urls).toHaveLength(LIMIT_PER_MINUTE);
    await vi.advanceTimersByTimeAsync(61_000);
    await all;
    expect(urls).toHaveLength(LIMIT_PER_MINUTE + 5);
  });
});
