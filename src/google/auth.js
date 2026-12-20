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
let client = null;
let scriptPromise = null;
const SIGNED_IN_FLAG = 'hd.signedInBefore';
const TOKEN_KEY = 'hd.token';
/** Set when the server holds a refresh token for this device. */
const KEPT_FLAG = 'hd.keptSignIn';
function readStored() {
    try {
        const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null');
        return t && typeof t.value === 'string' && typeof t.expiresAt === 'number' && Date.now() < t.expiresAt ? t : null;
    }
    catch {
        return null;
    }
}
let token = readStored();
function keep(t) {
    token = t;
    try {
        if (t)
            localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
        else
            localStorage.removeItem(TOKEN_KEY);
    }
    catch { /* storage unavailable: memory only */ }
}
/** Thrown when a token is needed but getting one would need a tap. */
export class NeedsSignIn extends Error {
    constructor() {
        super('Sign in again to update from your sheet.');
    }
}
export function clientId() {
    return import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
}
function loadScript() {
    if (window.google?.accounts?.oauth2)
        return Promise.resolve();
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
async function getClient() {
    if (client)
        return client;
    const id = clientId();
    if (!id)
        throw new Error('This build has no Google client ID. Set VITE_GOOGLE_CLIENT_ID (see docs/SETUP-GOOGLE.md).');
    await loadScript();
    client = window.google.accounts.oauth2.initTokenClient({ client_id: id, scope: SCOPES, callback: () => { } });
    return client;
}
// ---------- staying signed in (server) ----------
/** 'off' once the server says it isn't set up, so this session stops asking. */
let server = 'unknown';
const flag = (k, on) => {
    try {
        if (on === true)
            localStorage.setItem(k, '1');
        else if (on === false)
            localStorage.removeItem(k);
        return localStorage.getItem(k) === '1';
    }
    catch {
        return false;
    }
};
class NotSetUp extends Error {
}
const POST_TIMEOUT_MS = 20_000;
/**
 * Status used inside this file for "Cloudflare Access wants you to log in
 * again": the request was redirected to the Access login page instead of
 * reaching the server. Not a real server answer.
 */
const ACCESS_EXPIRED = 499;
/** Set when a request found the Cloudflare Access login has run out. */
let accessExpired = false;
/**
 * Sends the whole app through the Cloudflare Access login and back to the
 * page it was on. Only from a tap. A plain fetch can't follow the Access
 * login page, so the app has to navigate there itself.
 */
function accessLogin() {
    const back = typeof location !== 'undefined' ? location.hash : '';
    location.assign(`/api/auth/login${back ? `?back=${encodeURIComponent(back)}` : ''}`);
    throw new Error('Opening the dashboard login. You will come straight back here.');
}
async function post(path, body) {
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
    }
    catch {
        return null;
    }
    finally {
        clearTimeout(timer);
    }
}
function keepFrom(r) {
    keep({ value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000, scope: r.scope });
    flag(SIGNED_IN_FLAG, true);
    return r.access_token;
}
let renewing = null;
/** A fresh token from the server without a tap, or null. One request at a time. */
function renew() {
    if (server === 'off' || !flag(KEPT_FLAG) || (typeof navigator !== 'undefined' && !navigator.onLine))
        return Promise.resolve(null);
    renewing ??= (async () => {
        const res = await post('token');
        if (!res)
            return null;
        if (res.status === 501) {
            server = 'off';
            return null;
        }
        if (res.status === 401) {
            flag(KEPT_FLAG, false);
            return null;
        }
        if (!res.ok)
            return null;
        server = 'on';
        const r = (await res.json());
        return r.access_token ? keepFrom(r) : null;
    })().finally(() => { renewing = null; });
    return renewing;
}
let codeClient = null;
let onCode = null;
let onCodeError = null;
async function getCodeClient() {
    if (codeClient)
        return codeClient;
    const id = clientId();
    if (!id)
        throw new Error('This build has no Google client ID. Set VITE_GOOGLE_CLIENT_ID (see docs/SETUP-GOOGLE.md).');
    await loadScript();
    codeClient = window.google.accounts.oauth2.initCodeClient({
        client_id: id,
        scope: SCOPES,
        ux_mode: 'popup',
        callback: (r) => onCode?.(r),
        error_callback: (e) => onCodeError?.(e),
    });
    return codeClient;
}
/** Sign in once with the code flow; the server keeps it. Must start from a tap. */
async function codeSignIn() {
    const c = await getCodeClient();
    const code = await new Promise((resolve, reject) => {
        onCode = (r) => (r.code ? resolve(r.code) : reject(new Error(r.error_description || r.error || 'Sign-in failed')));
        onCodeError = (e) => reject(new Error(e.message || e.type || 'Sign-in was closed'));
        c.requestCode();
    });
    const res = await post('exchange', { code });
    if (!res)
        throw new Error('Could not reach the dashboard server. Check your connection.');
    if (res.status === ACCESS_EXPIRED)
        accessLogin();
    if (res.status === 501) {
        server = 'off';
        throw new NotSetUp();
    }
    const body = (await res.json().catch(() => ({})));
    if (!res.ok || !body.access_token) {
        if (body.message || body.error)
            throw new Error(body.message || body.error);
        throw new Error(res.status >= 500
            ? `The dashboard server didn't answer properly (${res.status}). Try again in a minute.`
            : `Sign-in failed (${res.status})`);
    }
    server = 'on';
    flag(KEPT_FLAG, true);
    return keepFrom(body);
}
/** The old browser-only sign-in: a one-hour token, no refresh. */
async function tokenSignIn() {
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
export function warmUp() {
    if (clientId())
        void (server === 'off' ? getClient() : getCodeClient()).catch(() => { });
}
/**
 * Gets an access token. A still-valid token is reused; otherwise the server
 * renews it quietly when it can. If that isn't possible, interactive=false
 * throws NeedsSignIn instead of opening a window; call it with
 * interactive=true only from a tap.
 */
export async function getToken(interactive = false) {
    if (token && Date.now() < token.expiresAt - 60_000)
        return token.value;
    const renewed = await renew();
    if (renewed)
        return renewed;
    if (!interactive)
        throw new NeedsSignIn();
    // The dashboard's own login ran out: renew it first, or Google's sign-in
    // would only fail at the last step.
    if (accessExpired)
        accessLogin();
    if (server !== 'off') {
        try {
            return await codeSignIn();
        }
        catch (e) {
            if (!(e instanceof NotSetUp))
                throw e;
        }
    }
    return tokenSignIn();
}
/**
 * Whether the current sign-in includes a scope: true or false when Google said
 * which scopes it granted, null when that isn't known (no token yet).
 */
export function hasScope(scope) {
    if (!token || token.scope == null)
        return null;
    return token.scope.split(' ').includes(scope);
}
/**
 * Signs in again from a tap, so Google can ask for access added since the
 * last sign-in (such as Drive for photos). Keeps the server sign-in when it's set up.
 */
export async function signInForMoreAccess() {
    if (server !== 'off') {
        try {
            return await codeSignIn();
        }
        catch (e) {
            if (!(e instanceof NotSetUp))
                throw e;
        }
    }
    return tokenSignIn();
}
/** True when a token is in hand or the server could renew one without a tap. */
export async function canGetToken() {
    try {
        await getToken(false);
        return true;
    }
    catch {
        return false;
    }
}
export function hasSignedInBefore() {
    return flag(SIGNED_IN_FLAG);
}
export function isSignedIn() {
    return !!token && Date.now() < token.expiresAt - 60_000;
}
/** Forget the token, e.g. after Google rejects it. */
export function dropToken() {
    keep(null);
}
export function signOut() {
    if (flag(KEPT_FLAG))
        void post('signout');
    else if (token && window.google)
        window.google.accounts.oauth2.revoke(token.value);
    keep(null);
    flag(KEPT_FLAG, false);
    flag(SIGNED_IN_FLAG, false);
}
