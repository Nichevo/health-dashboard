import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Loaded afresh for each test, so Access keys kept by one don't reach the next.
let onRequestPost: typeof import('../functions/api/auth/[action]').onRequestPost;
beforeEach(async () => {
  vi.resetModules();
  ({ onRequestPost } = await import('../functions/api/auth/[action]'));
});

// The sign-in server function, with Cloudflare Access and Google faked.

const TEAM = 'team.example.com';
const AUD = 'aud-123';
const b64url = (b: Uint8Array | string) =>
  btoa(String.fromCharCode(...(typeof b === 'string' ? new TextEncoder().encode(b) : b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function accessSetup(sub = 'user-1') {
  const pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const h = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
  const p = b64url(JSON.stringify({ aud: [AUD], exp: Math.floor(Date.now() / 1000) + 600, iss: `https://${TEAM}`, sub }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`)));
  return { jwt: `${h}.${p}.${b64url(sig)}`, jwk };
}

const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, GOOGLE_CLIENT_SECRET: 'shh', VITE_GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com' };

function fakeFetch(jwk: JsonWebKey, google: (form: URLSearchParams) => unknown, status = 200) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(String(url));
    if (String(url).endsWith('/cdn-cgi/access/certs')) return new Response(JSON.stringify({ keys: [jwk] }));
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify(google(new URLSearchParams(String(init?.body)))), { status });
    return new Response('{}');
  });
  return calls;
}

const req = (action: string, jwt: string, opts: { body?: unknown; cookie?: string; header?: boolean } = {}) => ({
  request: new Request(`https://health.example.com/api/auth/${action}`, {
    method: 'POST',
    headers: { 'cf-access-jwt-assertion': jwt, origin: 'https://health.example.com', ...(opts.header === false ? {} : { 'x-hd': '1' }), ...(opts.cookie ? { cookie: opts.cookie } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }),
  env,
  params: { action },
});

const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0];

afterEach(() => vi.unstubAllGlobals());

describe('sign-in server function', () => {
  it('says it is not set up without the client secret', async () => {
    const r = await onRequestPost({ ...req('token', 'x'), env: { ...env, GOOGLE_CLIENT_SECRET: '' } });
    expect(r.status).toBe(501);
  });

  it('refuses requests without the app header or a valid Access login', async () => {
    const { jwt, jwk } = await accessSetup();
    fakeFetch(jwk, () => ({}));
    expect((await onRequestPost(req('token', jwt, { header: false }))).status).toBe(403);
    expect((await onRequestPost(req('token', 'not.a.jwt'))).status).toBe(403);
  });

  it('keeps the refresh token in an encrypted cookie and renews from it', async () => {
    const { jwt, jwk } = await accessSetup();
    fakeFetch(jwk, (f) =>
      f.get('grant_type') === 'authorization_code'
        ? { access_token: 'a1', expires_in: 3600, refresh_token: 'refresh-secret', scope: 'https://www.googleapis.com/auth/spreadsheets' }
        : f.get('refresh_token') === 'refresh-secret' ? { access_token: 'a2', expires_in: 3599 } : { error: 'invalid_grant' },
    );
    const ex = await onRequestPost(req('exchange', jwt, { body: { code: 'c' } }));
    expect(ex.status).toBe(200);
    expect(((await ex.json()) as { access_token: string }).access_token).toBe('a1');
    const set = ex.headers.get('set-cookie') ?? '';
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Strict/);
    expect(set).not.toContain('refresh-secret');

    const t = await onRequestPost(req('token', jwt, { cookie: cookieOf(ex) }));
    expect(t.status).toBe(200);
    expect(((await t.json()) as { access_token: string }).access_token).toBe('a2');
  });

  it("won't open the cookie under another Access identity", async () => {
    const a = await accessSetup('user-1');
    fakeFetch(a.jwk, () => ({ access_token: 'a1', refresh_token: 'r', scope: 'https://www.googleapis.com/auth/spreadsheets' }));
    const ex = await onRequestPost(req('exchange', a.jwt, { body: { code: 'c' } }));
    const b = await accessSetup('user-2');
    fakeFetch(b.jwk, () => ({ access_token: 'a2' }));
    const t = await onRequestPost(req('token', b.jwt, { cookie: cookieOf(ex) }));
    expect(t.status).toBe(401);
  });

  it('never withdraws the permission with Google, which would sign out other devices', async () => {
    const { jwt, jwk } = await accessSetup();
    const calls = fakeFetch(jwk, () => ({ access_token: 'a1', scope: 'https://www.googleapis.com/auth/spreadsheets' }));
    // No refresh token this time: the hour's token still works, and the app is told it isn't kept.
    const ex = await onRequestPost(req('exchange', jwt, { body: { code: 'c' } }));
    expect(ex.status).toBe(200);
    expect(await ex.json()).toMatchObject({ access_token: 'a1', kept: false });
    expect(ex.headers.get('set-cookie')).toBeNull();
    const out = await onRequestPost(req('signout', jwt));
    expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect(calls.some((u) => u.includes('/revoke'))).toBe(false);
  });

  it("answers 'try again' rather than 'signed out' when the login can't be checked", async () => {
    const { jwt } = await accessSetup();
    vi.stubGlobal('fetch', async () => { throw new TypeError('network'); });
    const r = await onRequestPost({ ...req('token', jwt), env: { ...env, ACCESS_TEAM_DOMAIN: TEAM } });
    expect(r.status).toBe(503);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('clears the cookie when Google says the sign-in has expired', async () => {
    const { jwt, jwk } = await accessSetup();
    fakeFetch(jwk, (f) => (f.get('grant_type') === 'authorization_code' ? { access_token: 'a1', refresh_token: 'r', scope: 'https://www.googleapis.com/auth/spreadsheets' } : { error: 'invalid_grant' }));
    const ex = await onRequestPost(req('exchange', jwt, { body: { code: 'c' } }));
    const t = await onRequestPost(req('token', jwt, { cookie: cookieOf(ex) }));
    expect(t.status).toBe(401);
    expect(t.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });
});
