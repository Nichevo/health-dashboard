// Google sign-in with Google Identity Services. The OAuth client ID comes from
// the build environment (VITE_GOOGLE_CLIENT_ID), never the repo.
//
// Staying signed in: when the site's server function is set up
// (functions/api/auth), signing in uses Google's "code" flow once. The server
// keeps the long-lived refresh token in an encrypted cookie the page can't
// read, and hands out a fresh one-hour access token whenever the app asks, so
// opening the app hours or days later needs no tap.
//
// Without the server function (local development, or before its secret is
// set) it falls back to the browser-only token flow: a one-hour token and a
// tap to sign in again after that.
//
// The current access token is kept in this device's localStorage until it
// expires. Google only opens its sign-in window on a tap; it never pops up by
// itself.

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  // Read-only Drive access, used later for the archived export files.
  'https://www.googleapis.com/auth/drive.readonly',
  // Files this app creates and nothing else: bottle photos in a private folder.
  DRIVE_FILE_SCOPE,
].join(' ');

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  /** From the dashboard's server: when its login and the Google sign-in run out, in seconds. */
  login_until?: number;
  google_until?: number;
  error?: string;
  error_description?: string;
}

interface CodeResponse {
  code?: string;
  error?: string;
  error_description?: string;
}

interface CodeClient {
  requestCode: () => void;
}

interface TokenClient {
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type: string; message?: string }) => void;
  requestAccessToken: (o?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }) => TokenClient;
          initCodeClient: (cfg: {
            client_id: string;
            scope: string;
            ux_mode: 'popup';
            callback: (r: CodeResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }) => CodeClient;
        };
      };
    };
  }
}

let client: TokenClient | null = null;
let scriptPromise: Promise<void> | null = null;
const SIGNED_IN_FLAG = 'hd.signedInBefore';
const TOKEN_KEY = 'hd.token';
/** Set when the server holds a refresh token for this device. */
const KEPT_FLAG = 'hd.keptSignIn';

type StoredToken = { value: string; expiresAt: number; scope?: string };

function readStored(): StoredToken | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as StoredToken | null;
    return t && typeof t.value === 'string' && typeof t.expiresAt === 'number' && Date.now() < t.expiresAt ? t : null;
  } catch {
    return null;
  }
}

let token: StoredToken | null = readStored();

function keep(t: StoredToken | null): void {
  token = t;
  try {
    if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable: memory only */ }
}

/** Thrown when a token is needed but getting one would need a tap. */
export class NeedsSignIn extends Error {
  constructor(message = 'Sign in again to update from your sheet.') {
    super(message);
  }
}

/** The app is still signed in, but its server can't be reached (or didn't answer properly) right now. */
export class CantReach extends Error {
  constructor(message = "Can't reach the dashboard's sign-in right now. You're still signed in; it will try again by itself.") {
    super(message);
  }
}

export function clientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
}

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Google sign-in. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

async function getClient(): Promise<TokenClient> {
  if (client) return client;
  const id = clientId();
  if (!id) throw new Error('This build has no Google client ID. Set VITE_GOOGLE_CLIENT_ID (see docs/SETUP-GOOGLE.md).');
  await loadScript();
  client = window.google!.accounts.oauth2.initTokenClient({ client_id: id, scope: SCOPES, callback: () => {} });
  return client;
}

// ---------- staying signed in (server) ----------

/** 'off' once the server says it isn't set up, so this session stops asking. */
let server: 'unknown' | 'on' | 'off' = 'unknown';

const flag = (k: string, on?: boolean): boolean => {
  try {
    if (on === true) localStorage.setItem(k, '1');
    else if (on === false) localStorage.removeItem(k);
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};

class NotSetUp extends Error {}

const POST_TIMEOUT_MS = 20_000;

/**
 * Status used inside this file for "Cloudflare Access wants you to log in
 * again": the request was redirected to the Access login page instead of
 * reaching the server. Not a real server answer.
 */
const ACCESS_EXPIRED = 499;

/** Set when a request found the Cloudflare Access login has run out. */
let accessExpired = false;

/** Run just before the page goes away to the dashboard login, to keep what it would lose. */
const beforeLogin = new Set<() => void>();

/**
 * Sends the whole app through the Cloudflare Access login and back to the
 * page it was on. A plain fetch can't follow the Access login page, so the
 * app has to navigate there itself.
 */
function accessLogin(): never {
  for (const keepIt of beforeLogin) keepIt();
  beforeLogin.clear();
  const back = typeof location !== 'undefined' ? location.hash : '';
  location.assign(`/api/auth/login${back ? `?back=${encodeURIComponent(back)}` : ''}`);
  throw new Error('Opening the dashboard login. You will come straight back here.');
}

/** Whether the dashboard's login has run out, going by the last request to its server. */
export const loginRanOut = () => accessExpired;

/** What a request to the dashboard's own server told about that. With `renewNow` the page goes through the login by itself, when that's safe. */
export function noteLogin(ok: boolean, renewNow = false): void {
  accessExpired = !ok;
  if (!ok && renewNow) autoAccessLogin();
}

/** The dashboard's login, from a tap. `beforeLeaving` runs just before the page goes away. */
export function dashboardLogin(beforeLeaving?: () => void): never {
  if (beforeLeaving) beforeLogin.add(beforeLeaving);
  allowAutoLogin(true);
  return accessLogin();
}

/** Ends the dashboard's own login. The page goes away and comes back, and nothing logs in again until you do. */
export function dashboardLogout(): void {
  allowAutoLogin(false);
  location.assign(`/cdn-cgi/access/logout?returnTo=${encodeURIComponent(`${location.origin}/`)}`);
}

async function post(path: string, body?: unknown): Promise<Response | null> {
  // A request that never answers (phone asleep, signal lost) counts as "can't
  // reach the server", so nothing waits on it forever.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), POST_TIMEOUT_MS);
  try {
    // redirect: 'manual' so an expired Cloudflare Access login (a redirect to
    // its login page) reads as "can't renew now" instead of a confusing error.
    const res = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
      signal: ctl.signal,
      headers: { 'x-hd': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Read the body here, inside the time limit, so callers never wait on it.
    // A redirect (status 0 with redirect: 'manual') means the Cloudflare
    // Access login ran out: Access sent us to its login page.
    if (res.status === 0 || res.type === 'opaqueredirect') {
      accessExpired = true;
      return new Response(null, { status: ACCESS_EXPIRED });
    }
    accessExpired = false;
    const text = await res.text();
    const empty = res.status === 204 || res.status === 304;
    return new Response(empty ? null : text, { status: res.status, statusText: res.statusText, headers: res.headers });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const ENDS_KEY = 'hd.loginEnds';

/** When the logins behind the app run out (ms), as the server last said. `google` is set only when Google put an end on it. */
export interface LoginEnds { dashboard: number; google?: number }

export function loginEnds(): LoginEnds | null {
  try {
    const e = JSON.parse(localStorage.getItem(ENDS_KEY) ?? 'null') as LoginEnds | null;
    return e && typeof e.dashboard === 'number' ? e : null;
  } catch {
    return null;
  }
}

/** `fresh` is a new Google sign-in: an end noted for the old one no longer counts. */
function keepEnds(r: TokenResponse, fresh = false): void {
  if (!r.login_until) return;
  const google = r.google_until ? r.google_until * 1000 : fresh ? undefined : loginEnds()?.google;
  try { localStorage.setItem(ENDS_KEY, JSON.stringify({ dashboard: r.login_until * 1000, ...(google ? { google } : {}) })); } catch { /* storage unavailable */ }
}

function keepFrom(r: TokenResponse): string {
  keep({ value: r.access_token!, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000, scope: r.scope });
  flag(SIGNED_IN_FLAG, true);
  return r.access_token!;
}

let renewing: Promise<string | null> | null = null;

/** Why the last quiet renewal gave no token: the server couldn't be reached, or a sign-in is needed. */
let unreachable = false;

/** Waits before trying a failed renewal again. */
const RETRY_MS = [1_000, 3_000];
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * True once you've tapped or typed on the page since it opened (or since the
 * last save): leaving it now could lose something half filled in.
 */
let touched = false;
export function clearTouched(): void { touched = false; }
if (typeof document !== 'undefined' && document.addEventListener) {
  const touch = () => { touched = true; };
  document.addEventListener('input', touch, true);
  document.addEventListener('change', touch, true);
  document.addEventListener('click', (e) => {
    if ((e.target as Element | null)?.closest?.('button, summary, [role=button]')) touch();
  }, true);
  window.addEventListener('hashchange', clearTouched);
}

const AUTO_LOGIN_KEY = 'hd.accessAutoLogin';
const AUTO_LOGIN_GAP_MS = 10 * 60_000;

function allowAutoLogin(on: boolean): void {
  try { if (on) localStorage.removeItem(AUTO_LOGIN_KEY); else localStorage.setItem(AUTO_LOGIN_KEY, String(Number.MAX_SAFE_INTEGER)); } catch { /* storage unavailable */ }
}

/**
 * Renews the Cloudflare Access login without a tap when it's safe to leave
 * the page for a moment: not once you've tapped or typed something on it, and
 * at most once every 10 minutes so a login that really needs you can't loop. Access usually
 * renews silently and brings you straight back; if it needs you, its login
 * page shows instead.
 */
function autoAccessLogin(): void {
  if (typeof document === 'undefined' || document.visibilityState !== 'visible' || touched) return;
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
  try {
    const last = Number(localStorage.getItem(AUTO_LOGIN_KEY) || 0);
    if (Date.now() - last < AUTO_LOGIN_GAP_MS) return;
    localStorage.setItem(AUTO_LOGIN_KEY, String(Date.now()));
  } catch {
    return;
  }
  try { accessLogin(); } catch { /* navigating away */ }
}

/** Asks the server for a token, trying again when it can't be reached or has a passing problem. */
async function postToken(): Promise<Response | null> {
  const started = Date.now();
  for (let i = 0; ; i++) {
    const res = await post('token');
    const passing = !res || res.status === 403 || res.status === 429 || (res.status >= 500 && res.status !== 501);
    // A slow failure already took long enough: only quick ones are tried again.
    if (!passing || i >= RETRY_MS.length || Date.now() - started > 8_000 || (typeof navigator !== 'undefined' && !navigator.onLine)) return passing ? null : res;
    await wait(RETRY_MS[i]);
  }
}

/** A fresh token from the server without a tap, or null (`unreachable` says why). One request at a time. */
function renew(): Promise<string | null> {
  if (server === 'off' || !flag(KEPT_FLAG)) { unreachable = false; return Promise.resolve(null); }
  if (typeof navigator !== 'undefined' && !navigator.onLine) { unreachable = true; return Promise.resolve(null); }
  renewing ??= (async () => {
    const res = await postToken();
    // No proper answer says nothing about the sign-in itself, so it's kept.
    unreachable = !res;
    if (!res) return null;
    if (res.status === ACCESS_EXPIRED) { autoAccessLogin(); return null; }
    if (res.status === 501) { server = 'off'; return null; }
    if (res.status === 401) { flag(KEPT_FLAG, false); return null; }
    const r = (await res.json().catch(() => ({}))) as TokenResponse;
    if (!res.ok || !r.access_token) { unreachable = true; return null; }
    server = 'on';
    keepEnds(r);
    return keepFrom(r);
  })().finally(() => { renewing = null; });
  return renewing;
}

let codeClient: CodeClient | null = null;
let onCode: ((r: CodeResponse) => void) | null = null;
let onCodeError: ((e: { type: string; message?: string }) => void) | null = null;

async function getCodeClient(): Promise<CodeClient> {
  if (codeClient) return codeClient;
  const id = clientId();
  if (!id) throw new Error('This build has no Google client ID. Set VITE_GOOGLE_CLIENT_ID (see docs/SETUP-GOOGLE.md).');
  await loadScript();
  codeClient = window.google!.accounts.oauth2.initCodeClient({
    client_id: id,
    scope: SCOPES,
    ux_mode: 'popup',
    callback: (r) => onCode?.(r),
    error_callback: (e) => onCodeError?.(e),
  });
  return codeClient;
}

/** Sign in once with the code flow; the server keeps it. Must start from a tap. */
async function codeSignIn(): Promise<string> {
  const c = await getCodeClient();
  const code = await new Promise<string>((resolve, reject) => {
    onCode = (r) => (r.code ? resolve(r.code) : reject(new Error(r.error_description || r.error || 'Sign-in failed')));
    onCodeError = (e) => reject(new Error(e.message || e.type || 'Sign-in was closed'));
    c.requestCode();
  });
  const res = await post('exchange', { code });
  if (!res) throw new Error('Could not reach the dashboard server. Check your connection.');
  if (res.status === ACCESS_EXPIRED) accessLogin();
  if (res.status === 501) { server = 'off'; throw new NotSetUp(); }
  const body = (await res.json().catch(() => ({}))) as TokenResponse & { message?: string; kept?: boolean };
  if (!res.ok || !body.access_token) {
    if (body.message || body.error) throw new Error(body.message || body.error);
    throw new Error(res.status >= 500
      ? `The dashboard server didn't answer properly (${res.status}). Try again in a minute.`
      : `Sign-in failed (${res.status})`);
  }
  server = 'on';
  flag(KEPT_FLAG, body.kept !== false);
  keepEnds(body, true);
  return keepFrom(body);
}

/** The old browser-only sign-in: a one-hour token, no refresh. */
async function tokenSignIn(): Promise<string> {
  const c = await getClient();
  return new Promise((resolve, reject) => {
    c.callback = (r) => {
      if (r.error || !r.access_token) {
        reject(new Error(r.error_description || r.error || 'Sign-in failed'));
        return;
      }
      resolve(keepFrom(r));
    };
    c.error_callback = (e) => reject(new Error(e.message || e.type || 'Sign-in was closed'));
    c.requestAccessToken({ prompt: !hasSignedInBefore() ? 'consent' : '' });
  });
}

/** Load Google's sign-in script ahead of time, so a later tap opens the window straight away. */
export function warmUp(): void {
  if (clientId()) void (server === 'off' ? getClient() : getCodeClient()).catch(() => {});
}

/**
 * Gets an access token. A still-valid token is reused; otherwise the server
 * renews it quietly when it can. If that isn't possible, interactive=false
 * throws NeedsSignIn instead of opening a window; call it with
 * interactive=true only from a tap. When the server that holds the sign-in
 * can't be reached it throws CantReach either way: signing in again wouldn't
 * help. `beforeLeaving` runs if the whole page has to go through the
 * dashboard login, so a save can be kept until you're back.
 */
export async function getToken(interactive = false, beforeLeaving?: () => void): Promise<string> {
  if (token && Date.now() < token.expiresAt - 60_000) return token.value;
  if (beforeLeaving) beforeLogin.add(beforeLeaving);
  try {
    const renewed = await renew();
    if (renewed) return renewed;
    if (unreachable) throw new CantReach();
    if (!interactive) throw new NeedsSignIn();
    signingIn ??= tapSignIn().finally(() => { signingIn = null; });
    return await signingIn;
  } finally {
    if (beforeLeaving) beforeLogin.delete(beforeLeaving);
  }
}

/** One Google window at a time, however many saves are waiting for it. */
let signingIn: Promise<string> | null = null;

async function tapSignIn(): Promise<string> {
  allowAutoLogin(true);
  // The dashboard's own login ran out: renew it first, or Google's sign-in
  // would only fail at the last step.
  if (accessExpired) accessLogin();
  if (server !== 'off') {
    try {
      return await codeSignIn();
    } catch (e) {
      if (!(e instanceof NotSetUp)) throw e;
    }
  }
  return tokenSignIn();
}

/**
 * Whether the current sign-in includes a scope: true or false when Google said
 * which scopes it granted, null when that isn't known (no token yet).
 */
export function hasScope(scope: string): boolean | null {
  if (!token || token.scope == null) return null;
  return token.scope.split(' ').includes(scope);
}

/**
 * Signs in again from a tap, so Google can ask for access added since the
 * last sign-in (such as Drive for photos). Keeps the server sign-in when it's set up.
 */
export async function signInForMoreAccess(): Promise<string> {
  if (server !== 'off') {
    try {
      return await codeSignIn();
    } catch (e) {
      if (!(e instanceof NotSetUp)) throw e;
    }
  }
  return tokenSignIn();
}

/**
 * Whether a token is in hand or the server could renew one without a tap:
 * 'ok', 'unreachable' (still signed in, no answer right now) or 'needed'.
 */
export async function quietSignIn(): Promise<'ok' | 'unreachable' | 'needed'> {
  try {
    await getToken(false);
    return 'ok';
  } catch (e) {
    return e instanceof CantReach ? 'unreachable' : 'needed';
  }
}

export function hasSignedInBefore(): boolean {
  return flag(SIGNED_IN_FLAG);
}

export function isSignedIn(): boolean {
  return !!token && Date.now() < token.expiresAt - 60_000;
}

/** Signed in, or offline with a sign-in the server can renew once it's reached. */
export function staysSignedIn(): boolean {
  return isSignedIn() || (server !== 'off' && flag(KEPT_FLAG) && !accessExpired);
}

/** Forget the token, e.g. after Google rejects it. */
export function dropToken(): void {
  keep(null);
}

/**
 * Signs out on this device only. The permission isn't withdrawn with Google:
 * that would sign out every other device and the phone widgets too.
 */
export function signOut(): void {
  if (flag(KEPT_FLAG)) void post('signout');
  keep(null);
  flag(KEPT_FLAG, false);
  flag(SIGNED_IN_FLAG, false);
  try { localStorage.removeItem(ENDS_KEY); } catch { /* storage unavailable */ }
}
