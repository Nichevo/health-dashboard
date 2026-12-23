import { admit, type AccessEnv } from '../../../server/access';
import { DropboxProblem, backupPart, readBackups, forgetDropbox, keepDropbox } from '../../../server/backup';
import { makeTables, noteRestore, noteSums, noteTab, overview, readRows, saveRows, usedToday, type D1, type Found, type MissedCell, type RowIn, type SumsFound, type TabNote } from '../../../server/database';
import { BULK } from '../../../server/limits';

// Cloudflare Pages Function: the front door to the dashboard's own database.
// Nothing else can reach the database.
//
// - Every request needs a verified Cloudflare Access login (ACCESS_TEAM_DOMAIN
//   and ACCESS_AUD set) and has to come from the dashboard's own pages.
// - The database is a D1 binding called HEALTH_DB. Without it these routes
//   answer 501 and the app carries on with the sheet alone.
// - The Google Sheet is still the master. The app sends the rows that change
//   there, and compares the two once a day or when asked.
// - Reading and saving stop for the day at a share of the free allowance
//   (server/limits.ts), whatever the app asks for.
// - A backup goes to Dropbox once a day, a part per request (server/backup.ts).
//
// POST /api/data/overview                                            -> { tabs, usage, days, bytes, sheet, checks, sums, backups }
// POST /api/data/read   { tab, after, limit }                        -> { rows: [[row, cells]], more }
// POST /api/data/save   { tab, rows, gone }                          -> { usage }
// POST /api/data/note   { tab, position, rows, copied, differences,
//                         sheet, check: { day, found } }             -> { tab }
// POST /api/data/sums   { day, cells, own, other, examples }         -> { sums }
// POST /api/data/restore { tab }                                     -> {}
// POST /api/data/backup { day, start }                               -> { done, rows, backups }
// POST /api/data/dropbox { appKey, refresh } or { off: true }        -> { backups }

interface Env extends AccessEnv { HEALTH_DB?: D1 }
interface Ctx { request: Request; env: Env; params: { action?: string | string[] } }

/** One request's limits. D1 takes at most 2 MB in one value; the app sends far less at a time. */
const MAX_BODY = 1_500_000;
const MAX_ROWS = 2_000;
const MAX_CELLS = 1_000;

const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

const isRowNo = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10_000_000;
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isCell = (v: unknown) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
const isDay = (v: unknown) => v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v));
/** The day where the user is: within a day of the one here. */
const isToday = (v: unknown): v is string => typeof v === 'string' && isDay(v) && Math.abs(Date.parse(v) - Date.now()) < 2 * 86_400_000;
const isWord = (v: unknown): v is string => typeof v === 'string' && /^[\w.-]{8,2000}$/.test(v);
const isShort = (v: unknown) => isCell(v) && String(v).length <= 200;
const isFound = (v: unknown): v is Found => {
  if (v === null) return true;
  const { missed, cells } = (v ?? {}) as { missed?: unknown; cells?: unknown };
  return isCount(missed) && Array.isArray(cells) && cells.length <= 10 && cells.every((c: Partial<MissedCell> | null) =>
    !!c && typeof c.cell === 'string' && typeof c.column === 'string' && isDay(c.day) && [c.cell, c.column, c.sheet, c.database].every(isShort));
};
const isCheck = (v: unknown): v is TabNote['check'] => {
  const { day, found } = (v ?? {}) as { day?: unknown; found?: unknown };
  return v === undefined || (isToday(day) && isFound(found));
};
const isSums = (v: Record<string, unknown>): boolean =>
  isToday(v.day) && [v.cells, v.own, v.other].every(isCount) && Array.isArray(v.examples) && v.examples.length <= 10 && v.examples.every((x: Partial<SumsFound['examples'][number]> | null) =>
    !!x && isDay(x.day) && [x.tab, x.cell, x.column].every((t) => typeof t === 'string' && t.length <= 200) && isShort(x.sheet) && isShort(x.app));
const isRow = (r: unknown): r is RowIn =>
  Array.isArray(r) && r.length === 3 && isRowNo(r[0]) && isDay(r[1]) && Array.isArray(r[2]) && r[2].length > 0 && r[2].length <= MAX_CELLS && r[2].every(isCell);

export async function onRequestPost({ request, env, params }: Ctx): Promise<Response> {
  const action = Array.isArray(params.action) ? params.action[0] : params.action;
  const db = env.HEALTH_DB;
  if (!db || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return json({ error: 'not_set_up' }, 501);
  const who = await admit(request, env);
  if (who instanceof Response) return who;

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'too_big' }, 413);
  let body: Record<string, unknown>;
  try { body = (JSON.parse(text || '{}') ?? {}) as Record<string, unknown>; } catch { return json({ error: 'bad_request' }, 400); }
  const tab = typeof body.tab === 'string' && body.tab && body.tab.length <= 200 ? body.tab : null;

  const answer = async (): Promise<Response> => {
    if (action === 'overview') {
      const [all, backups] = await Promise.all([overview(db), readBackups(db)]);
      return json({ ...all, backups });
    }
    if (action === 'read' && tab) {
      if ((await usedToday(db)).read >= BULK.read) return json({ error: 'allowance' }, 429);
      const after = isRowNo(body.after) ? body.after : 0;
      const limit = isRowNo(body.limit) ? Math.min(body.limit, MAX_ROWS) : MAX_ROWS;
      return new Response(await readRows(db, tab, after, limit), { headers: HEADERS });
    }
    if (action === 'save' && tab) {
      const rows = body.rows ?? [];
      const gone = body.gone ?? [];
      if (!Array.isArray(rows) || !Array.isArray(gone) || !(rows.length + gone.length) || rows.length > MAX_ROWS || gone.length > MAX_ROWS) return json({ error: 'bad_request' }, 400);
      if (!rows.every(isRow) || !gone.every(isRowNo)) return json({ error: 'bad_request' }, 400);
      if ((await usedToday(db)).written >= BULK.written) return json({ error: 'allowance' }, 429);
      return json({ usage: await saveRows(db, tab, rows, gone) });
    }
    if (action === 'note' && tab) {
      const { position, rows = null, copied, differences, sheet, check } = body;
      if (!(rows === null || isCount(rows)) || !isCount(differences) || !(sheet === undefined || isWord(sheet)) || !isCheck(check)) return json({ error: 'bad_request' }, 400);
      return json({ tab: await noteTab(db, tab, { position: isCount(position) ? position : 0, rows, copied: copied === true, differences, sheet, check }) });
    }
    if (action === 'sums') {
      if (!isSums(body)) return json({ error: 'bad_request' }, 400);
      const { day, cells, own, other, examples } = body as unknown as SumsFound;
      return json({ sums: await noteSums(db, { day, cells, own, other, examples }) });
    }
    if (action === 'restore' && tab) {
      await noteRestore(db, tab);
      return json({});
    }
    if (action === 'backup') {
      if (!isToday(body.day)) return json({ error: 'bad_request' }, 400);
      if ((await usedToday(db)).read >= BULK.read) return json({ error: 'allowance' }, 429);
      return json(await backupPart(db, body.day, body.start === true));
    }
    if (action === 'dropbox') {
      if (body.off === true) await forgetDropbox(db);
      else if (isWord(body.appKey) && isWord(body.refresh)) await keepDropbox(db, body.appKey, body.refresh);
      else return json({ error: 'bad_request' }, 400);
      return json({ backups: await readBackups(db) });
    }
    return json({ error: 'not_found' }, 404);
  };

  try {
    try {
      return await answer();
    } catch (e) {
      // A new database: make its tables, then carry on. Trying first costs nothing on every other request.
      if (!/no such table/i.test(String(e))) throw e;
      await makeTables(db);
      return await answer();
    }
  } catch (e) {
    if (e instanceof DropboxProblem) return json({ error: 'dropbox', message: e.message }, e.passing ? 503 : 409);
    const why = e instanceof Error ? e.message : String(e);
    // The free plan's daily allowance, shared by every database on the account. It starts again at midnight UTC.
    if (/daily row (read|write) limit/i.test(why)) return json({ error: 'allowance' }, 429);
    // Kept in the server log without the data; the app gets no detail.
    console.error('database', action, why.slice(0, 200));
    return json({ error: 'database' }, 503);
  }
}
