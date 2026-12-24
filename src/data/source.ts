// Where your data is read from and saved to: your Google sheet, or your own
// database once that leads (leads.ts). It has the functions of google/sheets.ts
// and google/auth.ts that the rest of the app uses, and picks the right one of
// the two. Copying and comparing (databaseSync.ts) is about both, so that goes
// to each of them directly.

import * as auth from '../google/auth';
import * as google from '../google/sheets';
import type { Leads } from '../../server/leads';
import { LoginEnded, NotSetUp, call } from './database';
import { databaseLeads, heard } from './leads';
import * as own from './ownSheet';

// ---------- which one ----------

/** While this device goes by the sheet, it asks again after this long whether that still leads (ms). */
const ASK_AGAIN_MS = 10 * 60_000;
let askedAt = -Infinity;
let asking: Promise<void> | undefined;
interface Lead { leads: Leads; sheet: string | null }

/**
 * Makes sure that this device goes by the right one. Throws LeadChanged when
 * the database has taken over since. When it can't be asked, the app carries on
 * with what it knew.
 */
export function checkLead(again = ASK_AGAIN_MS): Promise<void> {
  if (databaseLeads() || Date.now() - askedAt < again) return Promise.resolve();
  asking ??= (async () => {
    const now = await call<Lead>('leads').catch((e) => { if (e instanceof NotSetUp) askedAt = Infinity; });
    askedAt = Math.max(askedAt, Date.now());
    heard(now?.leads);
  })().finally(() => { asking = undefined; });
  return asking;
}

/** For a device that isn't set up yet: which sheet goes with your own database, once that leads. Then there's nothing else it needs. */
export async function sheetOfOwn(): Promise<string | undefined> {
  const now = await call<Lead>('leads').catch(() => undefined);
  if (now?.leads !== 'database') return undefined;
  try { heard(now.leads); } catch { /* it had nothing yet to do again */ }
  return now.sheet ?? undefined;
}

const side = () => (databaseLeads() ? own : google);

// ---------- reading ----------

export const batchGet: typeof google.batchGet = (...a) => side().batchGet(...a);
export const ownCells: typeof google.ownCells = (...a) => side().ownCells(...a);
export const sheetTitles: typeof google.sheetTitles = (...a) => side().sheetTitles(...a);
export const sheetModified: typeof google.sheetModified = (...a) => side().sheetModified(...a);

// ---------- saving ----------

export const batchUpdateValues: typeof google.batchUpdateValues = async (...a) => { await checkLead(); return side().batchUpdateValues(...a); };
export const append: typeof google.append = async (...a) => { await checkLead(); return side().append(...a); };
export const addTab: typeof google.addTab = async (...a) => { await checkLead(); return side().addTab(...a); };
export const ensureColumns: typeof google.ensureColumns = async (...a) => { await checkLead(); return side().ensureColumns(...a); };
export const addColumn: typeof google.addColumn = async (...a) => { await checkLead(); return side().addColumn(...a); };

// ---------- signing in ----------

// The database is behind the dashboard's own login, so once it leads you don't need Google's for everyday use.

export const quietSignIn: typeof auth.quietSignIn = async () => {
  if (!databaseLeads()) {
    const now = await auth.quietSignIn();
    // Without Google this device can still find out that it doesn't need that any more.
    if (now !== 'ok') await checkLead(ASK_AGAIN_MS / 10).catch(() => {});
    if (!databaseLeads()) return now;
  }
  if (!auth.loginRanOut()) return 'ok';
  // Perhaps you've logged in since, in another window.
  return call('leads').then(() => 'ok' as const, (e) => (e instanceof LoginEnded ? 'needed' : 'unreachable'));
};
export const isSignedIn = (): boolean => (databaseLeads() ? !auth.loginRanOut() : auth.isSignedIn());
export const staysSignedIn = (): boolean => (databaseLeads() ? !auth.loginRanOut() : auth.staysSignedIn());
/** Gets Google's sign-in window ready to open. */
export const warmUp = (): void => { if (!databaseLeads()) auth.warmUp(); };
/** From a tap. `beforeLeaving` runs if the whole page has to go through the dashboard login. */
export async function signIn(beforeLeaving?: () => void): Promise<void> {
  if (!databaseLeads()) await auth.getToken(true, beforeLeaving);
  else if (auth.loginRanOut()) auth.dashboardLogin(beforeLeaving);
}
