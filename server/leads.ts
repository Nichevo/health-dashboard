// Which of the two is the real one: your Google sheet, or this database.
//
// It starts with the sheet. Every device finds out from here, so they all turn
// over at the same moment, also one that was off at the time.

import type { D1, D1Statement } from './database';

export type Leads = 'sheet' | 'database';

/** Asked together with other things. Its answer goes through `leadsFrom`. */
export const askLeads = (db: D1): D1Statement => db.prepare(`SELECT value FROM facts WHERE name = 'leads'`);
export const leadsFrom = (rows: Record<string, unknown>[]): Leads => (rows[0]?.value === 'database' ? 'database' : 'sheet');

export const whoLeads = async (db: D1): Promise<Leads> => leadsFrom((await askLeads(db).all()).results);

/** The same with the sheet that goes with this database: all that a new device needs to know. */
export async function leadsAndSheet(db: D1): Promise<{ leads: Leads; sheet: string | null }> {
  const { results } = await db.prepare(`SELECT name, value FROM facts WHERE name IN ('leads', 'sheet')`).all<{ name: string; value: string }>();
  return { leads: leadsFrom(results.filter((f) => f.name === 'leads')), sheet: results.find((f) => f.name === 'sheet')?.value ?? null };
}

/** What was asked only makes sense when the other one leads. The device has to look again. */
export class OtherLeads extends Error {
  constructor(readonly leads: Leads) { super(`The ${leads} leads.`); }
}
