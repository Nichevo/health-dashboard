// The daily backup of the dashboard's own database in Dropbox, seen from the app.
//
// Cloudflare sends it, a part per request (server/backup.ts). The app only asks
// for the next part, so it costs a phone next to nothing, and any device can
// carry on where another stopped. A backup can also be read back from its file,
// to compare it with the database or to put it back.

import { BACKUP_HEADING, type Backups } from '../../server/backup';
import { NotSetUp, bringAcross, call, diffRows, firstCells, inTurn, readDatabase, readOverview, type Match, type Row, type Rows, type Step, type TabResult } from './database';
import { todayIso, type IsoDate } from './dates';

/** Gives the server the Dropbox sign-in this device was given, so it can send the backups. */
export const shareDropbox = async (appKey: string, refresh: string): Promise<Backups> => (await call<{ backups: Backups }>('dropbox', { appKey, refresh })).backups;
export const stopBackups = async (): Promise<Backups> => (await call<{ backups: Backups }>('dropbox', { off: true })).backups;

/** Far more parts than a full database has, so a backup that gets nowhere ends. */
const MOST_PARTS = 1_000;

/** Makes the day's backup, or finishes it. `onPart` gets the number of rows sent so far. */
export async function backUpDatabase(day: IsoDate = todayIso(), onPart?: (rows: number) => void): Promise<Backups> {
  for (let i = 0; i < MOST_PARTS; i++) {
    const r = await call<{ done: boolean; rows: number; backups: Backups }>('backup', { day, start: i === 0 });
    if (r.done) return r.backups;
    onPart?.(r.rows);
  }
  throw new Error('The backup didn\'t finish. Try again later.');
}

const KEY = 'hd.databaseBackup';
const RETRY_MS = 60 * 60_000;
let running = false;

/** Forgets that today was looked after, so the next look makes a backup. */
export const backUpAgain = () => { try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

/** Once a day: makes sure the day's backup is in Dropbox. A failed try is made again after an hour. */
export async function backUpDatabaseIfDue(day: IsoDate = todayIso()): Promise<void> {
  let kept: { day?: IsoDate; triedAt?: number } = {};
  try { kept = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* start again */ }
  if (running || kept.day === day || (kept.triedAt && Date.now() - kept.triedAt < RETRY_MS)) return;
  running = true;
  let next: typeof kept = { day };
  try {
    const { backups } = await readOverview();
    if (backups.on && backups.last?.day !== day) await backUpDatabase(day);
  } catch (e) {
    // Without a database there is nothing to do today.
    if (!(e instanceof NotSetUp)) next = { triedAt: Date.now() };
  } finally {
    running = false;
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }
}

/** A backup read from its file. */
export interface BackupFile { made: string; rows: number; tabs: Map<string, Rows> }

/** Reads a backup, and makes sure it is one and is complete. */
export async function readBackup(file: Blob): Promise<BackupFile> {
  const lines = (await file.text()).split('\n').filter(Boolean);
  const part = (line: string | undefined): unknown => { try { return JSON.parse(line ?? ''); } catch { return null; } };
  const first = part(lines[0]) as { file?: string; version?: number; made?: string } | null;
  if (first?.file !== BACKUP_HEADING || first.version !== 1) throw new Error('This isn\'t a backup of your database. Their names start with "Database".');
  const tabs = new Map<string, Rows>();
  for (const line of lines.slice(1, -1)) {
    const [tab, n, , cells] = (part(line) ?? []) as [string, number, string | null, Row];
    if (!Array.isArray(cells)) throw new Error('This backup is damaged.');
    if (!tabs.has(tab)) tabs.set(tab, new Map());
    tabs.get(tab)!.set(n, cells);
  }
  const rows = [...tabs.values()].reduce((n, t) => n + t.size, 0);
  const last = part(lines[lines.length - 1]) as { rows?: number } | null;
  if (last?.rows !== rows) throw new Error('This backup isn\'t complete.');
  return { made: first.made ?? '', rows, tabs };
}

/**
 * Compares a backup with the database, tab by tab. With `write` it puts back
 * what differs. Tabs that aren't in the backup are left alone.
 */
export async function putBack(backup: BackupFile, { write, onStep, signal }: { write: boolean; onStep?: (s: Step) => void; signal?: AbortSignal }): Promise<TabResult[]> {
  const results: TabResult[] = [];
  for (const [name, rows] of backup.tabs) {
    const tell = (doing: Step['doing'], part?: number) => onStep?.({ tab: name, index: results.length, of: backup.tabs.size, doing, part });
    tell('checking');
    const columns = [...rows.values()].reduce((n, r) => Math.max(n, r.length), 1);
    const { database, diff, sent } = await inTurn(async (): Promise<Match> => {
      const have = await readDatabase(name, { columns, signal });
      const first = diffRows(rows, have);
      if (!write || !(first.changed.length + first.gone.length)) return { database: have, diff: first, sent: 0 };
      await call('restore', { tab: name }, signal);
      return bringAcross(name, columns, rows, have, first, { signal, tell });
    });
    results.push({ name, rows: rows.size, sent, differences: diff.changed.length + diff.gone.length, cells: firstCells(rows, database, diff) });
  }
  return results;
}
