import { admitKey } from '../../../server/access';
import { areTexts, atTheDoor, badRequest, isCell, isDay, isLeads, isText, isToday, isWord, json, otherKey, type Body, type Knock } from '../../../server/door';
import { addPhoneTab, addRows, look, notePhoneCheck, phoneWith, readCells, setCells, type Typed } from '../../../server/phone';

// Cloudflare Pages Function: the front door for the Android app, so for your
// widgets, tiles and reminders (server/phone.ts).
//
// - It comes in with a key of its own, a Cloudflare service token, which Access
//   checks before a request gets here. Only the one that you entered in the
//   dashboard opens this door. It opens no other door, and your login doesn't
//   open this one.
// - It gets at what the widgets show and save, by range and as you would type
//   it, as with your Google sheet.
// - `leads` is which of the two it takes to be the real one. When that's wrong
//   nothing is saved, and it hears so (409).
//
// POST /api/phone/hello {}                                       -> { ok }
// POST /api/phone/look  { mark, app, shows }                     -> { leads, mark, changed, tabs, run }
// POST /api/phone/read  { ranges, since }                        -> { values: [the rows of each range] }
// POST /api/phone/set   { id, leads, data: [{ range, values }] } -> {}
// POST /api/phone/add   { id, leads, range, values }             -> { range: where it went }
// POST /api/phone/tab   { id, leads, name }                      -> {}
// POST /api/phone/check { day, off }                             -> {}

/** A tap is a row or a few cells. */
const MAX_LINES = 60;
const MAX_WIDE = 200;
const isTyped = (v: unknown): v is Typed => {
  const { range, values } = (v ?? {}) as Body;
  return isText(range) && Array.isArray(values) && values.length > 0 && values.length <= MAX_LINES
    && values.every((line) => Array.isArray(line) && line.length <= MAX_WIDE && line.every((c) => isCell(c) && String(c).length <= 5_000));
};

export const onRequestPost = (knock: Knock): Promise<Response> => atTheDoor(knock, admitKey, async (db, action, body, _tab, key) => {
  const phone = await phoneWith(db, key);
  if (!phone) return otherKey();
  if (action === 'hello') return json({ ok: true });
  if (action === 'look') {
    const { mark, app, shows } = body;
    if (!isText(mark) || !isText(app)) return badRequest();
    return json(await look(db, phone, mark, app, shows === true));
  }
  if (action === 'read') {
    const { ranges, since = null } = body;
    if (!areTexts(ranges, 20) || !isDay(since)) return badRequest();
    return json({ values: await readCells(db, phone, ranges, since as string | null) });
  }
  if (action === 'check') {
    const { day, off } = body;
    if (!isToday(day) || !areTexts(off, 20)) return badRequest();
    await notePhoneCheck(db, phone, day, off);
    return json({});
  }
  const { id, leads, data, name } = body;
  if (!['set', 'add', 'tab'].includes(action)) return undefined;
  if (!isWord(id) || !isLeads(leads)) return badRequest();
  if (action === 'set') {
    if (!Array.isArray(data) || !data.length || data.length > MAX_LINES || !data.every(isTyped)) return badRequest();
    await setCells(db, phone, id, leads, data);
    return json({});
  }
  if (action === 'add') {
    if (!isTyped(body)) return badRequest();
    return json({ range: await addRows(db, phone, id, leads, { range: body.range, values: body.values }) });
  }
  if (!isText(name) || !name) return badRequest();
  await addPhoneTab(db, phone, id, leads, name);
  return json({});
});
