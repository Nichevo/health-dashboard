import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { DayCheck } from '../server/overview';
import { keepStorage, world, type Sheet } from './world';

// Keeping the dashboard's own database level with the sheet: what changes in the
// sheet is sent after each refresh, and once a day everything is compared.
// Google is faked, D1 is Node's SQLite, and all data is made up.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

const ID = 'made-up-sheet';
const today = todayIso();
const serial = (back: number) => isoToSerial(addDays(today, -back));
const madeUp = (): Sheet => ({
  Tracking: [['Body'], [], ['Date', 'Weight (Kg)', 'Water'], ...Array.from({ length: 200 }, (_, i) => [serial(199 - i), 80 + (i % 7), 50])],
  Settings: [['key', 'value', 'note'], ['goal_weight', '75']],
  Tests: [['id']],
  // The app reads the first 8 columns of this one.
  'My Water': [['Date', 'Time', 'Drink', 'ml', 'e', 'f', 'g', 'h', 'i', 'Typed'], ...Array.from({ length: 30 }, (_, i) => [serial(29 - i), 0.5, 'Tea', 250, '', '', '', '', '', `note ${i}`])],
  // The app doesn't read this one at all.
  Pantry: [['Food', 'Left'], ['Rice', 3]],
});

let kept: Map<string, string>;
beforeEach(() => { vi.resetModules(); idb.clear(); kept = keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** The app on one device, signed in, with the sheet already copied into the database. */
async function start(sheet: Sheet = madeUp()) {
  const w = await world(sheet);
  const store = await import('../src/data/store');
  const { tabCopies } = await import('../src/data/snapshot');
  const sync = await import('../src/data/databaseSync');
  const db = await import('../src/data/database');
  const refresh = async (full = false) => tabCopies(await store.fetchSnapshot(ID, { full }));
  const row = (tab: string, n: number) => {
    const [r] = w.d1.sql(`SELECT cells FROM sheet_rows WHERE tab = '${tab}' AND row_no = ${n}`);
    return r ? JSON.parse(r.cells as string) as unknown[] : null;
  };
  const checks = async (): Promise<DayCheck[]> => (await db.readOverview()).checks;
  /** Makes the last copy look like it was made a day ago. */
  const nextDay = () => {
    w.d1.sql(`UPDATE tabs SET copied_at = '${new Date(Date.now() - 86_400_000).toISOString()}'`);
    w.d1.sql(`UPDATE checks SET day = '${addDays(today, -1)}'`);
    kept.delete('hd.databaseCheck');
  };
  /** This device has followed the sheet since before the last copy. */
  const follows = () => {
    const noted = idb.get('hd.database') as { since: Record<string, number> };
    for (const t of Object.keys(noted.since)) noted.since[t] = Date.now() - 2 * 86_400_000;
  };
  await refresh();
  await db.run(ID, { copy: true });
  w.calls.length = 0;
  w.asked.length = 0;
  return { ...w, sheet, store, sync, db, refresh, row, checks, nextDay, follows };
}

describe('sending what changed in the sheet', () => {
  it('sends the rows that changed, in full, and nothing else', async () => {
    const { sheet, sync, refresh, row, calls, asked, d1 } = await start();
    sheet.Tracking[202] = [serial(0), 79.4, 55]; // today, by the app or by hand
    sheet['My Water'].push([serial(0), 0.6, 'Coffee', 200, '', '', '', '', '', 'from the widget']);
    sheet['My Water'][3] = []; // cleared by hand
    await refresh();
    asked.length = 0;
    d1.sql('DELETE FROM usage');
    await sync.sendChanges(ID);
    expect(row('Tracking', 203)).toEqual([serial(0), 79.4, 55]);
    expect(row('My Water', 32)).toEqual([serial(0), 0.6, 'Coffee', 200, '', '', '', '', '', 'from the widget']);
    expect(row('My Water', 4)).toBeNull();
    // One request to Google for all of them, one to the database for each tab. Three rows written, and a line in the log and the counting for each request.
    expect(asked).toEqual([["'Tracking'!A203:ZZ203", "'My Water'!A4:ZZ4", "'My Water'!A32:ZZ32"]]);
    expect(calls).toEqual(['overview', 'save', 'save', 'save']);
    expect(d1.sql('SELECT rows_written FROM usage')).toEqual([{ rows_written: 3 + 3 + 3 }]);
    // Nothing left to send.
    calls.length = asked.length = 0;
    await refresh();
    asked.length = 0;
    await sync.sendChanges(ID);
    expect([calls, asked]).toEqual([[], []]);
  });

  it('notices a change to an old row, and a new tab', async () => {
    const { sheet, sync, refresh, row } = await start();
    sheet.Tracking[10][1] = 71.5;
    sheet.Labs = [['Date', 'Test'], [serial(3), 'Iron']];
    idb.set('hd.snapshot', { ...(idb.get('hd.snapshot') as object), tabsReadAt: 0 });
    await refresh(true);
    await sync.sendChanges(ID);
    expect(row('Tracking', 11)?.[1]).toBe(71.5);
    expect([row('Labs', 1), row('Labs', 2)]).toEqual([['Date', 'Test'], [serial(3), 'Iron']]);
  });

  it('keeps what could not be sent for the next time', async () => {
    const { sheet, sync, refresh, row, env } = await start();
    sheet.Tracking[202][1] = 79.4;
    await refresh();
    const { ACCESS_AUD } = env;
    env.ACCESS_AUD = 'something-else'; // every request is turned away
    await sync.sendChanges(ID);
    expect(row('Tracking', 203)?.[1]).not.toBe(79.4);
    env.ACCESS_AUD = ACCESS_AUD;
    // Changed once more in the meantime: the newest is what goes.
    sheet.Tracking[202][1] = 79.1;
    await sync.sendChanges(ID);
    expect(row('Tracking', 203)?.[1]).toBe(79.1);
  });

  it('sends the others when some rows were deleted for good', async () => {
    const { sheet, sync, refresh, row } = await start();
    // The sheet is now shorter than the rows that were noted.
    sheet['My Water'].splice(5, 20);
    sheet.Tracking[202][1] = 79.4;
    await refresh(true);
    await sync.sendChanges(ID);
    expect(row('Tracking', 203)?.[1]).toBe(79.4);
    expect(row('My Water', 6)).toEqual(sheet['My Water'][5]);
    for (let n = 12; n <= 31; n++) expect(row('My Water', n)).toBeNull();
  });

  it('leaves the database alone when it holds another sheet, or nothing yet', async () => {
    const { sheet, sync, refresh, calls, d1 } = await start();
    d1.sql(`UPDATE facts SET value = 'another-sheet' WHERE name = 'sheet'`);
    sheet.Tracking[202][1] = 79.4;
    await refresh();
    await sync.sendChanges(ID);
    await sync.compareIfDue(ID, await refresh());
    d1.sql(`DELETE FROM facts`);
    d1.sql(`DELETE FROM tabs`);
    await sync.sendChanges(ID);
    expect(calls).not.toContain('save');
    expect(calls).not.toContain('note');
  });

  it('never stops the sheet from loading', async () => {
    const { store, sheet } = await start();
    sheet.Tracking[202][1] = 79.4;
    // A copy from an older version of the app, without the list of tabs.
    idb.set('hd.snapshot', { ...(idb.get('hd.snapshot') as object), tabs: undefined });
    expect((await store.fetchSnapshot(ID)).tracking[202][1]).toBe(79.4);
  });

  it('does not put old values back after the phone slept half way', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { sheet, sync, refresh, row, db } = await start();
    sheet.Tracking[202][1] = 79.4;
    await refresh();
    // The phone sleeps for a while between reading the row and sending it.
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const res = await real(url, init);
      if (String(url).includes('A203')) vi.setSystemTime(Date.now() + db.FRESH_MS + 1_000);
      return res;
    });
    await sync.sendChanges(ID);
    expect(row('Tracking', 203)?.[1]).not.toBe(79.4);
    vi.stubGlobal('fetch', real);
    await sync.sendChanges(ID);
    expect(row('Tracking', 203)?.[1]).toBe(79.4);
    await expect(db.call('save', { tab: 'Tracking', gone: [203] }, undefined, Date.now() - 1)).rejects.toBeInstanceOf(db.TooOld);
  });
});

describe('the daily comparison', () => {
  it('brings across what no device had seen, without calling it missed', async () => {
    const { sheet, sync, refresh, row, checks, nextDay, follows } = await start();
    follows();
    nextDay();
    const seen = await refresh();
    sheet.Tracking[100][1] = 66.6; // after this device last looked
    sheet.Pantry.push(['Oats', 1]); // in a tab the app doesn't read
    sheet['My Water'][2][9] = 'changed'; // in a column the app doesn't read
    await sync.compareIfDue(ID, seen);
    expect([row('Tracking', 101)?.[1], row('Pantry', 3), row('My Water', 3)?.[9]]).toEqual([66.6, ['Oats', 1], 'changed']);
    expect(await checks()).toEqual([{ day: today, missed: 0, cells: [] }]);
  });

  it('counts a row it had seen and sent that is wrong all the same, and says where', async () => {
    const { sheet, sync, refresh, row, checks, nextDay, follows, d1 } = await start();
    follows();
    nextDay();
    sheet.Tracking[202][1] = 79.4;
    const seen = await refresh();
    const ended = vi.fn();
    sync.comparisons.addEventListener('end', ended);
    await sync.sendChanges(ID);
    d1.sql(`UPDATE sheet_rows SET cells = '[${serial(0)},84,50]' WHERE tab = 'Tracking' AND row_no = 203`);
    d1.sql(`DELETE FROM sheet_rows WHERE tab = 'Settings' AND row_no = 2`);
    await sync.compareIfDue(ID, seen);
    expect(await checks()).toEqual([{
      day: today,
      missed: 2,
      cells: [
        { tab: 'Tracking', cell: 'B203', day: today, column: 'Weight (Kg)', sheet: 79.4, database: 84 },
        { tab: 'Settings', cell: 'A2', day: null, column: 'key', sheet: 'goal_weight', database: '' },
        { tab: 'Settings', cell: 'B2', day: null, column: 'value', sheet: '75', database: '' },
      ],
    }]);
    // Put right at once.
    expect([row('Tracking', 203), row('Settings', 2)]).toEqual([[serial(0), 79.4, 50], ['goal_weight', '75']]);
    // Asked for by hand later the same day: everything matches, and the morning's miss still counts.
    const again = await sync.compare(ID, seen, { copy: true });
    expect(again.every((r) => !r.sent && !r.differences)).toBe(true);
    expect((await checks())[0].missed).toBe(2);
    expect(ended).toHaveBeenCalledTimes(2);
  });

  it('does not call it missed when only the last digits of a sum are others', async () => {
    const { sheet, sync, refresh, row, checks, nextDay, follows, d1 } = await start();
    follows();
    nextDay();
    sheet.Tracking[202][1] = 0.3;
    sheet.Tracking[201][1] = 0.3;
    const seen = await refresh();
    await sync.sendChanges(ID);
    // healthsync adds up some things itself.
    d1.sql(`UPDATE sheet_rows SET cells = '[${serial(0)},${0.1 + 0.2},50]' WHERE tab = 'Tracking' AND row_no = 203`);
    d1.sql(`UPDATE sheet_rows SET cells = '[${serial(1)},0.3001,50]' WHERE tab = 'Tracking' AND row_no = 202`);
    await sync.compareIfDue(ID, seen);
    expect((await checks())[0]).toMatchObject({ missed: 1, cells: [{ cell: 'B202', sheet: 0.3, database: 0.3001 }] });
    // Copied all the same: the two hold exactly the same after it.
    expect(row('Tracking', 203)?.[1]).toBe(0.3);
  });

  it('still counts what was missed when putting it right is cut short', async () => {
    const { sync, refresh, row, checks, nextDay, follows, d1 } = await start();
    follows();
    nextDay();
    const seen = await refresh();
    d1.sql(`UPDATE sheet_rows SET cells = '[${serial(0)},84,50]' WHERE tab = 'Tracking' AND row_no = 203`);
    const real = globalThis.fetch;
    const closed = new AbortController();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const res = await real(url, init);
      if (url === '/api/data/save') closed.abort(); // the right values have arrived, and then the page is closed
      return res;
    });
    await expect(sync.compare(ID, seen, { copy: true, signal: closed.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(row('Tracking', 203)?.[1]).toBe(80 + (199 % 7));
    vi.stubGlobal('fetch', real);
    await sync.compareIfDue(ID, seen);
    expect((await checks())[0]).toMatchObject({ day: today, missed: 1, cells: [{ cell: 'B203', database: 84 }] });
    expect(d1.sql(`SELECT differences FROM tabs WHERE name = 'Tracking'`)).toEqual([{ differences: 0 }]);
  });

  it('does not count what is still waiting on this device', async () => {
    const { sheet, sync, refresh, checks, nextDay, follows, d1 } = await start();
    follows();
    nextDay();
    sheet.Tracking[202][1] = 79.4;
    const seen = await refresh();
    const real = globalThis.fetch;
    // Reading that one row fails, so it isn't sent.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (String(url).includes('A203')) throw new TypeError('offline'); return real(url, init); });
    await sync.compareIfDue(ID, seen);
    expect((await checks())[0].missed).toBe(0);
    expect(d1.sql(`SELECT cells FROM sheet_rows WHERE tab = 'Tracking' AND row_no = 203`)[0].cells).toContain('79.4');
    // The comparison took it across, so there is nothing left to send.
    expect((idb.get('hd.database') as { unsent: Record<string, object> }).unsent.Tracking).toEqual({});
  });

  it('does not count what a backup put back, and brings the sheet back over it', async () => {
    const { sync, db, refresh, row, checks, nextDay, follows, d1 } = await start();
    const { putBack } = await import('../src/data/databaseBackup');
    follows();
    nextDay();
    const seen = await refresh();
    await sync.compareIfDue(ID, seen);
    const old = await db.readDatabase('Tracking', { columns: 3 });
    old.set(203, [serial(0), 99, 50]);
    await putBack({ made: '', rows: old.size, tabs: new Map([['Tracking', old], ['Settings', await db.readDatabase('Settings', { columns: 3 })]]) }, { write: true });
    expect(row('Tracking', 203)?.[1]).toBe(99);
    // Only the tab it changed waits for a new copy, which happens the same day.
    expect(d1.sql('SELECT name FROM tabs WHERE copied_at IS NULL')).toEqual([{ name: 'Tracking' }]);
    kept.delete('hd.databaseCheck');
    await sync.compareIfDue(ID, seen);
    expect(row('Tracking', 203)?.[1]).toBe(80 + (199 % 7));
    expect(await checks()).toEqual([{ day: today, missed: 0, cells: [] }]);
  });

  it('says so when this device cannot tell, and another that can fills it in', async () => {
    const { sheet, sync, refresh, checks, nextDay, follows } = await start();
    nextDay(); // copied yesterday, while this device only follows the sheet since today
    const seen = await refresh();
    sheet.Tracking[100][1] = 66.6;
    await sync.compareIfDue(ID, seen);
    expect(await checks()).toEqual([{ day: today, missed: null, cells: [] }]);
    follows();
    await sync.compare(ID, await refresh(), { copy: true });
    expect(await checks()).toEqual([{ day: today, missed: 0, cells: [] }]);
  });

  it('happens once a day, and carries on where it was cut short', async () => {
    const { sync, refresh, calls, asked, nextDay, d1 } = await start();
    const seen = await refresh();
    asked.length = 0;
    // Everything was copied today, so only the list of tabs is looked at.
    await sync.compareIfDue(ID, seen);
    expect([calls, asked]).toEqual([['overview', 'overview'], [[]]]);
    await sync.compareIfDue(ID, seen);
    expect(calls).toHaveLength(2);
    nextDay();
    d1.sql(`UPDATE tabs SET copied_at = '${new Date().toISOString()}' WHERE name IN ('Tracking', 'My Water')`);
    asked.length = 0;
    await sync.compareIfDue(ID, seen);
    // The small tabs that were left, in one request.
    expect(asked).toEqual([[], ["'Settings'!A1:AD7", "'Tests'!A1:AD6", "'Pantry'!A1:AD7"]]);
  });

  it("holds the app's own sums against the sheet's once a day, on whichever device is first", async () => {
    const sheet = madeUp();
    sheet.Tracking = sheet.Tracking.map((r, i) => (i < 2 ? r : [...r, i === 2 ? 'WeekDay' : r[0]]));
    const { sync, db, refresh, calls } = await start(sheet);
    const seen = await refresh();
    const ended = vi.fn();
    sync.comparisons.addEventListener('end', ended);
    const real = globalThis.fetch;
    // The answer gets lost: it's done again later, without copying anything twice.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url === '/api/data/sums' ? new Response('{}', { status: 400 }) : real(url, init)));
    await sync.compareIfDue(ID, seen);
    expect((await db.readOverview()).sums).toBeNull();
    vi.stubGlobal('fetch', real);
    await sync.compareIfDue(ID, seen); // within the hour
    expect(calls).not.toContain('sums');
    kept.delete('hd.databaseCheck');
    ended.mockClear();
    await sync.compareIfDue(ID, seen);
    expect((await db.readOverview()).sums).toMatchObject({ day: today, cells: 200, other: 0, since: today });
    expect(ended).toHaveBeenCalledTimes(2); // the comparison, and the sums
    // Another device, the same day.
    kept.delete('hd.databaseCheck');
    await sync.compareIfDue(ID, seen);
    expect(calls.filter((c) => c === 'sums')).toHaveLength(1);
  });

  it('waits for Wi-Fi on mobile data, but not for ever', async () => {
    const { sync, refresh, calls, nextDay, d1 } = await start();
    const seen = await refresh();
    nextDay();
    await sync.compareIfDue(ID, seen); // so there is a comparison to count from
    vi.stubGlobal('navigator', { connection: { type: 'cellular' } });
    for (const [days, runs] of [[2, false], [3, true]] as const) {
      nextDay();
      d1.sql(`UPDATE checks SET day = '${addDays(today, -days)}'`);
      calls.length = 0;
      await sync.compareIfDue(ID, seen);
      expect(calls.includes('note')).toBe(runs);
    }
  });

  it('makes room for one asked for by hand', async () => {
    const { sync, refresh, checks, nextDay } = await start();
    const seen = await refresh();
    const real = globalThis.fetch;
    // Asked for while the other is still looking whether it's due, and when it is half way.
    for (const moment of ['overview', 'read']) {
      nextDay();
      let byHand: Promise<unknown[]> | undefined;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (url === `/api/data/${moment}`) byHand ??= sync.compare(ID, seen, { copy: true });
        return real(url, init);
      });
      await sync.compareIfDue(ID, seen);
      expect(await byHand).toHaveLength(5);
      expect(kept.get('hd.databaseCheck')).toBe('{}');
    }
    expect((await checks()).filter((c) => c.day === today)).toHaveLength(1);
  });

  it('reads a tab again when the phone slept half way through it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { sheet, sync, db, row } = await start();
    sheet.Tracking[202][1] = 79.4;
    const real = globalThis.fetch;
    let slept = false;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const res = await real(url, init);
      if (!slept && String(url).includes('Tracking')) {
        slept = true;
        vi.setSystemTime(Date.now() + db.FRESH_MS + 1_000);
        sheet.Tracking[202][1] = 78.8; // changed on another device in the meantime
      }
      return res;
    });
    const done = await sync.compare(ID, undefined, { copy: true });
    expect(slept).toBe(true);
    expect(row('Tracking', 203)?.[1]).toBe(78.8);
    expect(done.map((r) => r.name)).toEqual(['Tracking', 'Settings', 'Tests', 'My Water', 'Pantry']);
  });
});

describe('what the Status page says about it', () => {
  const T = '2033-06-20';
  const day = (back: number, missed: number | null): DayCheck => ({ day: addDays(T, -back), missed, cells: [] });
  const row = async (...checks: DayCheck[]) => (await import('../src/calc/status')).databaseMatchRow(checks, T);

  it('counts the days since something was last missed', async () => {
    expect(await row()).toMatchObject({ level: 'info', value: 'Not compared yet' });
    expect(await row(day(0, null))).toMatchObject({ level: 'info', value: 'Copied', sub: 'today · compared from tomorrow' });
    expect(await row(day(0, 0))).toMatchObject({ level: 'ok', value: 'Match', sub: 'today' });
    expect(await row(day(0, 0), day(1, 0), day(3, 0), day(4, null))).toMatchObject({ level: 'ok', value: 'Match', sub: 'today · nothing missed in 3 days' });
    expect(await row(day(1, 0), day(2, 0), day(5, 2), day(9, 0))).toMatchObject({ level: 'ok', sub: 'yesterday · nothing missed in 4 days' });
  });

  it('speaks up when rows were missed, or nothing was compared for days', async () => {
    expect(await row(day(0, 2), day(1, 0))).toMatchObject({ level: 'due', value: '2 rows differed', sub: 'today · put right' });
    expect(await row(day(6, 0))).toMatchObject({ level: 'due', value: 'Compared 6 days ago' });
  });

  it('says when some tabs have not been copied at all yet', async () => {
    const { databaseMatchRow } = await import('../src/calc/status');
    for (const checks of [[], [day(0, null)], [day(0, 0), day(1, 0)]]) {
      expect(databaseMatchRow(checks, T, 3)).toMatchObject({ level: 'info', value: 'Still copying', sub: '3 tabs to go · carries on by itself' });
    }
    expect(databaseMatchRow([day(0, 1)], T, 3).value).toBe('1 row differed');
  });
});

describe('small parts', () => {
  it('finds the rows that differ, whatever blanks Google leaves off', async () => {
    const { changedRows } = await import('../src/data/databaseSync');
    const same = [1, 'x'];
    expect(changedRows([same, ['a', '', ''], [], ['b', 0]], [same, ['a'], ['', ''], ['b', '']])).toEqual([4]);
    expect(changedRows([], [['new'], []])).toEqual([1]);
    expect(changedRows([['a'], ['b']], [['a']])).toEqual([2]);
  });

  it('reads rows near each other in one stretch', async () => {
    const { stretches } = await import('../src/data/databaseSync');
    expect(stretches([900, 3, 1, 21, 42])).toEqual([[1, 21], [42, 42], [900, 900]]);
    expect(stretches([])).toEqual([]);
  });
});
