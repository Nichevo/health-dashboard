// Which of the two this device works with: your Google sheet, or your own
// database. The database says so with every answer (server/leads.ts). It's kept
// here too, for when the app opens without a connection.

import type { Leads } from '../../server/leads';

const KEY = 'hd.leads';

let leads: Leads = 'sheet';
try { if (localStorage.getItem(KEY) === 'database') leads = 'database'; } catch { /* storage unavailable */ }

export const databaseLeads = () => leads === 'database';

/** The other one leads now, so whatever was going on has to be done again with that one. */
export class LeadChanged extends Error {
  constructor() {
    super(leads === 'database' ? 'Your own database has taken over from the sheet. Do this once more.' : 'Your sheet is the one that counts again. Do this once more.');
  }
}

/** From now on this device works with that one. */
export function goBy(now: Leads): void {
  leads = now;
  try { localStorage.setItem(KEY, now); } catch { /* asked again next time */ }
}

/** Goes by what the database says. Throws when that's news to this device. */
export function heard(now: Leads | undefined): void {
  if (!now || now === leads) return;
  goBy(now);
  throw new LeadChanged();
}
