import { admit, type AccessEnv } from '../../../server/access';
import { DropboxProblem, backupPart, readBackups, forgetDropbox, keepDropbox } from '../../../server/backup';
import { MAX_TABS, changesSince } from '../../../server/changes';
import { makeTables, noteDevice, noteRestore, noteSums, noteTab, readRows, saveRows, usedToday, type D1, type DeviceFound, type Found, type RowIn, type SumsFound, type TabNote } from '../../../server/database';
import { CannotEdit, edit, type Edit } from '../../../server/edit';
import { OtherLeads, askLeads, leadsFrom, noteApart, noteInSheet, setLeads, sheetFrom, takeTurn, whoLeads, type ApartNote, type TabApart } from '../../../server/leads';
import { BULK } from '../../../server/limits';
import { overview } from '../../../server/overview';

// Cloudflare Pages Function: the front door to the dashboard's own database.
// Nothing else can reach the database.
//
// - Every request needs a verified Cloudflare Access login (ACCESS_TEAM_DOMAIN
//   and ACCESS_AUD set) and has to come from the dashboard's own pages.
// - The database is a D1 binding called HEALTH_DB. Without it these routes
//   answer 501 and the app carries on with the sheet alone.
// - Your Google sheet leads until you hand over to the database
//   (server/leads.ts). While it does, the app sends the rows that change there,
//   and compares the two once a day or when asked. After that the app saves here
//   (server/edit.ts).
// - Copies, checks and backups stop for the day at a share of the free
//   allowance (server/limits.ts), whatever the app asks for.
// - A backup goes to Dropbox once a day, a part per request (server/backup.ts).
//
// POST /api/data/overview                                            -> { tabs, usage, days, bytes, sheet, checks, sums, devices, backups }
// POST /api/data/leads                                               -> { leads: 'sheet' or 'database', sheet }
// POST /api/data/read   { tab, after, limit, from, everyday }        -> { rows: [[row, cells]], more }
// POST /api/data/lead   { to: 'sheet' or 'database' }                -> { done }
// POST /api/data/insheet { by, sheet } or { by, mark, done, left }   -> { mark }, { other } or {} (server/leads.ts)
// POST /api/data/apart  { compared, apart, daily }                   -> { apart } (server/leads.ts)
// POST /api/data/changes { mark, tabs }                              -> { leads, inSheet, mark, more, over, tabs, rows, was } (server/changes.ts)
// POST /api/data/save   { tab, rows, gone, leads }                   -> { usage }
// POST /api/data/edit   { id, edits }                                -> { added } (server/edit.ts)
// POST /api/data/note   { tab, position, rows, copied, differences,
//                         sheet, check: { day, found } }             -> { tab }
// POST /api/data/sums   { day, cells, own, other, examples }         -> { sums }
// POST /api/data/device { id, name, built, follows, day, rows, asked,
//                         other, examples, entered }                 -> { device }
// POST /api/data/restore { tab }                                     -> {}
// POST /api/data/backup { day, start }                               -> { done, rows, backups }
// POST /api/data/dropbox { appKey, refresh } or { off: true }        -> { backups }

interface Env extends AccessEnv { HEALTH_DB?: D1 }
interface Ctx { request: Request; env: Env; params: { action?: string | string[] } }

/** One request's limits. D1 takes at most 2 MB in one value; the app sends far less at a time. */
const MAX_BODY = 1_500_000;
const MAX_ROWS = 2_000;
const MAX_CELLS = 1_000;
/** Tabs in one save. Each takes a few questions to the database, and the free plan allows 50 per request. */
const MAX_EDITED = 5;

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
const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= 200;
const areTexts = (v: unknown, most = 500): v is string[] => Array.isArray(v) && v.length <= most && v.every(isText);
/** A few examples: `words` say where each one is, `values` are the cells. */
const areExamples = (v: unknown, words: string[], values: string[]) => Array.isArray(v) && v.length <= 10
  && v.every((x: Record<string, unknown> | null) => !!x && words.every((k) => isText(x[k])) && values.every((k) => isShort(x[k])) && isDay(x.day ?? null));
const isFound = (v: unknown): v is Found => {
  const { missed, cells } = (v ?? {}) as { missed?: unknown; cells?: unknown };
  return v === null || (isCount(missed) && areExamples(cells, ['cell', 'column'], ['sheet', 'database']));
};
const isCheck = (v: unknown): v is TabNote['check'] => {
  const { day, found } = (v ?? {}) as { day?: unknown; found?: unknown };
  return v === undefined || (isToday(day) && isFound(found));
};
const isSums = (v: Record<string, unknown>) => isToday(v.day) && [v.cells, v.own, v.other].every(isCount) && areExamples(v.examples, ['tab', 'cell', 'column'], ['sheet', 'app']);
const isDevice = (v: Record<string, unknown>) => {
  const entered = (v.entered ?? {}) as Record<string, unknown>;
  return isToday(v.day) && isWord(v.id) && [v.name, v.built].every(isText) && [v.rows, v.asked, v.other, entered.cells, entered.other].every(isCount)
    && areExamples(v.examples, ['tab', 'cell', 'column'], ['sheet', 'database']) && areExamples(entered.examples, ['cell'], ['typed', 'sheet', 'app']);
};
const areApart = (v: unknown): v is TabApart[] => Array.isArray(v) && v.length <= 200
  && v.every((t: Record<string, unknown> | null) => !!t && isText(t.name) && [t.rows, t.more, t.less, t.other].every(isCount) && typeof t.missing === 'boolean' && areExamples(t.cells, ['cell', 'column'], ['sheet', 'database']));
const isDaily = (v: unknown): v is ApartNote['daily'] => {
  const { day, taken } = (v ?? {}) as Record<string, unknown>;
  return v === null || (isToday(day) && areApart(taken));
};
const isCells = (v: unknown, first: number) => Array.isArray(v) && first + v.length <= MAX_CELLS && v.every((c) => c === null || isCell(c));
const isEdit = (v: unknown): v is Edit => {
  const { do: what, tab, row, first, last, cells, rows } = (v ?? {}) as Record<string, unknown>;
  if (!isText(tab) || !tab) return false;
  if (what === 'tab') return true;
  if (!isCount(first)) return false;
  if (what === 'set') return isRowNo(row) && isCells(cells, first);
  return what === 'add' && (last === undefined || (isCount(last) && last >= first)) && Array.isArray(rows) && rows.length > 0 && rows.every((r) => isCells(r, first));
};
const areEdits = (v: unknown): v is Edit[] => Array.isArray(v) && v.length > 0 && v.length <= MAX_ROWS && v.every(isEdit)
  && v.reduce((n, e) => n + (e.do === 'add' ? e.rows.length : 1), 0) <= MAX_ROWS && new Set(v.map((e) => e.tab)).size <= MAX_EDITED && v.filter((e) => e.do === 'add').length <= MAX_EDITED;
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
    // Rows from the sheet mustn't land here once the database leads. An app that hasn't updated doesn't know about that.
    if ((action === 'save' || action === 'note') && body.leads !== 'database' && (await whoLeads(db)) === 'database') throw new OtherLeads('database');
    if (action === 'overview') {
      const [all, backups] = await Promise.all([overview(db), readBackups(db)]);
      return json({ ...all, backups });
    }
    if (action === 'leads') {
      const { results } = await askLeads(db).all();
      return json({ leads: leadsFrom(results), sheet: sheetFrom(results) });
    }
    if (action === 'lead') {
      if (body.to !== 'sheet' && body.to !== 'database') return json({ error: 'bad_request' }, 400);
      return json({ done: await setLeads(db, body.to) });
    }
    if (action === 'insheet') {
      const { by, sheet, mark, done, left = [] } = body;
      if (!isWord(by) || !areTexts(left)) return json({ error: 'bad_request' }, 400);
      if (mark === undefined && isWord(sheet)) return json(await takeTurn(db, by, sheet));
      if (!isText(mark)) return json({ error: 'bad_request' }, 400);
      await noteInSheet(db, by, mark, done === true, left);
      return json({});
    }
    if (action === 'apart') {
      const { compared, apart, daily } = body;
      if (!areTexts(compared) || !areApart(apart) || !isDaily(daily)) return json({ error: 'bad_request' }, 400);
      return json({ apart: await noteApart(db, { compared, apart, daily }) });
    }
    if (action === 'read' && tab) {
      // What the app needs to show your data isn't held to the share that copies and checks may use.
      if (body.everyday !== true && (await usedToday(db)).read >= BULK.read) return json({ error: 'allowance' }, 429);
      const after = isRowNo(body.after) ? body.after : 0;
      const limit = isRowNo(body.limit) ? Math.min(body.limit, MAX_ROWS) : MAX_ROWS;
      const from = typeof body.from === 'string' && isDay(body.from) ? body.from : null;
      return new Response(await readRows(db, tab, after, limit, from), { headers: HEADERS });
    }
    if (action === 'changes') {
      // Only rows that were saved are read, so this isn't held to the share that copies and checks may use.
      const { mark, tabs = null } = body;
      if (!isText(mark) || !(tabs === null || areTexts(tabs, MAX_TABS))) return json({ error: 'bad_request' }, 400);
      return new Response(await changesSince(db, mark, tabs), { headers: HEADERS });
    }
    if (action === 'save' && tab) {
      const rows = body.rows ?? [];
      const gone = body.gone ?? [];
      if (!Array.isArray(rows) || !Array.isArray(gone) || !(rows.length + gone.length) || rows.length > MAX_ROWS || gone.length > MAX_ROWS) return json({ error: 'bad_request' }, 400);
      if (!rows.every(isRow) || !gone.every(isRowNo)) return json({ error: 'bad_request' }, 400);
      if ((await usedToday(db)).written >= BULK.written) return json({ error: 'allowance' }, 429);
      return json({ usage: await saveRows(db, tab, rows, gone) });
    }
    if (action === 'edit') {
      // What you enter yourself: a few rows at a time, so this isn't held to that share either.
      if (!isWord(body.id) || !areEdits(body.edits)) return json({ error: 'bad_request' }, 400);
      return json(await edit(db, body.id, body.edits));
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
    if (action === 'device') {
      if (!isDevice(body)) return json({ error: 'bad_request' }, 400);
      const { id, name, built, follows, day, rows, asked, other, examples, entered } = body as unknown as DeviceFound;
      return json({ device: await noteDevice(db, { id, name, built, follows: follows === true, day, rows, asked, other, examples, entered }) });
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
    if (e instanceof OtherLeads) return json({ error: 'leads', leads: e.leads }, 409);
    if (e instanceof CannotEdit) return json({ error: 'bad_request', message: e.message }, 400);
    if (e instanceof DropboxProblem) return json({ error: 'dropbox', message: e.message }, e.passing ? 503 : 409);
    const why = e instanceof Error ? e.message : String(e);
    // The free plan's daily allowance, shared by every database on the account. It starts again at midnight UTC.
    if (/daily row (read|write) limit/i.test(why)) return json({ error: 'allowance' }, 429);
    // Kept in the server log without the data; the app gets no detail.
    console.error('database', action, why.slice(0, 200));
    return json({ error: 'database' }, 503);
  }
}
