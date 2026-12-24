import { admitKey } from '../../../server/access';
import { changesSince } from '../../../server/changes';
import { readRows, usedToday } from '../../../server/database';
import { HEADERS, MAX_ROWS, areEdits, areExamples, areTexts, atTheDoor, badRequest, isCount, isDay, isLeads, isRowNo, isText, isToday, isWord, json, otherKey, usedUp, type Body, type Knock } from '../../../server/door';
import { edit } from '../../../server/edit';
import { FEED_TABS, FOOD_CELLS, noteRun, putFood, type FeedRun, type FoodDay } from '../../../server/feed';
import { BULK } from '../../../server/limits';
import { phoneShows, phoneWith } from '../../../server/phone';

// Cloudflare Pages Function: the front door for healthsync, the program that
// fetches Oura and FatSecret (server/feed.ts).
//
// - It comes in with a key of its own, a Cloudflare service token, which Access
//   checks before a request gets here. That key opens this door only, and your
//   login doesn't open it, nor does the key of your phone.
// - It gets at the tabs that healthsync fills in. Of the others it only learns
//   the names.
// - `leads` is which of the two it takes to be the real one. When that's wrong
//   nothing is saved, and it hears so (409).
// - It stops for the day at the same share of the free allowance as copies.
//
// POST /api/feed/changes { mark, tabs }                  -> { leads, mark, more, over, tabs, rows } (server/changes.ts)
// POST /api/feed/read   { tab, after, limit }            -> { rows: [[row, cells]], more }
// POST /api/feed/edit   { id, leads, edits }             -> { added } (server/edit.ts)
// POST /api/feed/food   { id, leads, days, onlyEmpty }   -> { same, changed, kept, without }
// POST /api/feed/run    { day, how, notes, before, waiting } -> { healthsync, phone: whether your phone shows it }

const isMine = (tab: unknown) => FEED_TABS.includes(tab as string);
/** Days in one save: as many as a month has, and each is a few cells. */
const MAX_DAYS = 31;
const areDays = (v: unknown): v is FoodDay[] => Array.isArray(v) && v.length > 0 && v.length <= MAX_DAYS
  && v.every((d) => Array.isArray(d) && d.length === FOOD_CELLS + 1 && d[0] !== null && isDay(d[0]) && d.slice(1).every((c) => c === null || (typeof c === 'number' && Number.isFinite(c))));
const isRun = (v: Body) => {
  const { rows, other, examples } = (v.before ?? {}) as Body;
  return isToday(v.day) && ['ok', 'warning', 'failed'].includes(v.how as string) && areTexts(v.notes, 20) && isCount(v.waiting)
    && (v.before === null || (isCount(rows) && isCount(other) && areExamples(examples, ['tab', 'cell', 'column'], ['sent', 'database'])));
};

export const onRequestPost = (knock: Knock): Promise<Response> => atTheDoor(knock, admitKey, async (db, action, body, tab, key) => {
  if (await phoneWith(db, key)) return otherKey();
  const { id, leads, mark, tabs, edits, days } = body;
  if (action === 'changes') {
    if (!isText(mark) || !areTexts(tabs) || !tabs.every(isMine)) return badRequest();
    return new Response(await changesSince(db, mark, tabs), { headers: HEADERS });
  }
  if (action === 'read' && isMine(tab)) {
    if ((await usedToday(db)).read >= BULK.read) return usedUp();
    return new Response(await readRows(db, tab!, isRowNo(body.after) ? body.after : 0, isRowNo(body.limit) ? Math.min(body.limit, MAX_ROWS) : MAX_ROWS), { headers: HEADERS });
  }
  if (action === 'edit') {
    if (!isWord(id) || !isLeads(leads) || !areEdits(edits) || !edits.every((e) => isMine(e.tab))) return badRequest();
    if ((await usedToday(db)).written >= BULK.written) return usedUp();
    return json(await edit(db, id, edits, leads));
  }
  if (action === 'food') {
    if (!isWord(id) || !isLeads(leads) || !areDays(days)) return badRequest();
    if ((await usedToday(db)).written >= BULK.written) return usedUp();
    return json(await putFood(db, id, leads, days, body.onlyEmpty === true));
  }
  if (action === 'run') {
    if (!isRun(body)) return badRequest();
    const { day, how, notes, before, waiting } = body as unknown as FeedRun;
    return json({ healthsync: await noteRun(db, { day, how, notes, before, waiting }, key), phone: await phoneShows(db) });
  }
  return undefined;
});
