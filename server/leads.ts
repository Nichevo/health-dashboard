// Which of the two is the real one: your Google sheet, or this database.
//
// It starts with the sheet. Every device finds out from here, so they all turn
// over at the same moment, also one that was off at the time. Once the database
// leads, your devices keep the sheet up to date from it, one at a time
// (src/data/keepSheet.ts), and look once a day for what you put there yourself
// (src/data/apart.ts). How far that is and whose turn it is, is kept here.

import { isTaken, logLine, type D1, type D1Statement, type MissedCell } from './database';

export type Leads = 'sheet' | 'database';
type Fact = Record<string, unknown>;

/** Asked together with other things. Its answer goes through `leadsFrom` and the like. */
export const askLeads = (db: D1): D1Statement => db.prepare(`SELECT name, value FROM facts WHERE name IN ('leads', 'sheet', 'in sheet')`);
const fact = (rows: Fact[], name: string) => rows.find((f) => f.name === name)?.value as string | undefined;
export const leadsFrom = (rows: Fact[]): Leads => (fact(rows, 'leads') === 'database' ? 'database' : 'sheet');
/** Which sheet goes with this database. */
export const sheetFrom = (rows: Fact[]): string | null => fact(rows, 'sheet') ?? null;
/** How far the sheet is. Null while that leads itself. */
export function inSheetFrom(rows: Fact[]): InSheet | null {
  const now = leadsFrom(rows) === 'database' ? (JSON.parse(fact(rows, 'in sheet') ?? 'null') as InSheet | null) : null;
  return now && { mark: now.mark, at: now.at, left: now.left ?? [] };
}

export const whoLeads = async (db: D1): Promise<Leads> => leadsFrom((await askLeads(db).all()).results);

/** What was asked only makes sense when the other one leads. The device has to look again. */
export class OtherLeads extends Error {
  constructor(readonly leads: Leads) { super(`The ${leads} leads.`); }
}

/** How often the switch is tried again when saves keep coming in between. */
const TRIES = 5;

/**
 * Lets the other one lead from now on. The two have to hold the same by then.
 * False when something was saved here that the sheet hasn't got yet: it can't
 * take over then, because that would be lost.
 */
export async function setLeads(db: D1, to: Leads): Promise<boolean> {
  for (let tries = 1; ; tries++) {
    const { leads, no, passed } = (await db.prepare(
      `SELECT (SELECT value FROM facts WHERE name = 'leads') AS leads, (SELECT MAX(no) FROM log) AS no,
        (SELECT CAST(value ->> '$.mark' AS INTEGER) FROM facts WHERE name = 'in sheet') AS passed`,
    ).bind().all<{ leads: Leads | null; no: number | null; passed: number | null }>()).results[0];
    // Asked twice, because the first answer got lost.
    if ((leads ?? 'sheet') === to) return true;
    if (to === 'sheet' && (no ?? 0) > (passed ?? 0)) return false;
    try {
      await db.batch([
        db.prepare(`INSERT INTO facts (name, value) VALUES ('leads', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(to),
        // The next line of the log too, so that a save that's under way looks again (server/edit.ts), and this does when that was first.
        logLine(db, '', [], (no ?? 0) + 1),
        db.prepare(`INSERT INTO facts (name, value) SELECT 'in sheet', json_object('mark', no || ' ' || at, 'at', at, 'until', 0, 'left', json('[]')) FROM log WHERE no = ?1
          ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind((no ?? 0) + 1),
      ]);
      return true;
    } catch (e) {
      if (tries >= TRIES || !isTaken(e)) throw e;
    }
  }
}

// ---------- keeping the sheet up to date ----------

export interface InSheet {
  /** The last change that has been passed on to it. */
  mark: string;
  /** When it had everything. */
  at: string | null;
  /** Tabs that didn't take all of it, because something else had been put there. '*' stands for every tab. */
  left: string[];
}

/** A turn that isn't given back ends by itself: that device was closed half way. */
const TURN_MS = 3 * 60_000;

/** Takes the turn, or keeps it. Nothing while another device is at it. `other` when this is a copy of another sheet than the one given. */
export async function takeTurn(db: D1, by: string, sheet: string): Promise<{ mark?: string; other?: true }> {
  const isOther = `SELECT 1 FROM facts WHERE name = 'sheet' AND value <> ?1`;
  const [other, turn] = await db.batch([
    db.prepare(isOther).bind(sheet),
    db.prepare(
      `UPDATE facts SET value = json_set(value, '$.until', ?2, '$.by', ?3)
       WHERE name = 'in sheet' AND (value ->> '$.until' < ?4 OR value ->> '$.by' = ?3) AND NOT EXISTS (${isOther}) RETURNING value ->> '$.mark' AS mark`,
    ).bind(sheet, Date.now() + TURN_MS, by, Date.now()),
  ]);
  if (other.results.length) return { other: true };
  return (turn.results[0] as { mark: string } | undefined) ?? {};
}

/** Notes how far the sheet is by now, and adds the tabs in `left`. With `done` it has everything, and the turn is over. */
export async function noteInSheet(db: D1, by: string, mark: string, done: boolean, left: string[] = []): Promise<void> {
  const now = (await db.prepare(`SELECT value FROM facts WHERE name = 'in sheet'`).bind().all<{ value: string }>()).results[0];
  const had = JSON.parse(now?.value ?? 'null') as InSheet | null;
  if (!had) return;
  const next = { ...had, mark, by, until: done ? 0 : Date.now() + TURN_MS, at: done ? new Date().toISOString() : had.at, left: [...new Set([...(had.left ?? []), ...left])] };
  // Only while it's still this one's turn.
  await db.prepare(`UPDATE facts SET value = ?2 WHERE name = 'in sheet' AND value ->> '$.by' = ?1`).bind(by, JSON.stringify(next)).all();
}

// ---------- what the sheet has differently ----------

/** A tab that isn't the same in the sheet. */
export interface TabApart {
  name: string;
  /** Rows with such a cell. */
  rows: number;
  /** Cells where only the sheet has something, where only the database has, and where they have something else. */
  more: number;
  less: number;
  other: number;
  /** The sheet has no tab of this name any more. */
  missing: boolean;
  /** A few of those cells. */
  cells: MissedCell[];
}

export interface ApartNote {
  /** The tabs that were compared just now, and those of them that aren't the same. */
  compared: string[];
  apart: TabApart[];
  /** After the daily comparison: the day where the user is, and what was new in the sheet and has been taken over. */
  daily: { day: string; taken: TabApart[] } | null;
}

/** How the two differed the last time they were compared, all tabs together. */
export interface Apart { day: string; taken: TabApart[]; apart: TabApart[] }

/** Notes how some tabs compared. */
export async function noteApart(db: D1, { compared, apart, daily }: ApartNote): Promise<Apart | null> {
  const { results } = await db.prepare(`SELECT name, value FROM facts WHERE name IN ('apart', 'in sheet')`).bind().all<{ name: string; value: string }>();
  const kept = <T>(name: string) => JSON.parse(results.find((f) => f.name === name)?.value ?? 'null') as T | null;
  const [had, inSheet] = [kept<Apart>('apart'), kept<InSheet>('in sheet')];
  const now: Apart | null = daily ? { ...daily, apart } : had && { ...had, apart: [...had.apart.filter((t) => !compared.includes(t.name)), ...apart] };
  if (!now) return null;
  const off = now.apart.map((t) => t.name);
  // A tab that's the same again has taken everything after all.
  const left = (inSheet?.left ?? []).flatMap((name) => (name === '*' ? (daily ? off : ['*']) : compared.includes(name) && !off.includes(name) ? [] : [name]));
  await db.batch([
    db.prepare(`INSERT INTO facts (name, value) VALUES ('apart', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(now)),
    db.prepare(`UPDATE facts SET value = json_set(value, '$.left', json(?1)) WHERE name = 'in sheet'`).bind(JSON.stringify([...new Set(left)])),
    db.prepare(`UPDATE tabs SET checked_at = ?1, differences = COALESCE((SELECT value FROM json_each(?2) WHERE key = tabs.name), 0) WHERE name IN (SELECT value FROM json_each(?3))`)
      .bind(new Date().toISOString(), JSON.stringify(Object.fromEntries(now.apart.map((t) => [t.name, t.rows]))), JSON.stringify(compared)),
  ]);
  return now;
}
