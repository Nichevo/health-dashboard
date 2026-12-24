// What the Android app may do with the dashboard's own database: its widgets,
// tiles and reminders. It has a key instead of a login, kept on the phone, so
// it only gets at what those show and save. Of Tracking that's the days, your
// supplements, and when a fast started and ended.
//
// The phone asks for cells by their range and gives them as you would type
// them, as it does with your Google sheet. While that still leads, it saves
// there first and then the same here. Once a day it looks whether both would
// show the same, and says so.

import { buildHeaderMap, columnLetter } from '../src/data/headers';
import { parseRange, type Place } from '../src/data/ranges';
import { TRACKING_TAB, resolveColumns } from '../src/data/tracking';
import { asStored } from '../src/data/typed';
import { hasChanged } from './changes';
import { addUse, type D1, type D1Result } from './database';
import { CannotEdit, edit, type CellsIn, type Edit } from './edit';
import { FEED, type FeedNote } from './feed';
import { askLeads, leadsFrom, type Leads } from './leads';

type Cell = string | number | boolean;

/** The tabs it uses. In Settings you can give them another name, such as `tab.fasts`. */
const TABS = {
  settings: 'Settings', tracking: TRACKING_TAB, fasts: 'Fasts', drinks: 'My Water', supplement_log: 'Supplement log',
  sleep_times: 'Sleep times', checkins: 'Check-ins', plan: 'Plan', supplement_list: 'Supplement list', supplement_bottles: 'Supplement bottles',
};
type Tab = keyof typeof TABS;
/** The rows of these are days, the oldest first. The phone only needs the last ones. */
const BY_DAY: Tab[] = ['tracking', 'fasts', 'drinks', 'supplement_log', 'sleep_times', 'checkins'];
const READ_ONLY: Tab[] = ['plan', 'supplement_list', 'supplement_bottles'];
/** The settings that you can change on the phone. */
const OWN_SETTINGS = ['remind_fast', 'remind_supps', 'remind_water', 'remind_bed', 'quiet_hours'];

/** The last time it asked, its version, and whether it can show notifications. */
export interface PhoneSeen { at: string; app: string; shows: boolean }
/** What it found on its last look: the things that weren't the same, or since when everything was. */
export interface PhoneCheck { day: string; off: string[]; since: string | null }

export interface Phone {
  /** The id of its key. */
  id: string;
  /** The other half of it, until the phone has that. */
  secret?: string;
  /** When you entered the key. */
  at: string;
  /** What Settings says about the names of its tabs and columns. */
  names: Record<string, string>;
  seen?: PhoneSeen;
  check?: PhoneCheck;
}
/** What the app shows about it. `waiting` is a key that the phone hasn't got yet. */
export interface PhoneNote { at: string; waiting: boolean; seen: PhoneSeen | null; check: PhoneCheck | null }

export const PHONE = 'phone';

export const phoneFrom = (value: string | undefined): Phone | null => JSON.parse(value ?? 'null') as Phone | null;
export const noteOf = (p: Phone | null): PhoneNote | null => p && { at: p.at, waiting: !!p.secret, seen: p.seen ?? null, check: p.check ?? null };

const readPhone = async (db: D1) => phoneFrom((await db.prepare(`SELECT value FROM facts WHERE name = '${PHONE}'`).bind().all<{ value: string }>()).results[0]?.value);
/** The phone, when this is its key. */
export const phoneWith = async (db: D1, key: string): Promise<Phone | null> => { const p = await readPhone(db); return p?.id === key ? p : null; };
/** Changes some of what's kept, as long as it still has this key. */
const note = (db: D1, p: Phone, change: string, ...values: string[]) => db.prepare(`UPDATE facts SET value = ${change} WHERE name = '${PHONE}' AND value ->> '$.id' = ?1`).bind(p.id, ...values).all();

// ---------- its key ----------

/** The names that Settings gives to what the phone uses. */
const namesIn = (settings: Cell[][]) => Object.fromEntries(settings.map(([k, v]) => [String(k ?? '').trim(), String(v ?? '').trim()])
  .filter(([k, v]) => v && (k in { supplement_group: 1, 'column.fastStart': 1, 'column.fastEnd': 1 } || (k.startsWith('tab.') && k.slice(4) in TABS))));

/** Lets a phone in with this key from now on, and no other one. False when it's the key of healthsync. */
export async function keepPhone(db: D1, id: string, secret: string): Promise<boolean> {
  const feed = (await db.prepare(`SELECT value ->> '$.key' AS key FROM facts WHERE name = '${FEED}'`).bind().all<{ key: string | null }>()).results[0];
  if (feed?.key === id) return false;
  const names = namesIn((await rowsOf(db, TABS.settings, 1, null)).map((r) => r.cells));
  const phone: Phone = { id, secret, at: new Date().toISOString(), names };
  await db.prepare(`INSERT INTO facts (name, value) VALUES ('${PHONE}', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(phone)).all();
  return true;
}
export const forgetPhone = (db: D1) => db.prepare(`DELETE FROM facts WHERE name = '${PHONE}'`).bind().all();

/** The key, to pass on to the phone. Nothing once that has it. */
export async function keyForPhone(db: D1): Promise<{ id: string; secret: string } | null> {
  const p = await readPhone(db);
  return p?.secret ? { id: p.id, secret: p.secret } : null;
}

// ---------- how it stands ----------

/** How often it's noted that the phone still asks. */
const SEEN_MS = 6 * 3_600_000;
/** After this long without the phone, a run of healthsync that needs a look goes by email again. */
const GONE_MS = 2 * 86_400_000;

/**
 * What the phone asks before anything else: which of the two leads, whether
 * something in its tabs changed since a mark, and how healthsync's last run
 * went, which it shows when that needs a look.
 */
export async function look(db: D1, p: Phone, mark: string, app: string, shows: boolean) {
  const names = (Object.keys(TABS) as Tab[]).map((t) => nameOf(p, t));
  const [lead, tabs, runs] = await db.batch([
    askLeads(db),
    db.prepare(`SELECT name FROM tabs WHERE name IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(names)),
    db.prepare(`SELECT value FROM facts WHERE name = '${FEED}'`),
  ]);
  const run = JSON.parse(String(runs.results[0]?.value ?? 'null')) as FeedNote | null;
  if (p.secret || !p.seen || p.seen.app !== app || p.seen.shows !== shows || Date.now() - Date.parse(p.seen.at) > SEEN_MS) {
    const seen: PhoneSeen = { at: new Date().toISOString(), app, shows };
    // It has the key by now, so the other half of that needn't be kept here.
    await note(db, p, `json_remove(json_set(value, '$.seen', json(?2)), '$.secret')`, JSON.stringify(seen));
  }
  return {
    leads: leadsFrom(lead.results),
    ...(await hasChanged(db, mark, names)),
    tabs: tabs.results.map((t) => String(t.name)),
    run: run && { at: run.at, how: run.how, notes: run.notes },
  };
}

/** Notes what the phone found when it held the two against each other. `off` are the things that weren't the same. */
export async function notePhoneCheck(db: D1, p: Phone, day: string, off: string[]): Promise<void> {
  const check: PhoneCheck = { day, off, since: off.length ? null : p.check?.since ?? day };
  await note(db, p, `json_set(value, '$.check', json(?2))`, JSON.stringify(check));
}

/** Whether your phone shows a run of healthsync that needs a look. */
export async function phoneShows(db: D1): Promise<boolean> {
  const seen = (await readPhone(db))?.seen;
  return !!seen?.shows && Date.now() - Date.parse(seen.at) < GONE_MS;
}

// ---------- reading ----------

interface Row { row: number; day: string | null; cells: Cell[] }

const nameOf = (p: Phone, tab: Tab) => p.names[`tab.${tab}`] || TABS[tab];
/** Tracking has its headings in the first few rows, the others in the first one. */
const HEAD_ROWS = 10;
/** Rows read at a time, from the last one back, until this many in a row are from before the day that was asked for. */
const BLOCK = 200;
const SURE = 10;

/** A range, and which of its tabs that's in. */
function placeOf(p: Phone, range: string): Place & { tab: Tab } {
  const place = parseRange(range);
  const tab = place && (Object.keys(TABS) as Tab[]).find((t) => nameOf(p, t) === place.name);
  if (!tab) throw new CannotEdit(`Your phone has no use for ${range}.`);
  return { ...place, tab };
}

/** The rows of a tab from one to another. With `since` only the last ones: at least a block, and all from that day on. */
async function rowsOf(db: D1, name: string, from: number, to: number | null, since: string | null = null, got: D1Result<unknown>[] = []): Promise<Row[]> {
  const ask = async (where: string, ...more: number[]) => {
    const part = await db.prepare(`SELECT row_no, day, cells FROM sheet_rows WHERE tab = ?1 AND ${where}`).bind(name, ...more).all<{ row_no: number; day: string | null; cells: string }>();
    got.push(part);
    return part.results.map((r): Row => ({ row: r.row_no, day: r.day, cells: JSON.parse(r.cells) as Cell[] }));
  };
  if (!since) return ask(`row_no BETWEEN ?2 AND ?3 ORDER BY row_no`, from, to ?? 1e9);
  let rows: Row[] = [];
  for (;;) {
    const part = await ask(`row_no BETWEEN ?2 AND ?3 ORDER BY row_no DESC LIMIT ${BLOCK}`, from, rows.length ? rows[0].row - 1 : 1e9);
    // The first of these are the oldest.
    const enough = part.length < BLOCK || part.slice(-SURE).every((r) => r.day !== null && r.day < since);
    rows = [...part.reverse(), ...rows];
    if (enough) return rows[0]?.row > from ? [...(await ask(`row_no BETWEEN ?2 AND ?3 ORDER BY row_no`, from, Math.min(HEAD_ROWS, rows[0].row - 1))), ...rows] : rows;
  }
}

/** The columns of Tracking that it gets at, and how many rows are headings: those can be read in full. */
async function tracking(db: D1, p: Phone, got: D1Result<unknown>[] = []) {
  const top = await rowsOf(db, nameOf(p, 'tracking'), 1, HEAD_ROWS, null, got);
  const head = Array.from({ length: HEAD_ROWS }, (_, i) => top.find((r) => r.row === i + 1)?.cells ?? []);
  if (!head.some((r) => String(r[0] ?? '').trim().toLowerCase() === 'date')) return { heads: 0, day: 0, columns: new Set<number>() };
  const map = buildHeaderMap(head);
  const columns = Object.fromEntries(Object.entries(p.names).filter(([k]) => k.startsWith('column.')).map(([k, v]) => [k.slice(7), v]));
  const { fields, supplements, dateColumn } = resolveColumns(map, { columns, supplementGroup: p.names.supplement_group || 'Vits' });
  return { heads: map.headerRowCount, day: dateColumn.index, columns: new Set([...supplements, fields.fastStart, fields.fastEnd].flatMap((c) => (c ? [c.index] : []))) };
}

/** The cells of some ranges, as Google gives them: rows from the first one on, without the blanks at the end. */
export async function readCells(db: D1, p: Phone, ranges: string[], since: string | null): Promise<Cell[][][]> {
  const places = ranges.map((r) => placeOf(p, r));
  const got: D1Result<unknown>[] = [];
  const mine = places.some((x) => x.tab === 'tracking') ? await tracking(db, p, got) : null;
  const out: Cell[][][] = [];
  for (const { name, tab, left, right, top, bottom } of places) {
    const rows = await rowsOf(db, name, top + 1, bottom === Infinity ? null : bottom, bottom === Infinity && BY_DAY.includes(tab) ? since : null, got);
    const values: Cell[][] = [];
    for (const r of rows) {
      const open = tab !== 'tracking' || r.row <= mine!.heads;
      const cells = r.cells.map((v, c) => (open || c === mine!.day || mine!.columns.has(c) ? v : '')).slice(left, right);
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (!cells.length) continue;
      while (values.length < r.row - 1 - top) values.push([]);
      values.push(cells);
    }
    // You can give a tab another name at any time.
    if (tab === 'settings' && !left && right > 1) await keepNames(db, p, namesIn(values));
    out.push(values);
  }
  await addUse(db, got).catch(() => undefined);
  return out;
}

async function keepNames(db: D1, p: Phone, names: Record<string, string>): Promise<void> {
  if (JSON.stringify(names) !== JSON.stringify(p.names)) await note(db, p, `json_set(value, '$.names', json(?2))`, JSON.stringify(names));
}

// ---------- saving ----------

/** What goes in the cells from the first one of a range on, as you would type it. */
export interface Typed { range: string; values: Cell[][] }

const no = (range: string) => new CannotEdit(`Your phone can't save in ${range}.`);
const stored = (line: Cell[]): CellsIn => line.map(asStored);

/** Puts something in cells. */
export async function setCells(db: D1, p: Phone, id: string, leads: Leads, typed: Typed[]): Promise<void> {
  const places = typed.map((t) => ({ ...placeOf(p, t.range), ...t }));
  const mine = places.some((x) => x.tab === 'tracking') ? await tracking(db, p) : null;
  const edits: Edit[] = [];
  for (const { range, values, name, tab, top, left } of places) {
    if (READ_ONLY.includes(tab)) throw no(range);
    if (tab === 'tracking' && (top < mine!.heads || values.some((line) => line.some((_, i) => !mine!.columns.has(left + i))))) throw no(range);
    if (tab === 'settings') {
      // The value of one that's there, or all of a new one that your sheet has got already.
      const [row] = await rowsOf(db, name, top + 1, top + 1);
      const there = row?.cells.some((c) => c !== '');
      const [line] = values;
      const mine = OWN_SETTINGS.includes(String((there ? row.cells : line)[0]).trim());
      if (!mine || values.length !== 1 || (there ? left !== 1 || line.length !== 1 : left)) throw no(range);
    }
    values.forEach((line, i) => edits.push({ do: 'set', tab: name, row: top + 1 + i, first: left, cells: stored(line) }));
  }
  if (edits.length) await edit(db, id, edits, leads);
}

/** Adds rows below the last one, and says where: 'Fasts'!A12:I12. */
export async function addRows(db: D1, p: Phone, id: string, leads: Leads, { range, values }: Typed): Promise<string> {
  const { name, tab, left, right } = placeOf(p, range);
  const wide = Math.max(1, ...values.map((line) => line.length));
  const isMine = tab === 'tracking' ? !left && wide === 1 && values.length === 1 : tab === 'settings' ? !left && values.every((line) => OWN_SETTINGS.includes(String(line[0]))) : !READ_ONLY.includes(tab);
  if (!isMine) throw no(range);
  // For one column, only that one says where the last row is.
  const { added: [row] } = await edit(db, id, [{ do: 'add', tab: name, first: left, ...(right - left > 1 ? {} : { last: left }), rows: values.map(stored) }], leads);
  return `'${name.replace(/'/g, "''")}'!${columnLetter(left)}${row}:${columnLetter(left + wide - 1)}${row + values.length - 1}`;
}

/** Makes one of its tabs, when that isn't there yet. */
export async function addPhoneTab(db: D1, p: Phone, id: string, leads: Leads, name: string): Promise<void> {
  const { tab } = placeOf(p, `'${name.replace(/'/g, "''")}'!A1`);
  if (tab === 'tracking' || READ_ONLY.includes(tab)) throw no(name);
  await edit(db, id, [{ do: 'tab', tab: name }], leads);
}
