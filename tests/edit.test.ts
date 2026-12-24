import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1 } from '../server/database';
import type { Edit } from '../server/edit';
import { keepStorage, world } from './world';

// Saving straight into the dashboard's own database, for when that leads. D1 is
// Node's SQLite, and all data is made up.

beforeEach(() => { vi.resetModules(); keepStorage(); });
afterEach(() => { vi.unstubAllGlobals(); });

type Tab = Record<string, (string | number | boolean)[][]>;

/** A database that leads, with these tabs in it. */
async function start(tabs: Tab = { Log: [['Date', 'Kg', 'Note'], [46027, 80.1, 'x'], [], [46029, 79.9]] }) {
  const w = await world();
  for (const [i, [tab, rows]] of Object.entries(tabs).entries()) {
    const full = rows.flatMap((r, n) => (r.length ? [[n + 1, null, r]] : []));
    if (full.length) await w.door('save', { tab, rows: full });
    await w.door('note', { tab, position: i, rows: full.length, copied: true, differences: 0 });
  }
  w.d1.sql(`INSERT INTO facts VALUES ('leads', 'database')`);
  let n = 0;
  const edit = async (edits: Edit[], id = `made-up-save-${++n}`) => { const res = await w.door('edit', { id, edits }); return { status: res.status, ...((await res.json()) as { added?: number[]; error?: string; leads?: string; message?: string }) }; };
  const rows = (tab: string) => w.d1.sql(`SELECT row_no, day, cells FROM sheet_rows WHERE tab = '${tab.replace(/'/g, "''")}' ORDER BY row_no`).map((r) => [r.row_no, r.day, JSON.parse(String(r.cells))]);
  const counts = () => w.d1.sql('SELECT name, row_count FROM tabs ORDER BY position').map((t) => [t.name, t.row_count]);
  return { ...w, edit, rows, counts };
}

describe('saving into the database', () => {
  it('sets cells of a row and leaves the others', async () => {
    const { edit, rows, counts } = await start();
    expect(await edit([
      { do: 'set', tab: 'Log', row: 2, first: 1, cells: [79.5, null, 'new'] },
      // In a row that wasn't there, further on.
      { do: 'set', tab: 'Log', row: 3, first: 0, cells: [46028] },
      { do: 'set', tab: 'Log', row: 3, first: 3, cells: [true] },
    ])).toEqual({ status: 200, added: [] });
    expect(rows('Log')).toEqual([[1, null, ['Date', 'Kg', 'Note']], [2, '2026-01-05', [46027, 79.5, 'x', 'new']], [3, '2026-01-06', [46028, '', '', true]], [4, null, [46029, 79.9]]]);
    expect(counts()).toEqual([['Log', 4]]);
  });

  it('keeps no blanks at the end, and no row without anything in it', async () => {
    const { edit, rows, counts } = await start();
    await edit([{ do: 'set', tab: 'Log', row: 2, first: 1, cells: ['', ''] }, { do: 'set', tab: 'Log', row: 4, first: 0, cells: ['', '', ''] }, { do: 'set', tab: 'Log', row: 9, first: 0, cells: ['', ''] }]);
    expect(rows('Log')).toEqual([[1, null, ['Date', 'Kg', 'Note']], [2, '2026-01-05', [46027]]]);
    expect(counts()).toEqual([['Log', 2]]);
  });

  it('puts new rows below the last one', async () => {
    const { edit, rows, counts } = await start();
    expect(await edit([{ do: 'add', tab: 'Log', first: 0, rows: [[46030, null, 'a'], [46031, 78]] }])).toEqual({ status: 200, added: [5] });
    // Twice in one save, and below what the same save has put in.
    expect((await edit([
      { do: 'add', tab: 'Log', first: 1, rows: [['b']] },
      { do: 'set', tab: 'Log', row: 12, first: 0, cells: ['far'] },
      { do: 'add', tab: 'Log', first: 0, rows: [['c']] },
    ])).added).toEqual([7, 13]);
    expect(rows('Log').slice(3)).toEqual([[5, '2026-01-08', [46030, '', 'a']], [6, '2026-01-09', [46031, 78]], [7, null, ['', 'b']], [12, null, ['far']], [13, null, ['c']]]);
    expect(counts()).toEqual([['Log', 8]]);
  });

  it('puts them below their own table when another one stands beside it', async () => {
    const { edit, rows } = await start({ Two: [['A', 'B', '', 'C', 'D'], [1, 2, '', 3, 4], ['', '', '', 5, 6], ['', '', '', 7, 8]] });
    expect((await edit([{ do: 'add', tab: 'Two', first: 0, last: 1, rows: [[10, 20], [11, 21], [12, 22]] }])).added).toEqual([3]);
    expect(rows('Two').map((r) => r[2])).toEqual([['A', 'B', '', 'C', 'D'], [1, 2, '', 3, 4], [10, 20, '', 5, 6], [11, 21, '', 7, 8], [12, 22]]);
  });

  it('makes a tab, and fills it in the same save', async () => {
    const { edit, rows, counts } = await start();
    expect((await edit([{ do: 'tab', tab: "It's new" }, { do: 'add', tab: "It's new", first: 0, rows: [['Date'], [46027]] }])).added).toEqual([1]);
    expect([counts(), rows("It's new")]).toEqual([[['Log', 3], ["It's new", 2]], [[1, null, ['Date']], [2, '2026-01-05', [46027]]]]);
    // One that's there already is left alone.
    expect((await edit([{ do: 'tab', tab: 'Log' }])).status).toBe(200);
    expect(counts()).toHaveLength(2);
  });

  it('does all of it or nothing', async () => {
    const { edit, rows, d1 } = await start();
    const [before, log] = [rows('Log'), d1.sql('SELECT * FROM log')];
    expect(await edit([{ do: 'set', tab: 'Log', row: 2, first: 0, cells: ['no'] }, { do: 'set', tab: 'Gone', row: 1, first: 0, cells: [1] }])).toMatchObject({ status: 400, message: 'There is no tab “Gone”.' });
    d1.fail('something');
    expect((await edit([{ do: 'set', tab: 'Log', row: 2, first: 0, cells: ['no'] }])).status).toBe(503);
    expect([rows('Log'), d1.sql('SELECT * FROM log')]).toEqual([before, log]);
  });

  it('is done once when it is sent twice', async () => {
    const { edit, rows } = await start();
    const again: Edit[] = [{ do: 'add', tab: 'Log', first: 0, rows: [['once']] }];
    expect((await edit(again, 'the-same-save')).added).toEqual([5]);
    await edit([{ do: 'add', tab: 'Log', first: 0, rows: [['another']] }]);
    expect((await edit(again, 'the-same-save')).added).toEqual([5]);
    expect(rows('Log').slice(3).map((r) => r[2])).toEqual([['once'], ['another']]);
  });

  it('looks again when another save got in between', async () => {
    const { rows, d1 } = await start();
    const { edit } = await import('../server/edit');
    // Another device saves while this one has only looked: once after its first question, and when it tries again after its second.
    const busy = (db: D1, times: number[]): D1 => {
      let n = 0;
      return { prepare: db.prepare.bind(db), batch: async (list) => { const out = await db.batch(list); if (times.includes(++n)) await edit(d1.db, `other-device-${n}`, [{ do: 'add', tab: 'Log', first: 0, rows: [[`other ${n}`]] }, { do: 'set', tab: 'Log', row: 2, first: 2, cells: [`other ${n}`] }]); return out as never; } };
    };
    expect(await edit(busy(d1.db, [1, 4]), 'this-device', [{ do: 'add', tab: 'Log', first: 0, rows: [['mine']] }, { do: 'set', tab: 'Log', row: 2, first: 1, cells: [70] }])).toEqual({ added: [7] });
    expect(rows('Log').map((r) => [r[0], r[2]])).toEqual([[1, ['Date', 'Kg', 'Note']], [2, [46027, 70, 'other 4']], [4, [46029, 79.9]], [5, ['other 1']], [6, ['other 4']], [7, ['mine']]]);
    // It doesn't go on for ever.
    await expect(edit(busy(d1.db, Array.from({ length: 50 }, (_, i) => i + 1)), 'never-gets-in', [{ do: 'add', tab: 'Log', first: 0, rows: [['x']] }])).rejects.toThrow(/UNIQUE/);
  });

  it('tells the other devices, and writes nothing when nothing changes', async () => {
    const { edit, door, d1 } = await start();
    const changes = async (mark: string) => (await (await door('changes', { mark, tabs: ['Log'] })).json()) as { mark: string; leads: string; tabs: string[]; rows: object };
    const { mark } = await changes('');
    await edit([{ do: 'set', tab: 'Log', row: 2, first: 1, cells: [79.5] }, { do: 'set', tab: 'Log', row: 4, first: 0, cells: ['', ''] }, { do: 'set', tab: 'Log', row: 1, first: 0, cells: ['Date'] }, { do: 'tab', tab: 'More' }]);
    const next = await changes(mark);
    expect(next).toMatchObject({ leads: 'database', tabs: ['Log', 'More'], rows: { Log: [[2, [46027, 79.5, 'x']], [4, null]] } });
    d1.sql('DELETE FROM usage');
    await edit([{ do: 'set', tab: 'Log', row: 2, first: 1, cells: [79.5] }]);
    expect([(await changes(next.mark)).mark, d1.sql('SELECT * FROM usage')]).toEqual([next.mark, []]);
  });

  it('finds the rows by their number', async () => {
    const { edit, d1 } = await start();
    d1.plans.clear();
    await edit([{ do: 'set', tab: 'Log', row: 2, first: 1, cells: [1] }, { do: 'add', tab: 'Log', first: 0, rows: [[1]] }, { do: 'set', tab: 'Log', row: 4, first: 0, cells: ['', ''] }]);
    for (const p of [...d1.plans].filter((x) => /sheet_rows/.test(x))) expect(p).toMatch(/^SEARCH sheet_rows USING PRIMARY KEY/);
  });

  it('refuses what makes no sense', async () => {
    const { edit, door } = await start();
    const bad: unknown[] = [
      [], [{}], [{ do: 'drop', tab: 'Log' }], [{ do: 'set', tab: '', row: 1, first: 0, cells: [1] }], [{ do: 'set', tab: 'Log', row: 0, first: 0, cells: [1] }],
      [{ do: 'set', tab: 'Log', row: 1, first: -1, cells: [1] }], [{ do: 'set', tab: 'Log', row: 1, first: 999, cells: [1, 2] }], [{ do: 'set', tab: 'Log', row: 1, first: 0, cells: [{}] }],
      [{ do: 'add', tab: 'Log', first: 0, rows: [] }], [{ do: 'add', tab: 'Log', first: 3, last: 1, rows: [[1]] }], [{ do: 'add', tab: 'Log', first: 0, rows: Array.from({ length: 2001 }, () => [1]) }],
      Array.from({ length: 6 }, (_, i) => ({ do: 'tab', tab: `T${i}` })),
    ];
    for (const b of bad) expect((await edit(b as Edit[])).status).toBe(400);
    expect((await door('edit', { edits: [{ do: 'tab', tab: 'x' }] })).status).toBe(400);
  });
});

describe('who leads', () => {
  it('is the sheet, until it is told otherwise', async () => {
    const { edit, door, d1, rows } = await start();
    d1.sql('DELETE FROM facts');
    expect(await edit([{ do: 'set', tab: 'Log', row: 2, first: 1, cells: [1] }])).toEqual({ status: 409, error: 'leads', leads: 'sheet' });
    expect(rows('Log')[1][2]).toEqual([46027, 80.1, 'x']);
    expect((await door('save', { tab: 'Log', rows: [[2, null, ['from the sheet']]] })).status).toBe(200);
  });

  it('keeps rows from the sheet out once the database does', async () => {
    const { door, rows } = await start();
    for (const [action, body] of [['save', { tab: 'Log', rows: [[2, null, ['from the sheet']]] }], ['note', { tab: 'Log', position: 0, rows: 1, copied: true, differences: 0 }]] as const) {
      const res = await door(action, body);
      expect([res.status, await res.json()]).toEqual([409, { error: 'leads', leads: 'database' }]);
    }
    expect(rows('Log')[1][2]).toEqual([46027, 80.1, 'x']);
    // Unless the one who sends it knows, such as a backup that is put back.
    expect((await door('save', { tab: 'Log', rows: [[2, null, ['put back']]], leads: 'database' })).status).toBe(200);
    expect(rows('Log')[1][2]).toEqual(['put back']);
  });
});
