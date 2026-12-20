import { afterEach, describe, expect, it, vi } from 'vitest';
// A request that never answers (a phone put to sleep mid-download) must end
// with an error instead of leaving a save on "Saving…" for good.
vi.mock('../src/google/auth', () => ({
    getToken: async () => 'tok',
    dropToken: () => { },
    NeedsSignIn: class extends Error {
    },
}));
import { REQUEST_TIMEOUT_MS, SheetsTimeout, append, batchGet } from '../src/google/sheets';
const never = (_url, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
describe('request time limit', () => {
    it('a read that never answers ends with a clear error', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('fetch', vi.fn(never));
        const p = batchGet('sheet', ["'Tracking'!A1:B2"]);
        const seen = expect(p).rejects.toBeInstanceOf(SheetsTimeout);
        await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
        await seen;
    });
    it('a write that never answers ends too', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('fetch', vi.fn(never));
        const p = append('sheet', "'Exercise log'!A:F", [['2026-01-01', 'x', 1]]);
        const seen = expect(p).rejects.toThrow(/did not answer in time/);
        await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
        await seen;
    });
    it('normal answers still come through', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ valueRanges: [{ range: 'r', values: [[1]] }] }), { status: 200 })));
        expect(await batchGet('sheet', ['r'])).toEqual([{ range: 'r', values: [[1]] }]);
    });
});
