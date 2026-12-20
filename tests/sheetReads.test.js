import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Counts the requests a refresh makes against a fake Google Sheets API, and
// checks the app's pacing and its retry after "too many requests".
const idb = new Map();
vi.mock('idb-keyval', () => ({
    get: async (k) => idb.get(k),
    set: async (k, v) => void idb.set(k, v),
    del: async (k) => void idb.delete(k),
    update: async (k, f) => void idb.set(k, f(idb.get(k))),
}));
vi.mock('../src/google/auth', () => ({
    getToken: async () => 'tok',
    dropToken: () => { },
    NeedsSignIn: class extends Error {
    },
}));
let TABS = [];
const ALL = ['Tracking', 'Settings', 'Tests', 'Oura Daily', 'Fasts'];
function fakeApi(opts = {}) {
    const urls = [];
    let busy = opts.busy ?? 0;
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
        // Drive's "last changed" check is a separate quota; only Sheets requests are counted.
        if (url.includes('/drive/v3/files/'))
            return json({ modifiedTime: '2026-11-23T00:00:00Z' });
        urls.push(url);
        if (busy > 0) {
            busy--;
            return json({ error: { message: 'Quota exceeded for quota metric Read requests' } }, 429);
        }
        const u = new URL(url);
        if (u.pathname.endsWith('values:batchGet')) {
            const ranges = u.searchParams.getAll('ranges');
            const tabOf = (r) => r.slice(1, r.indexOf("'!")).replace(/''/g, "'");
            if (ranges.some((r) => !TABS.includes(tabOf(r))))
                return json({ error: { message: 'Unable to parse range' } }, 400);
            return json({
                valueRanges: ranges.map((range) => ({
                    range,
                    values: range.startsWith("'Tracking'!1:") ? [['Date', 'Weight (Kg)']]
                        : range.startsWith("'Tracking'") ? [['Date', 'Weight (Kg)'], [46000, 80]]
                            : range.startsWith("'Settings'") ? [['key', 'value', 'note']]
                                : [['Date']],
                })),
            });
        }
        // spreadsheets.get for the tab names.
        return json({ sheets: TABS.map((title) => ({ properties: { title } })) });
    }));
    return urls;
}
describe('reading the sheet', () => {
    beforeEach(() => {
        vi.resetModules();
        idb.clear();
        TABS = [...ALL];
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    it('reads the tab list, the header and one batch, then reuses the tab list', async () => {
        const urls = fakeApi();
        const { fetchSnapshot } = await import('../src/data/store');
        const snap = await fetchSnapshot('sheet-id-00000000000000000000');
        expect(urls).toHaveLength(3);
        expect(snap.header).toEqual([['Date', 'Weight (Kg)']]);
        expect(snap.tracking[1]).toEqual([46000, 80]);
        expect(snap.tabs).toEqual(ALL);
        const ranges = new URL(urls[2]).searchParams.getAll('ranges');
        expect(ranges).toContain("'Oura Daily'!A1:AZ");
        expect(ranges).toContain("'Fasts'!A1:I");
        // A refresh a moment later reuses the tab list: two requests.
        urls.length = 0;
        const again = await fetchSnapshot('sheet-id-00000000000000000000');
        expect(urls).toHaveLength(2);
        expect(again.tabs).toEqual(ALL);
    });
    it('never tries to add tabs that already exist', async () => {
        const urls = fakeApi();
        const { fetchSnapshot } = await import('../src/data/store');
        await fetchSnapshot('sheet-id-00000000000000000000');
        expect(urls.some((u) => u.includes(':batchUpdate'))).toBe(false);
    });
    it('reads the tab list again when a remembered tab has gone', async () => {
        const urls = fakeApi();
        const { fetchSnapshot } = await import('../src/data/store');
        await fetchSnapshot('sheet-id-00000000000000000000');
        TABS = ALL.filter((t) => t !== 'Fasts');
        urls.length = 0;
        const snap = await fetchSnapshot('sheet-id-00000000000000000000');
        expect(snap.tabs).not.toContain('Fasts');
        expect(urls).toHaveLength(5); // header + failed batch, then titles + header + batch
    });
    it('reads a tab Settings newly names with one extra request', async () => {
        const urls = fakeApi();
        const { fetchSnapshot } = await import('../src/data/store');
        // Last time Settings named no Fasts tab (pointed it elsewhere), so the first batch skips it.
        idb.set('hd.snapshot', { settingsRows: [['key', 'value'], ['tab.fasts', 'Elsewhere']], tabs: ALL, tabsReadAt: Date.now() });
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
