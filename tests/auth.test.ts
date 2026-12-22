import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A tiny in-memory localStorage so the auth module can run under node.
function fakeStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('sign-in token', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('localStorage', fakeStorage());
    vi.stubGlobal('navigator', { onLine: true });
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

  const kept = () => {
    localStorage.setItem('hd.keptSignIn', '1');
    localStorage.setItem('hd.signedInBefore', '1');
  };
  /** Runs `p` while skipping the waits between tries. */
  const quick = async <T>(p: Promise<T>): Promise<T> => {
    const done = p.then((v) => ({ v }), (e) => ({ e }));
    await vi.runAllTimersAsync();
    const r = await done as { v?: T; e?: unknown };
    if ('e' in r) throw r.e;
    return r.v as T;
  };

  it('stays signed in when the server cannot be reached, and never opens Google for it', async () => {
    vi.useFakeTimers();
    kept();
    let calls = 0;
    vi.stubGlobal('fetch', async () => { calls++; throw new TypeError('Failed to fetch'); });
    const auth = await import('../src/google/auth');
    expect(await quick(auth.quietSignIn())).toBe('unreachable');
    expect(calls).toBe(3);
    await expect(quick(auth.getToken(true))).rejects.toBeInstanceOf(auth.CantReach);
    expect(auth.staysSignedIn()).toBe(true);
    expect(localStorage.getItem('hd.keptSignIn')).toBe('1');
  });

  it('gets over a passing server error by itself', async () => {
    vi.useFakeTimers();
    kept();
    let calls = 0;
    vi.stubGlobal('fetch', async () => (++calls === 1 ? new Response('{}', { status: 502 }) : new Response(JSON.stringify({ access_token: 'new', expires_in: 3600 }))));
    const auth = await import('../src/google/auth');
    expect(await quick(auth.getToken(false))).toBe('new');
  });

  it('asks for a sign-in only when the server says the sign-in is gone', async () => {
    kept();
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    const auth = await import('../src/google/auth');
    expect(await auth.quietSignIn()).toBe('needed');
    expect(auth.staysSignedIn()).toBe(false);
  });

  describe('when the dashboard login has run out', () => {
    let went: string[];
    let fire: Record<string, (e: unknown) => void>;
    beforeEach(() => {
      kept();
      went = [];
      fire = {};
      vi.stubGlobal('location', { hash: '#/track', assign: (u: string) => went.push(u) });
      vi.stubGlobal('window', { addEventListener: (k: string, f: (e: unknown) => void) => { fire[k] = f; } });
      vi.stubGlobal('document', { visibilityState: 'visible', activeElement: null, addEventListener: (k: string, f: (e: unknown) => void) => { fire[k] = f; } });
      vi.stubGlobal('fetch', async () => ({ status: 0, type: 'opaqueredirect' }));
    });

    it('renews it by itself and comes back to the same page', async () => {
      const auth = await import('../src/google/auth');
      expect(await auth.quietSignIn()).toBe('needed');
      expect(went).toEqual(['/api/auth/login?back=%23%2Ftrack']);
    });

    it('waits for a tap once something on the page has been touched', async () => {
      const auth = await import('../src/google/auth');
      fire.input({});
      expect(await auth.quietSignIn()).toBe('needed');
      expect(went).toEqual([]);
    });

    it('keeps what you were saving before it leaves the page', async () => {
      const auth = await import('../src/google/auth');
      fire.input({});
      const order: string[] = [];
      vi.stubGlobal('location', { hash: '#/track', assign: () => order.push('left') });
      await expect(auth.getToken(true, () => order.push('kept'))).rejects.toThrow(/dashboard login/);
      expect(order).toEqual(['kept', 'left']);
    });
  });
});

describe('a save kept over the login', () => {
  beforeEach(() => vi.stubGlobal('localStorage', fakeStorage()));

  it('comes back once, with left-out arguments still left out', async () => {
    const { keepForAfterLogin, takeAfterLogin } = await import('../src/data/afterLogin');
    keepForAfterLogin({ name: 'saveFast', args: [{ start: 1 }, undefined] });
    expect(takeAfterLogin()).toMatchObject({ name: 'saveFast', args: [{ start: 1 }] });
    expect(takeAfterLogin()).toBeNull();
    keepForAfterLogin({ name: 'finishBottle', args: [{ id: 'b' }, null] });
    expect(takeAfterLogin()?.args).toEqual([{ id: 'b' }, null]);
  });
});
