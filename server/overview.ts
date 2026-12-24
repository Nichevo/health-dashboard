// Everything the app shows about the dashboard's own database itself: what's in
// it, what it uses, and how it compares with the sheet.

import { DEVICE, isDevice, utcDay, type D1, type DayUsage, type DeviceCheck, type Found, type MissedCell, type SumsCheck, type TabState } from './database';
import { FEED, type FeedNote } from './feed';
import { inSheetFrom, leadsFrom, type Apart, type InSheet, type Leads } from './leads';
import type { Usage } from './limits';
import { PHONE, noteOf, phoneFrom, type PhoneNote } from './phone';

/** One day's comparison with the sheet, all tabs together. */
export interface DayCheck { day: string; missed: number | null; cells: (MissedCell & { tab: string })[] }

export interface Overview {
  tabs: TabState[];
  /** Used so far today. */
  usage: Usage;
  /** The last 30 days with any use, newest first. */
  days: DayUsage[];
  bytes: number;
  /** Which sheet this is a copy of. Null when that was never noted. */
  sheet: string | null;
  /** The last 30 daily comparisons, newest first. */
  checks: DayCheck[];
  /** How the app's own sums did last time. Null when they were never compared. */
  sums: SumsCheck | null;
  /** Your devices, the last one to look first. */
  devices: DeviceCheck[];
  /** Which of the two leads. */
  leads: Leads;
  /** How far the sheet is while the database leads, and when the first change was saved that it hasn't got yet. */
  inSheet: (InSheet & { waiting: string | null }) | null;
  /** What the sheet had differently the last time the two were compared. Null when the database hasn't led yet. */
  apart: Apart | null;
  /** The last run of healthsync, which fetches Oura and FatSecret. Null when that doesn't come here yet. */
  healthsync: FeedNote | null;
  /** The phone that has a key, for its widgets. Null while none has. */
  phone: PhoneNote | null;
}

export async function overview(db: D1): Promise<Overview> {
  const [tabs, used, facts, checks, waiting] = await db.batch([
    db.prepare(`SELECT name, row_count AS rows, copied_at AS copiedAt, checked_at AS checkedAt, differences FROM tabs ORDER BY position, name`),
    db.prepare(`SELECT day, rows_read AS read, rows_written AS written FROM usage ORDER BY day DESC LIMIT 30`),
    db.prepare(`SELECT name, value FROM facts WHERE name IN ('sheet', 'sums', 'leads', 'in sheet', 'apart', '${FEED}', '${PHONE}') OR (${isDevice})`),
    db.prepare(`SELECT day, tabs FROM checks ORDER BY day DESC LIMIT 30`),
    // A mark starts with the number of its line.
    db.prepare(`SELECT at FROM log WHERE no > (SELECT CAST(value ->> '$.mark' AS INTEGER) FROM facts WHERE name = 'in sheet') ORDER BY no LIMIT 1`),
  ]);
  const days = used.results as unknown as DayUsage[];
  const today = days.find((d) => d.day === utcDay());
  const known = facts.results as { name: string; value: string }[];
  const fact = (name: string) => known.find((f) => f.name === name)?.value;
  const inSheet = inSheetFrom(known);
  return {
    tabs: tabs.results as unknown as TabState[],
    usage: { read: today?.read ?? 0, written: today?.written ?? 0 },
    days,
    bytes: tabs.meta.size_after ?? 0,
    sheet: fact('sheet') ?? null,
    checks: (checks.results as { day: string; tabs: string }[]).map((c) => together(c.day, JSON.parse(c.tabs) as Record<string, Found>)),
    sums: JSON.parse(fact('sums') ?? 'null') as SumsCheck | null,
    devices: known.filter((f) => f.name.startsWith(DEVICE)).map((f) => JSON.parse(f.value) as DeviceCheck).sort((a, b) => (a.day < b.day ? 1 : -1)),
    leads: leadsFrom(known),
    inSheet: inSheet && { ...inSheet, waiting: (waiting.results[0]?.at as string | undefined) ?? null },
    apart: JSON.parse(fact('apart') ?? 'null') as Apart | null,
    healthsync: JSON.parse(fact(FEED) ?? 'null') as FeedNote | null,
    phone: noteOf(phoneFrom(fact(PHONE))),
  };
}

function together(day: string, tabs: Record<string, Found>): DayCheck {
  const told = Object.entries(tabs).flatMap(([tab, found]) => (found ? [{ tab, ...found }] : []));
  return { day, missed: told.length ? told.reduce((n, t) => n + t.missed, 0) : null, cells: told.flatMap((t) => t.cells.map((c) => ({ tab: t.tab, ...c }))) };
}
