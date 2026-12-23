// The daily backup of the database in Dropbox.
//
// Cloudflare sends it itself, one part per request, because the free plan
// allows a request only 10 ms of computing. The app, on any device, asks for
// the next part until it's done. How far it got is kept in the database, so a
// backup that was cut short carries on from there, on that device or another.
//
// The file is JSON Lines: a heading, a line for each row, and a last line that
// says how many rows there should be. There is a file for each weekday,
// replaced every week, and one for each month from the first backup in it.
//
// The Dropbox sign-in comes from an app of your own with access to its own
// folder only, and it can write there but not read. It is kept in the database,
// is never sent back to the app, and isn't part of the backup.

import { addUse, type D1, type D1Result } from './database';

const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const COPY_URL = 'https://api.dropboxapi.com/2/files/copy_v2';
const UPLOAD_URL = 'https://content.dropboxapi.com/2/files/';

/** Characters aimed at for one part: about 3 ms of computing. */
const PART_CHARS = 500_000;
/** Rows asked for from a tab whose rows might be long: 124 columns are about 1 KB. */
const FEW_ROWS = 500;
const MOST_ROWS = 3_000;
/** Questions to the database for one part. The free plan allows a request 50 in all. */
const MOST_ASKS = 20;

export const BACKUP_HEADING = 'health-dashboard database backup';

/** A problem with Dropbox, in words for the page. A passing one is worth trying again at once. */
export class DropboxProblem extends Error {
  constructor(message: string, readonly passing = false) { super(message); }
}

/** A finished backup. */
export interface LastBackup { day: string; at: string; file: string; rows: number; bytes: number }

/** What the app may know about the backups. */
export interface Backups {
  /** Dropbox is connected. */
  on: boolean;
  last: LastBackup | null;
  /** Why the last try failed; gone after one works. */
  error: string | null;
}

interface SignIn { appKey: string; refresh: string; access?: string; until?: number }

/** Where a backup is: the last row it has, how many it has, and how many to ask for next. */
interface Place { tab: string; row: number; rows: number; limit: number }
/** A backup that is under way, and the Dropbox upload it is part of. */
interface Run extends Place { day: string; offset: number; session?: string; again: number }

type Facts = Partial<Record<'dropbox' | 'backup' | 'backup_run' | 'backup_month' | 'backup_error', string>>;

const readFacts = (db: D1) => db.prepare(`SELECT name, value FROM facts`).all<{ name: keyof Facts; value: string }>();
const asFacts = (r: D1Result<{ name: keyof Facts; value: string }>) => Object.fromEntries(r.results.map((f) => [f.name, f.value])) as Facts;
const asBackups = (f: Facts): Backups => ({ on: !!f.dropbox, last: f.backup ? (JSON.parse(f.backup) as LastBackup) : null, error: f.backup_error ?? null });

export const readBackups = async (db: D1): Promise<Backups> => asBackups(asFacts(await readFacts(db)));

const put = (db: D1, name: keyof Facts, value: string) =>
  db.prepare(`INSERT INTO facts (name, value) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(name, value);
const drop = (db: D1, ...names: (keyof Facts)[]) => db.prepare(`DELETE FROM facts WHERE name IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(names));

/** Keeps the Dropbox sign-in the app was just given, after trying it. */
export async function keepDropbox(db: D1, appKey: string, refresh: string): Promise<void> {
  const signIn = await freshAccess({ appKey, refresh });
  await addUse(db, await db.batch([put(db, 'dropbox', JSON.stringify(signIn)), drop(db, 'backup_run', 'backup_error')]));
}

export async function forgetDropbox(db: D1): Promise<void> {
  await addUse(db, await db.batch([drop(db, 'dropbox', 'backup_run', 'backup_error')]));
}

async function freshAccess(s: SignIn): Promise<SignIn> {
  const res = await reach(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.appKey }) });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (res.ok && body.access_token) return { appKey: s.appKey, refresh: s.refresh, access: body.access_token, until: Date.now() + (body.expires_in ?? 14_400) * 1000 };
  if (body.error === 'invalid_grant') throw new DropboxProblem('Dropbox no longer accepts this sign-in. Connect it again.');
  throw new DropboxProblem(`Dropbox answered ${res.status}.`, res.status >= 429);
}

async function reach(url: string, init: RequestInit): Promise<Response> {
  try { return await fetch(url, init); } catch { throw new DropboxProblem('Dropbox can\'t be reached.', true); }
}

interface Answer { ok: boolean; status: number; said: string; session?: string; correct?: number }

async function upload(access: string, step: string, arg: unknown, bytes: Uint8Array): Promise<Answer> {
  const res = await reach(UPLOAD_URL + step, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Dropbox-API-Arg': JSON.stringify(arg), 'Content-Type': 'application/octet-stream' },
    body: bytes as BodyInit,
  });
  const text = await res.text();
  type Offset = { correct_offset?: number };
  let body: { session_id?: string; error?: Offset & { lookup_failed?: Offset } } | null = null;
  try { body = JSON.parse(text); } catch { /* an empty answer, or an error in plain words */ }
  return { ok: res.ok, status: res.status, said: res.ok ? '' : text, session: body?.session_id, correct: body?.error?.correct_offset ?? body?.error?.lookup_failed?.correct_offset };
}

function problem(a: Answer): DropboxProblem {
  if (/insufficient_space/.test(a.said)) return new DropboxProblem('Your Dropbox is full.');
  if (/missing_scope/.test(a.said)) return new DropboxProblem('The Dropbox app needs the files.content.write permission. Turn it on, then connect again.');
  return new DropboxProblem(`Dropbox answered ${a.status}.`, a.status >= 429);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayFile = (day: string) => `Database daily - ${WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]}.jsonl`;
const monthFile = (day: string) => `Database monthly - ${day.slice(0, 7)}.jsonl`;

/** The next part's rows as text, a row to a line. `end` when there are no more. */
async function nextRows(db: D1, from: Place, used: D1Result<unknown>[]): Promise<{ text: string[]; at: Place; end: boolean }> {
  const text: string[] = [];
  let at = from;
  let chars = 0;
  for (let asks = 0; asks < MOST_ASKS && chars < PART_CHARS; asks++) {
    // Rows of one tab at a time, because rows of the same tab are about as long. The database
    // puts them together, so that doesn't count as computing here.
    const ask = db.prepare(
      `WITH next AS (SELECT tab, row_no FROM sheet_rows WHERE (tab, row_no) > (?1, ?2) ORDER BY tab, row_no LIMIT 1)
       SELECT (SELECT tab FROM next) AS tab, COUNT(*) AS n, MAX(row_no) AS row, group_concat(line, char(10)) AS text FROM (
         SELECT row_no, '[' || json_quote(tab) || ',' || row_no || ',' || json_quote(day) || ',' || cells || ']' AS line
         FROM sheet_rows WHERE tab = (SELECT tab FROM next) AND row_no >= (SELECT row_no FROM next) ORDER BY row_no LIMIT ?3)`,
    ).bind(at.tab, at.row, at.limit);
    const got = await ask.all<{ tab: string; n: number; row: number; text: string }>().catch((e: unknown) => {
      // One value can be 2 MB at most. Very long rows: ask for fewer.
      if (at.limit > 1 && /too big|TOOBIG/i.test(String(e))) return null;
      throw e;
    });
    if (!got) { at = { ...at, limit: Math.ceil(at.limit / 8) }; continue; }
    used.push(got);
    const { tab, n, row, text: lines } = got.results[0];
    if (!n) return { text, at, end: true };
    text.push(lines);
    chars += lines.length;
    const left = chars < PART_CHARS ? PART_CHARS - chars : PART_CHARS;
    at = { tab, row, rows: at.rows + n, limit: n < at.limit ? FEW_ROWS : Math.min(MOST_ROWS, Math.ceil(left / (lines.length / n))) };
  }
  return { text, at, end: false };
}

/**
 * Sends the next part of the day's backup. `start` begins one if none is under
 * way; without it there is nothing to do once the backup is finished, also
 * when another device finished it.
 */
export async function backupPart(db: D1, day: string, start: boolean): Promise<{ done: boolean; rows: number; backups: Backups }> {
  const found = await readFacts(db);
  const facts = asFacts(found);
  const backups = asBackups(facts);
  const used: D1Result<unknown>[] = [found];
  const kept = facts.backup_run ? (JSON.parse(facts.backup_run) as Run) : null;
  const fresh = (again = 0): Run => ({ day, tab: '', row: 0, rows: 0, limit: FEW_ROWS, offset: 0, again });
  const run = kept?.day === day ? kept : start ? fresh() : null;
  if (!facts.dropbox || !run) return { done: true, rows: 0, backups };

  /** Moves the backup on, unless another device just did. */
  const move = async (to: Run) => {
    const next = JSON.stringify(to);
    used.push(facts.backup_run
      ? await db.prepare(`UPDATE facts SET value = ?1 WHERE name = 'backup_run' AND value = ?2`).bind(next, facts.backup_run).all()
      : await db.prepare(`INSERT INTO facts (name, value) VALUES ('backup_run', ?1) ON CONFLICT (name) DO NOTHING`).bind(next).all());
  };

  try {
    let signIn = JSON.parse(facts.dropbox) as SignIn;
    const renew = async () => {
      signIn = await freshAccess(signIn);
      used.push(await put(db, 'dropbox', JSON.stringify(signIn)).all());
    };
    if (!signIn.access || (signIn.until ?? 0) < Date.now() + 60_000) await renew();

    const { text, at, end } = await nextRows(db, run, used);
    const lines = [
      ...(run.offset ? [] : [JSON.stringify({ file: BACKUP_HEADING, version: 1, made: new Date().toISOString() })]),
      ...text,
      ...(end ? [JSON.stringify({ rows: at.rows })] : []),
    ];
    const bytes = new TextEncoder().encode(lines.join('\n') + '\n');
    const file = weekdayFile(day);
    const commit = { path: `/${file}`, mode: 'overwrite', mute: true };
    const cursor = { session_id: run.session, offset: run.offset };
    const send = () => (!run.session ? (end ? upload(signIn.access!, 'upload', commit, bytes) : upload(signIn.access!, 'upload_session/start', {}, bytes))
      : end ? upload(signIn.access!, 'upload_session/finish', { cursor, commit }, bytes)
      : upload(signIn.access!, 'upload_session/append_v2', { cursor }, bytes));
    let sent = await send();
    if (sent.status === 401 && !/missing_scope/.test(sent.said)) { await renew(); sent = await send(); }

    // This part had arrived before, but the answer was lost on the way.
    const arrived = !end && sent.correct === run.offset + bytes.length;
    if (!sent.ok && !arrived) {
      // Dropbox lost track of the upload (it keeps one for a week): begin again, but not for ever.
      if (!/lookup_failed|not_found|closed|incorrect_offset/.test(sent.said) || run.again >= 2) throw problem(sent);
      await move(fresh(run.again + 1));
      return { done: false, rows: 0, backups };
    }

    if (!end) {
      await move({ ...run, ...at, offset: run.offset + bytes.length, session: run.session ?? sent.session });
      return { done: false, rows: at.rows, backups };
    }

    const last: LastBackup = { day, at: new Date().toISOString(), file, rows: at.rows, bytes: run.offset + bytes.length };
    const month = day.slice(0, 7);
    const monthly = facts.backup_month === month || (await alsoForMonth(signIn.access!, file, monthFile(day)));
    used.push(...(await db.batch([put(db, 'backup', JSON.stringify(last)), ...(monthly ? [put(db, 'backup_month', month)] : []), drop(db, 'backup_run', 'backup_error')])));
    return { done: true, rows: at.rows, backups: { on: true, last, error: null } };
  } catch (e) {
    if (e instanceof DropboxProblem && !e.passing) used.push(...(await db.batch([put(db, 'backup_error', e.message), drop(db, 'backup_run')])));
    throw e;
  } finally {
    await addUse(db, used);
  }
}

/** The month's own file: the first finished backup in it. True when it is there. */
async function alsoForMonth(access: string, from: string, to: string): Promise<boolean> {
  const res = await reach(COPY_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from_path: `/${from}`, to_path: `/${to}` }),
  }).catch(() => null);
  return !!res && (res.ok || /conflict/.test(await res.text()));
}
