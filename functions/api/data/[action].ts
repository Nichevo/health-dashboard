import { admit } from '../../../server/access';
import { backupPart, readBackups, forgetDropbox, keepDropbox } from '../../../server/backup';
import { MAX_TABS, changesSince } from '../../../server/changes';
import { noteDevice, noteRestore, noteSums, noteTab, readRows, saveRows, usedToday, type DeviceFound, type Found, type RowIn, type SumsFound, type TabNote } from '../../../server/database';
import { HEADERS, MAX_CELLS, MAX_ROWS, areEdits, areExamples, areTexts, atTheDoor, badRequest, isCell, isCount, isDay, isRowNo, isText, isToday, isWord, json, usedUp, type Knock } from '../../../server/door';
import { edit } from '../../../server/edit';
import { OtherLeads, askLeads, leadsFrom, noteApart, noteInSheet, setLeads, sheetFrom, takeTurn, whoLeads, type ApartNote, type TabApart } from '../../../server/leads';
import { BULK } from '../../../server/limits';
import { overview } from '../../../server/overview';
import { forgetPhone, keepPhone, keyForPhone } from '../../../server/phone';

// Cloudflare Pages Function: the app's front door to the dashboard's own
// database. healthsync and your phone's widgets each have one of their own
// (functions/api/feed and functions/api/phone). Nothing else can reach the
// database.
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
// POST /api/data/phone  { id, secret }, { off: true } or {}          -> { key: { id, secret }, as long as the phone hasn't got it }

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
const isRow = (r: unknown): r is RowIn =>
  Array.isArray(r) && r.length === 3 && isRowNo(r[0]) && isDay(r[1]) && Array.isArray(r[2]) && r[2].length > 0 && r[2].length <= MAX_CELLS && r[2].every(isCell);

export const onRequestPost = (knock: Knock): Promise<Response> => atTheDoor(knock, admit, async (db, action, body, tab) => {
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
    if (body.to !== 'sheet' && body.to !== 'database') return badRequest();
    return json({ done: await setLeads(db, body.to) });
  }
  if (action === 'insheet') {
    const { by, sheet, mark, done, left = [] } = body;
    if (!isWord(by) || !areTexts(left)) return badRequest();
    if (mark === undefined && isWord(sheet)) return json(await takeTurn(db, by, sheet));
    if (!isText(mark)) return badRequest();
    await noteInSheet(db, by, mark, done === true, left);
    return json({});
  }
  if (action === 'apart') {
    const { compared, apart, daily } = body;
    if (!areTexts(compared) || !areApart(apart) || !isDaily(daily)) return badRequest();
    return json({ apart: await noteApart(db, { compared, apart, daily }) });
  }
  if (action === 'read' && tab) {
    // What the app needs to show your data isn't held to the share that copies and checks may use.
    if (body.everyday !== true && (await usedToday(db)).read >= BULK.read) return usedUp();
    const after = isRowNo(body.after) ? body.after : 0;
    const limit = isRowNo(body.limit) ? Math.min(body.limit, MAX_ROWS) : MAX_ROWS;
    const from = typeof body.from === 'string' && isDay(body.from) ? body.from : null;
    return new Response(await readRows(db, tab, after, limit, from), { headers: HEADERS });
  }
  if (action === 'changes') {
    // Only rows that were saved are read, so this isn't held to the share that copies and checks may use.
    const { mark, tabs = null } = body;
    if (!isText(mark) || !(tabs === null || areTexts(tabs, MAX_TABS))) return badRequest();
    return new Response(await changesSince(db, mark, tabs), { headers: HEADERS });
  }
  if (action === 'save' && tab) {
    const rows = body.rows ?? [];
    const gone = body.gone ?? [];
    if (!Array.isArray(rows) || !Array.isArray(gone) || !(rows.length + gone.length) || rows.length > MAX_ROWS || gone.length > MAX_ROWS) return badRequest();
    if (!rows.every(isRow) || !gone.every(isRowNo)) return badRequest();
    if ((await usedToday(db)).written >= BULK.written) return usedUp();
    return json({ usage: await saveRows(db, tab, rows, gone) });
  }
  if (action === 'edit') {
    // What you enter yourself: a few rows at a time, so this isn't held to that share either.
    if (!isWord(body.id) || !areEdits(body.edits)) return badRequest();
    return json(await edit(db, body.id, body.edits));
  }
  if (action === 'note' && tab) {
    const { position, rows = null, copied, differences, sheet, check } = body;
    if (!(rows === null || isCount(rows)) || !isCount(differences) || !(sheet === undefined || isWord(sheet)) || !isCheck(check)) return badRequest();
    return json({ tab: await noteTab(db, tab, { position: isCount(position) ? position : 0, rows, copied: copied === true, differences, sheet, check }) });
  }
  if (action === 'sums') {
    if (!isSums(body)) return badRequest();
    const { day, cells, own, other, examples } = body as unknown as SumsFound;
    return json({ sums: await noteSums(db, { day, cells, own, other, examples }) });
  }
  if (action === 'device') {
    if (!isDevice(body)) return badRequest();
    const { id, name, built, follows, day, rows, asked, other, examples, entered } = body as unknown as DeviceFound;
    return json({ device: await noteDevice(db, { id, name, built, follows: follows === true, day, rows, asked, other, examples, entered }) });
  }
  if (action === 'restore' && tab) {
    await noteRestore(db, tab);
    return json({});
  }
  if (action === 'backup') {
    if (!isToday(body.day)) return badRequest();
    if ((await usedToday(db)).read >= BULK.read) return usedUp();
    return json(await backupPart(db, body.day, body.start === true));
  }
  if (action === 'dropbox') {
    if (body.off === true) await forgetDropbox(db);
    else if (isWord(body.appKey) && isWord(body.refresh)) await keepDropbox(db, body.appKey, body.refresh);
    else return badRequest();
    return json({ backups: await readBackups(db) });
  }
  if (action === 'phone') {
    const { id, secret, off } = body;
    if (off === true) await forgetPhone(db);
    else if (id !== undefined) {
      if (!isWord(id) || !isWord(secret)) return badRequest();
      if (!(await keepPhone(db, id, secret))) return json({ key: null, ofHealthsync: true });
    }
    return json({ key: await keyForPhone(db) });
  }
  return undefined;
});
