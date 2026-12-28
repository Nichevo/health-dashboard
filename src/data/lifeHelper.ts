// The daily swap with LifeHelper, through the lifehelper folder inside this
// app's own Dropbox folder:
//  - healthdashboard-stress.json goes out: stress, recovery, HRV, resting heart
//    rate and readiness from Oura, rewritten whole once a day and when they change;
//  - lifehelper-mood.json comes in: the day's average mood. It is only there
//    while mood sharing is on in LifeHelper. Without it nothing new comes in, and
//    days saved earlier stay.
//
// It has a sign-in of its own, because the backup's may only write. Nothing is
// sent until you connect it. The sign-in is kept on this device and removed when
// you sign out here.

import { DOWNLOAD_URL, SIGN_IN_KEYS, accessToken, askDropbox, upload } from './dropbox';
import { todayIso, type IsoDate } from './dates';
import { changedMoods, planMoodWrite, readMoodFile, stressDays, stressFile, type MoodDay } from './moods';
import { saveDays } from './saveDays';
import type { Model } from './store';

const KEY = SIGN_IN_KEYS.swap;
export const STRESS_PATH = '/lifehelper/healthdashboard-stress.json';
export const MOOD_PATH = '/lifehelper/lifehelper-mood.json';
/** Looked at again at most this often: today's mood can change all day. */
const AGAIN_MS = 60 * 60_000;

export interface SwapState {
  appKey: string;
  refresh: string;
  /** The day the stress file was last sent, how many days it had, and what was in it (a fingerprint). */
  sentOn?: IsoDate;
  sentAt?: number;
  sentDays?: number;
  sent?: string;
  /** Whether LifeHelper's mood file was there at the last look. */
  sharing?: boolean;
  /** Why the last try failed; gone after one works. */
  error?: string;
  triedAt?: number;
}

export function swapState(): SwapState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SwapState | null;
    return s && typeof s.refresh === 'string' && typeof s.appKey === 'string' ? s : null;
  } catch {
    return null;
  }
}

const keep = (s: SwapState) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };
const why = (e: unknown) => (e instanceof TypeError ? 'No connection.' : e instanceof Error ? e.message : String(e));

async function fingerprint(text: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Sends the stress file, unless today's is there already and nothing changed. */
async function sendStress(token: string, s: SwapState, model: Model): Promise<Partial<SwapState>> {
  const today = todayIso();
  const days = stressDays(model.oura.days, today);
  // Without Oura days there is nothing to say, and an empty file would wipe the last good one.
  if (!days.length) return {};
  const sent = await fingerprint(JSON.stringify(days));
  if (s.sent === sent && s.sentOn === today) return {};
  await upload(token, STRESS_PATH, new Blob([stressFile(days, new Date())]));
  return { sent, sentOn: today, sentAt: Date.now(), sentDays: days.length };
}

/** LifeHelper's moods, or null while it doesn't share them. */
async function fetchMoods(token: string): Promise<MoodDay[] | null> {
  const res = await askDropbox(DOWNLOAD_URL, token, { headers: { 'Dropbox-API-Arg': JSON.stringify({ path: MOOD_PATH }) } });
  const said = await res.text();
  if (res.ok) return readMoodFile(said, todayIso());
  if (/path\/not_found/.test(said)) return null;
  if (/missing_scope/.test(said)) throw new Error('The Dropbox app needs the files.content.read permission. Turn it on, then connect again.');
  throw new Error(res.status === 429 ? 'Dropbox asked to slow down.' : `Dropbox answered ${res.status}.`);
}

let running: Promise<number> | null = null;

/**
 * Sends the stress file and brings in the moods; returns how many days were new
 * or changed. One failing doesn't hold up the other. What went wrong is kept for
 * the Settings and Status pages; nothing is thrown.
 */
export function swapNow(sheetId: string, model: Model): Promise<number> {
  running ??= (async () => {
    const s = swapState();
    if (!s) return 0;
    const next: SwapState = { ...s, triedAt: Date.now() };
    const errors: string[] = [];
    let saved = 0;
    try {
      const token = await accessToken(s.appKey, s.refresh);
      try { Object.assign(next, await sendStress(token, s, model)); } catch (e) { errors.push(`Stress wasn't sent: ${why(e)}`); }
      try {
        const moods = await fetchMoods(token);
        next.sharing = !!moods;
        const days = changedMoods(model.moods, moods ?? []);
        if (days.length) await saveDays(sheetId, model, model.settings.tabs.moods, (rows) => planMoodWrite(rows, days));
        saved = days.length;
      } catch (e) { errors.push(`Mood didn't come in: ${why(e)}`); }
    } catch (e) {
      errors.push(why(e));
    }
    if (errors.length) next.error = errors.join(' ');
    else delete next.error;
    // Disconnected or signed out while it ran: leave it that way.
    if (swapState()?.refresh === s.refresh) keep(next);
    return saved;
  })().finally(() => { running = null; });
  return running;
}

/** When the app is open, at most once an hour. */
export function swapIfDue(sheetId: string, model: Model): Promise<number> | null {
  const s = swapState();
  if (!s || (s.triedAt && Date.now() - s.triedAt < AGAIN_MS)) return null;
  return swapNow(sheetId, model);
}
