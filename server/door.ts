// What the front doors to the dashboard's own database share: the one for the app
// (functions/api/data), for healthsync (functions/api/feed) and for the phone's
// widgets (functions/api/phone). Who gets in, what a request may hold, and what
// goes back when it can't be done.

import type { AccessEnv } from './access';
import { DropboxProblem } from './backup';
import { makeTables, type D1 } from './database';
import { CannotEdit, type Edit } from './edit';
import { OtherLeads, type Leads } from './leads';

export interface DoorEnv extends AccessEnv { HEALTH_DB?: D1 }
export interface Knock { request: Request; env: DoorEnv; params: { action?: string | string[] } }
export type Body = Record<string, unknown>;

/** One request's limits. D1 takes at most 2 MB in one value; the app sends far less at a time. */
const MAX_BODY = 1_500_000;
export const MAX_ROWS = 2_000;
export const MAX_CELLS = 1_000;
/** Tabs in one save. Each takes a few questions to the database, and the free plan allows 50 per request. */
const MAX_EDITED = 5;

export const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
export const badRequest = () => json({ error: 'bad_request' }, 400);
/** It has a key that Cloudflare lets in, but this door isn't for that one. */
export const otherKey = () => json({ error: 'access' }, 403);
/** The day's share of the free plan is used up (server/limits.ts). */
export const usedUp = () => json({ error: 'allowance' }, 429);

/**
 * Answers a request, once `admitted` has let it in and said who it's from.
 * `answer` does what is asked, or says nothing when it doesn't know the action.
 */
export async function atTheDoor<Who>(
  { request, env, params }: Knock,
  admitted: (request: Request, env: AccessEnv) => Promise<Who | Response>,
  answer: (db: D1, action: string, body: Body, tab: string | null, who: Who) => Promise<Response | undefined>,
): Promise<Response> {
  const action = String(Array.isArray(params.action) ? params.action[0] : params.action);
  const db = env.HEALTH_DB;
  if (!db || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return json({ error: 'not_set_up' }, 501);
  const who = await admitted(request, env);
  if (who instanceof Response) return who;

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'too_big' }, 413);
  let body: Body;
  try { body = (JSON.parse(text || '{}') ?? {}) as Body; } catch { return badRequest(); }
  const tab = typeof body.tab === 'string' && body.tab && body.tab.length <= 200 ? body.tab : null;
  const go = async () => (await answer(db, action, body, tab, who)) ?? json({ error: 'not_found' }, 404);

  try {
    try {
      return await go();
    } catch (e) {
      // A new database: make its tables, then carry on. Trying first costs nothing on every other request.
      if (!/no such table/i.test(String(e))) throw e;
      await makeTables(db);
      return await go();
    }
  } catch (e) {
    if (e instanceof OtherLeads) return json({ error: 'leads', leads: e.leads }, 409);
    if (e instanceof CannotEdit) return json({ error: 'bad_request', message: e.message }, 400);
    if (e instanceof DropboxProblem) return json({ error: 'dropbox', message: e.message }, e.passing ? 503 : 409);
    const why = e instanceof Error ? e.message : String(e);
    // The free plan's daily allowance, shared by every database on the account. It starts again at midnight UTC.
    if (/daily row (read|write) limit/i.test(why)) return usedUp();
    // Kept in the server log without the data; the app gets no detail.
    console.error('database', action, why.slice(0, 200));
    return json({ error: 'database' }, 503);
  }
}

// ---------- what a request may hold ----------

export const isRowNo = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10_000_000;
export const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
export const isCell = (v: unknown) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
export const isDay = (v: unknown) => v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v));
export const isLeads = (v: unknown): v is Leads => v === 'sheet' || v === 'database';
/** The day where the user is: within a day of the one here. */
export const isToday = (v: unknown): v is string => typeof v === 'string' && isDay(v) && Math.abs(Date.parse(v) - Date.now()) < 2 * 86_400_000;
export const isWord = (v: unknown): v is string => typeof v === 'string' && /^[\w.-]{8,2000}$/.test(v);
const isShort = (v: unknown) => isCell(v) && String(v).length <= 200;
export const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= 200;
export const areTexts = (v: unknown, most = 500): v is string[] => Array.isArray(v) && v.length <= most && v.every(isText);
/** A few examples: `words` say where each one is, `values` are the cells. */
export const areExamples = (v: unknown, words: string[], values: string[]) => Array.isArray(v) && v.length <= 10
  && v.every((x: Body | null) => !!x && words.every((k) => isText(x[k])) && values.every((k) => isShort(x[k])) && isDay(x.day ?? null));

const isCells = (v: unknown, first: number) => Array.isArray(v) && first + v.length <= MAX_CELLS && v.every((c) => c === null || isCell(c));
const isEdit = (v: unknown): v is Edit => {
  const { do: what, tab, row, first, last, cells, rows } = (v ?? {}) as Body;
  if (!isText(tab) || !tab) return false;
  if (what === 'tab') return true;
  if (!isCount(first)) return false;
  if (what === 'set') return isRowNo(row) && isCells(cells, first);
  return what === 'add' && (last === undefined || (isCount(last) && last >= first)) && Array.isArray(rows) && rows.length > 0 && rows.every((r) => isCells(r, first));
};
export const areEdits = (v: unknown): v is Edit[] => Array.isArray(v) && v.length > 0 && v.length <= MAX_ROWS && v.every(isEdit)
  && v.reduce((n, e) => n + (e.do === 'add' ? e.rows.length : 1), 0) <= MAX_ROWS && new Set(v.map((e) => e.tab)).size <= MAX_EDITED && v.filter((e) => e.do === 'add').length <= MAX_EDITED;
