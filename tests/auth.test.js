import { beforeEach, describe, expect, it, vi } from 'vitest';
// A tiny in-memory localStorage so the auth module can run under node.
function fakeStorage() {
    const m = new Map();
    return {
        getItem: (k) => m.get(k) ?? null,
        setItem: (k, v) => void m.set(k, v),
        removeItem: (k) => void m.delete(k),
    };
}
describe('sign-in token', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.stubGlobal('localStorage', fakeStorage());
    });
    it('reuses a stored, unexpired token after a reload without asking again', async () => {
        localStorage.setItem('hd.token', JSON.stringify({ value: 'tok', expiresAt: Date.now() + 30 * 60_000 }));
        const auth = await import('../src/google/auth');
        expect(auth.isSignedIn()).toBe(true);
        await expect(auth.getToken(false)).resolves.toBe('tok');
    });
    it('never opens a sign-in window by itself once the token has expired', async () => {
        localStorage.setItem('hd.token', JSON.stringify({ value: 'old', expiresAt: Date.now() - 1000 }));
        const auth = await import('../src/google/auth');
        expect(auth.isSignedIn()).toBe(false);
        await expect(auth.getToken(false)).rejects.toBeInstanceOf(auth.NeedsSignIn);
    });
    it('forgets the token when Google rejects it', async () => {
        localStorage.setItem('hd.token', JSON.stringify({ value: 'tok', expiresAt: Date.now() + 30 * 60_000 }));
        const auth = await import('../src/google/auth');
        auth.dropToken();
        expect(auth.isSignedIn()).toBe(false);
        expect(localStorage.getItem('hd.token')).toBeNull();
    });
});
