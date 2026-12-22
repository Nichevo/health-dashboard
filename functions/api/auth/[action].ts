import { AccessUnavailable, accessSession, b64urlBytes, type AccessEnv, type AccessSession } from '../../../server/access';

// Cloudflare Pages Function: keeps you signed in to Google.
//
// Google's browser-only sign-in lasts an hour and can't renew itself, so the
// app used to ask for a tap every time it was opened after an hour. Here the
// app signs in once with Google's "code" flow; this function swaps the code
// for a long-lived Google refresh token and hands the app one-hour access
// tokens from it whenever it asks.
//
// - The refresh token is kept only on your device, inside a cookie the page's
//   scripts can't read (HttpOnly, Secure, SameSite=Strict, this site only),
//   encrypted (AES-GCM) with a key derived from the OAuth client secret.
//   Nothing is stored on Cloudflare.
// - The encryption is tied to your Cloudflare Access identity, so the cookie
//   is useless without your Access login and the server's secret.
// - Every route needs a verified Access login (ACCESS_TEAM_DOMAIN and
//   ACCESS_AUD set) and a same-origin request.
// - GOOGLE_CLIENT_SECRET is a Cloudflare secret; it never reaches the browser
//   or the repo. Without it these routes answer 501 and the app falls back to
//   the old hourly sign-in.
//
// POST /api/auth/exchange  { code }  -> { access_token, expires_in, login_until, google_until? }  (sets the cookie)
// POST /api/auth/token                -> { access_token, expires_in, login_until, google_until? }  (401 if you need to sign in)
// POST /api/auth/signout              -> {}                            (clears the cookie, this device only)
// GET  /api/auth/login?back=#/...      -> 302 back into the app
//   The app opens this page when its Cloudflare Access login has run out
//   (Access answers the app's requests with a redirect to its login page,
//   which a fetch can't follow). Opening it as a page lets Access show its
//   login; once through, this sends you straight back to where you were.

/** Back into the app after the Access login. Only a hash route on this site. */
export function onRequestGet({ request }: Ctx): Response {
  const url = new URL(request.url);
  const back = url.searchParams.get('back') ?? '';
  const safe = /^#\/[\w\-/~.%?=&]*$/.test(back) ? back : '';
  return new Response(null, { status: 302, headers: { location: `${url.origin}/${safe}`, 'cache-control': 'no-store' } });
}

interface Env extends AccessEnv {
  GOOGLE_CLIENT_SECRET?: string;
  /** Optional; the build's VITE_GOOGLE_CLIENT_ID is used when not set. */
  GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

interface Ctx { request: Request; env: Env; params: { action?: string | string[] } }

const COOKIE = '__Host-hd_rt';
const COOKIE_DAYS = 400; // the longest a browser keeps a cookie
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

const setCookie = (value: string) => `${COOKIE}=${value}; Path=/; Max-Age=${COOKIE_DAYS * 86_400}; Secure; HttpOnly; SameSite=Strict`;
const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;

function readCookie(request: Request): string | null {
  const raw = request.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=') || null;
  }
  return null;
}

// ---------- encryption ----------

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function keyFor(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('health-dashboard'), info: new TextEncoder().encode('refresh-token-cookie v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(secret: string, who: string, refreshToken: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(who) }, await keyFor(secret), new TextEncoder().encode(refreshToken)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

async function open(secret: string, who: string, sealed: string): Promise<string | null> {
  try {
    const bytes = b64urlBytes(sealed);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(who) }, await keyFor(secret), bytes.slice(12));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

// ---------- Google ----------

interface GoogleToken { access_token?: string; expires_in?: number; refresh_token?: string; /** Only when the sign-in has an end, e.g. 7 days in Testing mode. */ refresh_token_expires_in?: number; scope?: string; error?: string; error_description?: string }

async function google(form: Record<string, string>): Promise<{ status: number; body: GoogleToken }> {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form) });
  let body: GoogleToken = {};
  try { body = (await res.json()) as GoogleToken; } catch { /* keep empty */ }
  return { status: res.status, body };
}

// ---------- routes ----------

export async function onRequestPost({ request, env, params }: Ctx): Promise<Response> {
  const action = Array.isArray(params.action) ? params.action[0] : params.action;
  const clientId = (env.GOOGLE_CLIENT_ID || env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const secret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!secret || !clientId || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return json({ error: 'not_set_up' }, 501);

  // Same-origin only: the page sends this header, which another site can't
  // add without a preflight that this function never approves.
  const origin = request.headers.get('origin');
  if (request.headers.get('x-hd') !== '1' || (origin && origin !== new URL(request.url).origin)) return json({ error: 'forbidden' }, 403);

  let session: AccessSession | null;
  try {
    session = await accessSession(request, env);
  } catch (e) {
    // The login couldn't be checked just now: a passing problem, not a refusal.
    if (e instanceof AccessUnavailable) return json({ error: 'try_again', message: 'Could not check the dashboard login. Try again in a minute.' }, 503);
    throw e;
  }
  if (!session) return json({ error: 'access' }, 403);
  const { who } = session;
  /** When the two logins run out, for the Status page. */
  const ends = (g: GoogleToken) => ({
    login_until: session.until,
    ...(g.refresh_token_expires_in ? { google_until: Math.floor(Date.now() / 1000) + g.refresh_token_expires_in } : {}),
  });

  if (action === 'exchange') {
    let code = '';
    try { code = String(((await request.json()) as { code?: unknown }).code ?? ''); } catch { /* empty */ }
    if (!code || code.length > 2048) return json({ error: 'bad_request' }, 400);
    const { status, body } = await google({ code, client_id: clientId, client_secret: secret, redirect_uri: 'postmessage', grant_type: 'authorization_code' });
    if (status !== 200 || !body.access_token) return json({ error: body.error || 'exchange_failed', message: body.error_description }, 400);
    if (!(body.scope ?? '').split(' ').includes(SHEETS_SCOPE)) return json({ error: 'scope', message: 'Allow access to your Google Sheets to use the dashboard.' }, 400);
    const answer = { access_token: body.access_token, expires_in: body.expires_in ?? 3600, scope: body.scope, ...ends(body) };
    if (!body.refresh_token) {
      // Google issues a refresh token whenever it shows its consent screen,
      // which the app's sign-in always asks for. If one is ever missing, the
      // hour's token still works, and an earlier cookie keeps renewing. The
      // permission is never withdrawn to force a new one: that would sign out
      // every other device and the phone widgets.
      const sealed = readCookie(request);
      return json({ ...answer, kept: !!(sealed && (await open(secret, who, sealed))) });
    }
    return json({ ...answer, kept: true }, 200, { 'set-cookie': setCookie(await seal(secret, who, body.refresh_token)) });
  }

  if (action === 'token') {
    const sealed = readCookie(request);
    const refresh = sealed ? await open(secret, who, sealed) : null;
    if (!refresh) return json({ error: 'sign_in' }, 401, sealed ? { 'set-cookie': clearCookie } : {});
    const { status, body } = await google({ refresh_token: refresh, client_id: clientId, client_secret: secret, grant_type: 'refresh_token' });
    if (status === 200 && body.access_token) return json({ access_token: body.access_token, expires_in: body.expires_in ?? 3600, scope: body.scope, ...ends(body) });
    // Revoked, expired (e.g. 7 days in Testing mode) or the password changed.
    if (body.error === 'invalid_grant') return json({ error: 'sign_in' }, 401, { 'set-cookie': clearCookie });
    return json({ error: 'google', message: body.error_description || `Google answered ${status}` }, 502);
  }

  // This device only. Revoking the token with Google would withdraw the whole
  // permission and sign out every other device and the phone widgets.
  if (action === 'signout') return json({}, 200, { 'set-cookie': clearCookie });

  return json({ error: 'not_found' }, 404);
}
