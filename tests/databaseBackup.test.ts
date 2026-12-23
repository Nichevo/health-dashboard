import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepStorage, world } from './world';

// The daily backup of the dashboard's own database in Dropbox, and reading one
// back. Dropbox is faked, D1 is Node's SQLite, and all data is made up.

let kept: Map<string, string>;
beforeEach(() => { vi.resetModules(); kept = keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const REFRESH = 'long-lasting-sign-in';
const APP = 'my-dropbox-app';

/** A Dropbox with one app folder. `lose` drops the next answers of a kind after doing the work. */
function fakeDropbox() {
  const files = new Map<string, string>();
  const uploads = new Map<string, Uint8Array[]>();
  const calls: string[] = [];
  const box = { files, uploads, calls, access: 'access-1', accepts: true, full: false, lose: '' };
  const size = (parts: Uint8Array[]) => parts.reduce((n, p) => n + p.length, 0);
  const text = (parts: Uint8Array[]) => { const all = new Uint8Array(size(parts)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return new TextDecoder().decode(all); };
  const no = (status: number, body: object) => Response.json(body, { status });
  const answer = (url: string, init?: RequestInit): Response => {
    const step = url.split('/2/files/')[1] ?? 'token';
    calls.push(step);
    if (step === 'token') return box.accepts && String(init?.body).includes(`refresh_token=${REFRESH}`) ? Response.json({ access_token: box.access, expires_in: 14_400 }) : no(400, { error: 'invalid_grant' });
    const headers = init?.headers as Record<string, string>;
    if (headers.Authorization !== `Bearer ${box.access}`) return no(401, { error_summary: 'expired_access_token/', error: { '.tag': 'expired_access_token' } });
    if (step === 'copy_v2') {
      const { from_path, to_path } = JSON.parse(String(init?.body)) as { from_path: string; to_path: string };
      if (files.has(to_path)) return no(409, { error_summary: 'to/conflict/file/' });
      files.set(to_path, files.get(from_path)!);
      return Response.json({});
    }
    const arg = JSON.parse(headers['Dropbox-API-Arg']) as { path?: string; cursor?: { session_id: string; offset: number }; commit?: { path: string } };
    const bytes = init?.body as Uint8Array;
    if (box.full && (step === 'upload' || step === 'upload_session/finish')) return no(409, { error_summary: 'path/insufficient_space/' });
    if (step === 'upload') { files.set(arg.path!, text([bytes])); return Response.json({}); }
    if (step === 'upload_session/start') { const id = `s${uploads.size + 1}`; uploads.set(id, [bytes]); return Response.json({ session_id: id }); }
    const parts = uploads.get(arg.cursor!.session_id);
    const wrong = !parts ? { '.tag': 'not_found' } : size(parts) !== arg.cursor!.offset ? { '.tag': 'incorrect_offset', correct_offset: size(parts) } : null;
    if (wrong) return no(409, step.endsWith('finish') ? { error_summary: `lookup_failed/${wrong['.tag']}/`, error: { '.tag': 'lookup_failed', lookup_failed: wrong } } : { error_summary: `${wrong['.tag']}/`, error: wrong });
    parts!.push(bytes);
    if (step === 'upload_session/finish') { files.set(arg.commit!.path, text(parts!)); uploads.delete(arg.cursor!.session_id); }
    return Response.json({});
  };
  const fetchIt = (url: string, init?: RequestInit): Promise<Response> | null => {
    if (!url.includes('dropboxapi.com')) return null;
    const res = answer(url, init);
    if (box.lose && url.endsWith(box.lose)) { box.lose = ''; return Promise.reject(new TypeError('network')); }
    return Promise.resolve(res);
  };
  return { box, fetchIt };
}

/** A database with some thousands of rows, connected to Dropbox. */
async function connected(rows = 5_000) {
  const { box, fetchIt } = fakeDropbox();
  const w = await world({}, fetchIt);
  const { readOverview } = await import('../src/data/database');
  const backup = await import('../src/data/databaseBackup');
  await readOverview(); // makes the tables
  const cells = JSON.stringify(['It’s "fine"\nreally', 0.1 + 0.2, true, '', '007', 'x'.repeat(300)]).replace(/'/g, "''");
  w.d1.sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${rows}) INSERT INTO sheet_rows SELECT 'Oura Daily', i, '2026-01-05', '${cells}' FROM n`);
  w.d1.sql(`INSERT INTO sheet_rows VALUES ('Oura', 7, NULL, '["Été"]'), ('it''s "mine"', 1, NULL, '[1]')`);
  await backup.shareDropbox(APP, REFRESH);
  const day = new Date().toISOString().slice(0, 10);
  return { ...w, box, backup, readOverview, day, total: rows + 2 };
}
const WEEKDAY = new Date().toLocaleDateString('en-NZ', { weekday: 'long', timeZone: 'UTC' });
const parts = (calls: string[]) => calls.filter((c) => c !== 'token' && c !== 'copy_v2');

describe('the daily backup in Dropbox', () => {
  it('sends every row, a part per request, for the weekday and the month', async () => {
    const { box, backup, readOverview, day, total } = await connected();
    const seen: number[] = [];
    const state = await backup.backUpDatabase(day, (n) => seen.push(n));
    const file = `Database daily - ${WEEKDAY}.jsonl`;
    expect([...box.files.keys()]).toEqual([`/${file}`, `/Database monthly - ${day.slice(0, 7)}.jsonl`]);
    expect(parts(box.calls).length).toBeGreaterThan(3);
    expect(parts(box.calls)[0]).toBe('upload_session/start');
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(state).toMatchObject({ on: true, error: null, last: { day, file, rows: total, bytes: new TextEncoder().encode(box.files.get(`/${file}`)).length } });
    expect((await readOverview()).backups).toEqual(state);
    // The sign-in stays on the server: not in what the app gets, and not in the backup.
    expect(JSON.stringify(await readOverview())).not.toContain(REFRESH);
    expect([...box.files.values()].join()).not.toContain(REFRESH);
  });

  it('can be read back exactly', async () => {
    const { box, backup, d1, day } = await connected(2_000);
    await backup.backUpDatabase(day);
    const file = await backup.readBackup(new Blob([[...box.files.values()][0]]));
    const rows = [...file.tabs].flatMap(([tab, r]) => [...r].map(([row_no, cells]) => ({ tab, row_no, cells: JSON.stringify(cells) })));
    expect(rows).toEqual(d1.sql('SELECT tab, row_no, cells FROM sheet_rows'));
  });

  it('carries on where it stopped, also from another device, and stops once it is done', async () => {
    const { box, backup, door, day, total } = await connected();
    const part = async (start: boolean) => (await (await door('backup', { day, start })).json()) as { done: boolean; rows: number };
    const first = await part(true);
    expect(first).toMatchObject({ done: false });
    expect((await part(true)).rows).toBeGreaterThan(first.rows);
    expect((await backup.backUpDatabase(day)).last?.rows).toBe(total);
    expect(box.calls.filter((c) => c === 'upload_session/start')).toHaveLength(1);
    // The other device's next request: nothing left to do.
    const n = box.calls.length;
    expect(await part(false)).toMatchObject({ done: true });
    expect(box.calls).toHaveLength(n);
  });

  it('puts no row in twice when an answer is lost, and begins again when Dropbox lost the upload', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 500 });
    const { box, backup, day, total } = await connected();
    const starts = () => box.calls.filter((c) => c === 'upload_session/start').length;
    box.lose = 'append_v2';
    await backup.backUpDatabase(day);
    expect(starts()).toBe(1);
    expect((await backup.readBackup(new Blob([[...box.files.values()][0]]))).rows).toBe(total);
    let once = true;
    await backup.backUpDatabase(day, (n) => { if (once && n > 1000) { once = false; box.uploads.clear(); } });
    expect([once, starts()]).toEqual([false, 3]);
    expect((await backup.readBackup(new Blob([[...box.files.values()][0]]))).rows).toBe(total);
  });

  it('renews the sign-in by itself, and says what is wrong when that can\'t help', async () => {
    const { box, backup, readOverview, day } = await connected(100);
    box.access = 'access-2'; // the one it had has run out
    expect((await backup.backUpDatabase(day)).last?.rows).toBe(102);
    box.full = true;
    await expect(backup.backUpDatabase(day)).rejects.toThrow('Your Dropbox is full.');
    expect((await readOverview()).backups).toMatchObject({ on: true, error: 'Your Dropbox is full.', last: { rows: 102 } });
    box.full = false;
    expect((await backup.backUpDatabase(day)).error).toBeNull();
    box.access = 'access-3';
    box.accepts = false;
    await expect(backup.backUpDatabase(day)).rejects.toThrow('Connect it again');
    await expect(backup.shareDropbox(APP, REFRESH)).rejects.toThrow('Connect it again');
    expect(await backup.stopBackups()).toMatchObject({ on: false, error: null, last: { rows: 102 } });
  });

  it('is made once a day, by whichever device is first', async () => {
    const { box, backup } = await connected(100);
    const { todayIso } = await import('../src/data/dates');
    const count = () => parts(box.calls).length;
    await backup.backUpDatabaseIfDue();
    expect(count()).toBe(1);
    await backup.backUpDatabaseIfDue();
    kept.delete('hd.databaseBackup'); // another device
    await backup.backUpDatabaseIfDue();
    expect(count()).toBe(1);
    expect(JSON.parse(kept.get('hd.databaseBackup')!)).toEqual({ day: todayIso() });
  });

  it('refuses days that are not today, and does nothing without Dropbox', async () => {
    const { door, backup, day } = await connected(10);
    expect((await door('backup', { day: '2020-01-01', start: true })).status).toBe(400);
    expect((await door('backup', { day: '../x', start: true })).status).toBe(400);
    expect((await door('dropbox', { appKey: APP, refresh: 'a b' })).status).toBe(400);
    await backup.stopBackups();
    expect(await backup.backUpDatabase(day)).toEqual({ on: false, last: null, error: null });
  });

  it('stops at its share of the free reads', async () => {
    const { door, d1, day } = await connected(10);
    const { BULK } = await import('../server/limits');
    d1.sql(`UPDATE usage SET rows_read = ${BULK.read}`);
    expect((await door('backup', { day, start: true })).status).toBe(429);
  });

  it('works on a database made by the first version', async () => {
    const { d1, readOverview } = await connected(10);
    d1.sql('DROP TABLE facts');
    d1.sql('CREATE TABLE changes (id INTEGER PRIMARY KEY)');
    expect((await readOverview()).backups).toEqual({ on: false, last: null, error: null });
    expect(d1.sql(`SELECT name FROM sqlite_master WHERE name IN ('facts', 'changes')`)).toEqual([{ name: 'facts' }]);
    expect(d1.sql('SELECT COUNT(*) AS n FROM sheet_rows')).toEqual([{ n: 12 }]);
  });
});

describe('putting a backup back', () => {
  it('compares first, then changes only what differs', async () => {
    const { box, backup, d1, day } = await connected(1_500);
    await backup.backUpDatabase(day);
    const file = await backup.readBackup(new Blob([[...box.files.values()][0]]));
    const before = d1.sql('SELECT * FROM sheet_rows');
    expect((await backup.putBack(file, { write: false })).map((r) => [r.name, r.differences])).toEqual([['Oura', 0], ['Oura Daily', 0], ['it\'s "mine"', 0]]);
    d1.sql(`UPDATE sheet_rows SET cells = '["oops"]' WHERE tab = 'Oura Daily' AND row_no = 40`);
    d1.sql(`DELETE FROM sheet_rows WHERE tab = 'Oura'`);
    d1.sql(`INSERT INTO sheet_rows VALUES ('New tab', 1, NULL, '["stays"]')`);
    const found = await backup.putBack(file, { write: false });
    expect(found.map((r) => r.differences)).toEqual([1, 1, 0]);
    expect(found[1].cells[0]).toMatchObject({ cell: 'A40', database: 'oops' });
    expect((await backup.putBack(file, { write: true })).map((r) => [r.sent, r.differences])).toEqual([[1, 0], [1, 0], [0, 0]]);
    expect(d1.sql(`SELECT * FROM sheet_rows WHERE tab <> 'New tab'`).map((r) => r.cells)).toEqual(before.map((r) => r.cells));
    expect(d1.sql(`SELECT cells FROM sheet_rows WHERE tab = 'New tab'`)).toEqual([{ cells: '["stays"]' }]);
  });

  it('refuses a file that is something else, or not complete', async () => {
    const { readBackup } = await import('../src/data/databaseBackup');
    const { BACKUP_HEADING } = await import('../server/backup');
    const read = (...lines: unknown[]) => readBackup(new Blob([lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')]));
    const head = { file: BACKUP_HEADING, version: 1, made: '2026-12-24T00:00:00Z' };
    const row = ['Log', 1, null, ['a']];
    expect((await read(head, row, { rows: 1 })).tabs.get('Log')).toEqual(new Map([[1, ['a']]]));
    await expect(read('a,b', 'c,d')).rejects.toThrow("isn't a backup of your database");
    await expect(read(head, row, row.slice(0, 2), { rows: 2 })).rejects.toThrow('damaged');
    await expect(read(head, row, ['Log', 2, null, ['b']])).rejects.toThrow("isn't complete");
    await expect(read(head, row, '["Log",2,nu')).rejects.toThrow("isn't complete");
  });
});

describe('the backup on the Status page', () => {
  it('only speaks up after a week, or when something is wrong', async () => {
    const { databaseBackupRow } = await import('../src/calc/status');
    const last = (day: string) => ({ day, at: `${day}T00:00:00Z`, file: 'f', rows: 1, bytes: 1 });
    const row = (day: string | null, error: string | null = null, on = true) => databaseBackupRow({ on, last: day ? last(day) : null, error }, '2026-12-24');
    expect(row(null, null, false)).toMatchObject({ level: 'info', value: 'Off' });
    expect(row('2026-12-24')).toMatchObject({ level: 'ok', value: 'Today' });
    expect(row('2026-12-18')).toMatchObject({ level: 'ok', value: '6 days ago' });
    expect(row('2026-12-15')).toMatchObject({ level: 'due' });
    expect(row('2026-12-01')).toMatchObject({ level: 'late' });
    expect(row('2026-12-23', 'Your Dropbox is full.')).toMatchObject({ level: 'due', value: 'Yesterday', sub: 'Your Dropbox is full.' });
  });
});
