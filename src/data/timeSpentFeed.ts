// Brings in LifeData's daily files about how you spent your time.
//
// LifeData puts /feed/YYYY-MM-DD.json in its own app folder in Dropbox for each
// finished day. An app folder can only be opened with the key of the app it
// belongs to, so this signs in with LifeData's app key, for reading only. That
// sign-in could read the rest of LifeData's folder as well; this only ever asks
// for /feed. It's kept on this device and removed when you sign out here.
//
// Dropbox gives each version of a file its own number, which is kept with the
// day in the sheet: one short list tells which days are new or corrected.

import { DOWNLOAD_URL, SIGN_IN_KEYS, accessToken, askDropbox } from './dropbox';
import { todayIso, type IsoDate } from './dates';
import { saveDays } from './saveDays';
import type { Model } from './store';
import { planTimeWrite, readDayFile, waitsForYesterday, type TimeDay } from './timeSpent';

const KEY = SIGN_IN_KEYS.time;
const FOLDER = '/feed';
const LIST_URL = 'https://api.dropboxapi.com/2/files/list_folder';
/** A day is under 1 KB, a few KB with visits and trips. */
const MAX_BYTES = 1_000_000;
/** Files fetched at the same time, and saved in one go: years of older days come in over a few goes. */
const AT_ONCE = 6;
const PER_SAVE = 300;
const RETRY_MS = 60 * 60_000;

export interface TimeFeedState {
  appKey: string;
  refresh: string;
  /** Day it last looked in the folder and everything went well. */
  day?: IsoDate;
  at?: number;
  /** Why the last try failed, or what's still missing on LifeData's side. */
  error?: string;
  triedAt?: number;
}

export function timeFeedState(): TimeFeedState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TimeFeedState | null;
    return s && typeof s.refresh === 'string' && typeof s.appKey === 'string' ? s : null;
  } catch {
    return null;
  }
}

const keep = (s: TimeFeedState) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };

interface Entry { '.tag': string; name: string; rev?: string; size?: number; path_lower?: string }
interface Listing { entries: Entry[]; cursor: string; has_more: boolean }

async function problem(res: Response): Promise<Error> {
  const said = await res.text();
  if (/missing_scope/.test(said)) return new Error("LifeData's Dropbox app needs the files.metadata.read and files.content.read permissions. Turn them on, then connect again.");
  if (/path\/not_found/.test(said)) return new Error("LifeData hasn't put any daily files in Dropbox yet. Turn on its daily file, then let it sync.");
  return new Error(res.status === 429 ? 'Dropbox asked to slow down.' : `Dropbox answered ${res.status}.`);
}

/** The daily files there are, newest first. */
async function listDays(token: string): Promise<{ date: IsoDate; version: string; path: string }[]> {
  const out: { date: IsoDate; version: string; path: string }[] = [];
  let cursor: string | undefined;
  for (;;) {
    const res = await askDropbox(cursor ? `${LIST_URL}/continue` : LIST_URL, token, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cursor ? { cursor } : { path: FOLDER, limit: 2000 }) });
    if (!res.ok) throw await problem(res);
    const page = (await res.json()) as Listing;
    for (const e of page.entries) {
      const date = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(e.name)?.[1];
      // The v keeps the sheet from reading a number such as 5e10 in it.
      if (e['.tag'] === 'file' && date && e.rev && (e.size ?? 0) <= MAX_BYTES) out.push({ date, version: `v${e.rev}`, path: e.path_lower ?? `${FOLDER}/${e.name}` });
    }
    if (!page.has_more) break;
    cursor = page.cursor;
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Reads these files. Ones without time by group are left out. */
async function download(token: string, files: { date: IsoDate; version: string; path: string }[]): Promise<TimeDay[]> {
  const out: TimeDay[] = [];
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const got = await Promise.all(files.slice(i, i + AT_ONCE).map(async (f) => {
      const res = await askDropbox(DOWNLOAD_URL, token, { headers: { 'Dropbox-API-Arg': JSON.stringify({ path: f.path }) } });
      if (!res.ok) throw await problem(res);
      const minutes = readDayFile(await res.text(), f.date);
      return minutes && { date: f.date, version: f.version, minutes };
    }));
    out.push(...got.filter((d): d is TimeDay => !!d));
    // None of the newest has any: the rest won't either.
    if (!out.length) throw new Error('LifeData\'s daily files have no time by group in them. Turn on "Time by group" there.');
  }
  return out;
}

let running: Promise<number> | null = null;

/**
 * Brings in the days that are new or were corrected, and returns how many.
 * What went wrong is kept for the Settings and Status pages; nothing is thrown.
 */
export function bringInTime(sheetId: string, model: Model): Promise<number> {
  running ??= (async () => {
    const s = timeFeedState();
    if (!s) return 0;
    let saved = 0;
    let next: TimeFeedState;
    try {
      const token = await accessToken(s.appKey, s.refresh);
      const have = new Map(model.timeSpent.map((t) => [t.date, t.version]));
      const need = (await listDays(token)).filter((f) => have.get(f.date) !== f.version);
      for (let i = 0; i < need.length; i += PER_SAVE) {
        const days = await download(token, need.slice(i, i + PER_SAVE));
        await saveDays(sheetId, model, model.settings.tabs.timeSpent, (rows) => planTimeWrite(rows, days));
        saved += days.length;
      }
      next = { appKey: s.appKey, refresh: s.refresh, day: todayIso(), at: Date.now(), triedAt: Date.now() };
    } catch (e) {
      next = { ...s, error: e instanceof TypeError ? 'No connection.' : e instanceof Error ? e.message : String(e), triedAt: Date.now() };
    }
    // Disconnected or signed out while it ran: leave it that way.
    if (timeFeedState()?.refresh === s.refresh) keep(next);
    return saved;
  })().finally(() => { running = null; });
  return running;
}

/** Once a day, and every hour while yesterday isn't in yet: LifeData sends it when the phone is charging on Wi-Fi. */
export function bringInTimeIfDue(sheetId: string, model: Model): Promise<number> | null {
  const s = timeFeedState();
  if (!s) return null;
  const today = todayIso();
  if (s.triedAt && Date.now() - s.triedAt < RETRY_MS) return null;
  if (s.day === today && !s.error && !waitsForYesterday(model.timeSpent, today)) return null;
  return bringInTime(sheetId, model);
}
