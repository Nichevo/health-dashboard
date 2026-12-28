// Daily backup of the health sheet to Dropbox.
//
// It uses a Dropbox app you make yourself with "App folder" access, so it can
// only touch its own folder (Apps/<your app>). Signing in uses PKCE: there is
// no secret, only the app key, which isn't private. The sign-in Dropbox gives
// back is kept on this device and removed when you sign out here.
//
// The first time the dashboard opens each day it saves one file named after
// the weekday, replacing last week's, and one for the month. That keeps a week
// of daily copies and a copy for every month, with nothing to tidy up.
//
// The sign-in itself is also used for reading LifeData's daily files
// (timeSpentFeed.ts), with LifeData's own app key and a sign-in of its own, and
// for swapping mood and stress with LifeHelper (lifeHelper.ts), in this app's
// own folder but with a sign-in that may read there too.

import { exportSheet, type SheetFileCopy } from '../google/exportSheet';
import { backUpAgain, shareDropbox } from './databaseBackup';
import { todayIso, type IsoDate } from './dates';

/** The sign-ins there can be, and where each is kept on this device. */
export const SIGN_IN_KEYS = { backup: 'hd.dropbox', time: 'hd.timeFeed', swap: 'hd.lifeHelper' } as const;
export type DropboxUse = keyof typeof SIGN_IN_KEYS;
const SCOPES: Record<DropboxUse, string> = { backup: 'files.content.write', time: 'files.metadata.read files.content.read', swap: 'files.content.write files.content.read' };
const KEY = SIGN_IN_KEYS.backup;
const PENDING = 'hd.dropboxSignIn';
const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const UPLOAD_URL = 'https://content.dropboxapi.com/2/files/upload';
export const DOWNLOAD_URL = 'https://content.dropboxapi.com/2/files/download';
/** Dropbox takes up to 150 MB in one request. */
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
/** For lists and small files. */
const ASK_TIMEOUT_MS = 60_000;

export interface BackupState {
  appKey: string;
  refresh: string;
  /** Last day a backup was saved from this device. */
  day?: IsoDate;
  at?: number;
  bytes?: number;
  file?: string;
  /** Why the last try failed; gone after one works. */
  error?: string;
  triedAt?: number;
}

export function backupState(): BackupState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as BackupState | null;
    return s && typeof s.refresh === 'string' && typeof s.appKey === 'string' ? s : null;
  } catch {
    return null;
  }
}

const keep = (s: BackupState) => { localStorage.setItem(KEY, JSON.stringify(s)); };

/** Forgets one sign-in, or all of them. */
export function disconnectDropbox(use?: DropboxUse): void {
  try { for (const k of use ? [SIGN_IN_KEYS[use]] : Object.values(SIGN_IN_KEYS)) localStorage.removeItem(k); localStorage.removeItem(PENDING); } catch { /* storage unavailable */ }
}

/** Where Dropbox sends you back to; it has to be listed in the Dropbox app exactly like this. */
export const redirectUri = () => `${location.origin}/`;

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

/** Goes to Dropbox to allow the backup, reading LifeData's files, or the swap with LifeHelper; it comes back to finishDropbox. */
export async function connectDropbox(appKey: string, use: DropboxUse = 'backup'): Promise<void> {
  const verifier = random();
  const state = random();
  localStorage.setItem(PENDING, JSON.stringify({ use, appKey, verifier, state, at: Date.now() }));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const q = new URLSearchParams({
    client_id: appKey, response_type: 'code', redirect_uri: redirectUri(), code_challenge: challenge, code_challenge_method: 'S256',
    token_access_type: 'offline', scope: SCOPES[use], state,
  });
  location.assign(`https://www.dropbox.com/oauth2/authorize?${q}`);
}

interface DropboxToken { access_token?: string; refresh_token?: string; error_description?: string; error?: string }

async function tokenCall(form: Record<string, string>): Promise<DropboxToken> {
  const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(form) });
  const body = (await res.json().catch(() => ({}))) as DropboxToken;
  if (res.ok && body.access_token) return body;
  if (body.error === 'invalid_grant') throw new Error('Dropbox no longer accepts this sign-in. Connect it again.');
  throw new Error(body.error_description || body.error || `Dropbox answered ${res.status}.`);
}

/** A pass for the next few hours, from the lasting sign-in. */
export const accessToken = async (appKey: string, refresh: string): Promise<string> =>
  (await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh, client_id: appKey })).access_token!;

/**
 * Run once as the app opens: when Dropbox has just sent you back, finishes
 * connecting. Returns a line to show, or null when this isn't that visit.
 */
export async function finishDropbox(): Promise<string | null> {
  const q = new URLSearchParams(location.search);
  let p: { use?: DropboxUse; appKey: string; verifier: string; state: string; at: number } | null = null;
  try { p = JSON.parse(localStorage.getItem(PENDING) ?? 'null'); } catch { /* not ours */ }
  if (!p || !q.get('state') || q.get('state') !== p.state) return null;
  localStorage.removeItem(PENDING);
  // The code works once: take it out of the address so a reload can't send it again.
  history.replaceState(null, '', `${location.pathname}#/setup`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  const code = q.get('code');
  if (!code) return 'Dropbox wasn\'t connected.';
  try {
    const t = await tokenCall({ grant_type: 'authorization_code', code, client_id: p.appKey, redirect_uri: redirectUri(), code_verifier: p.verifier });
    if (!t.refresh_token) throw new Error('Dropbox gave no lasting sign-in.');
    if (p.use === 'time') {
      localStorage.setItem(SIGN_IN_KEYS.time, JSON.stringify({ appKey: p.appKey, refresh: t.refresh_token }));
      return "Dropbox connected. LifeData's days come in now.";
    }
    if (p.use === 'swap') {
      localStorage.setItem(SIGN_IN_KEYS.swap, JSON.stringify({ appKey: p.appKey, refresh: t.refresh_token }));
      return 'Dropbox connected. The first swap with LifeHelper starts now.';
    }
    keep({ appKey: p.appKey, refresh: t.refresh_token });
    // Your own database is backed up by the server, so that needs the sign-in too. Without a database this does nothing.
    await shareDropbox(p.appKey, t.refresh_token).then(backUpAgain, () => {});
    return 'Dropbox connected. The first backup starts now.';
  } catch (e) {
    return `Dropbox wasn't connected: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** One question to Dropbox, or one small file from it. */
export async function askDropbox(url: string, token: string, init: { headers: Record<string, string>; body?: string }): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ASK_TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'POST', signal: ctl.signal, ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });
    // Read here, so the time limit counts for the whole answer.
    return new Response(await res.text(), { status: res.status });
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('Dropbox took too long.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The two files a day's backup writes. */
export function backupFiles(day: IsoDate, ext: string): string[] {
  const wd = WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
  return [`/Daily - ${wd}.${ext}`, `/Monthly - ${day.slice(0, 7)}.${ext}`];
}

export async function upload(token: string, path: string, blob: Blob): Promise<void> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(UPLOAD_URL, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': JSON.stringify({ path, mode: 'overwrite', mute: true }),
        'Content-Type': 'application/octet-stream',
      },
      body: blob,
    });
    if (res.ok) return;
    const text = await res.text();
    if (/insufficient_space/.test(text)) throw new Error('Your Dropbox is full.');
    if (/missing_scope/.test(text)) throw new Error('The Dropbox app needs the files.content.write permission. Turn it on, then connect again.');
    throw new Error(`Dropbox answered ${res.status}.`);
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('Dropbox took too long.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

let running: Promise<BackupState | null> | null = null;

/** Makes a backup now. The outcome is kept for the Settings and Status pages; nothing is thrown. */
export function backUpNow(sheetId: string, make: (id: string) => Promise<SheetFileCopy> = exportSheet): Promise<BackupState | null> {
  running ??= (async () => {
    const s = backupState();
    if (!s) return null;
    const day = todayIso();
    let next: BackupState;
    try {
      const [copy, token] = await Promise.all([make(sheetId), accessToken(s.appKey, s.refresh)]);
      const files = backupFiles(day, copy.ext);
      for (const f of files) await upload(token, f, copy.blob);
      next = { appKey: s.appKey, refresh: s.refresh, day, at: Date.now(), triedAt: Date.now(), bytes: copy.blob.size, file: files[0].slice(1) };
    } catch (e) {
      const why = e instanceof TypeError ? 'No connection.' : e instanceof Error ? e.message : String(e);
      next = { ...s, error: why, triedAt: Date.now() };
    }
    // Disconnected or signed out while it ran: leave it that way.
    if (backupState()?.refresh === s.refresh) keep(next);
    return next;
  })().finally(() => { running = null; });
  return running;
}

const RETRY_MS = 60 * 60_000;

/** The day's backup, if it hasn't been made from this device yet. A failed one is tried again after an hour. */
export function backUpIfDue(sheetId: string, make?: (id: string) => Promise<SheetFileCopy>): Promise<BackupState | null> | null {
  const s = backupState();
  if (!s || s.day === todayIso() || (s.error && s.triedAt && Date.now() - s.triedAt < RETRY_MS)) return null;
  return backUpNow(sheetId, make);
}
