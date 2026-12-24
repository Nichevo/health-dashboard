import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, rowDate, todayIso } from '../src/data/dates';

// Made-up rows only. Checks that a refresh after the day's full read asks for
// the recent rows only, keeps older rows from the device copy, and reads
// everything again when the copy no longer lines up with the sheet.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.get(k),
  set: async (k: string, v: unknown) => void idb.set(k, v),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, f(idb.get(k))),
}));
vi.mock('../src/google/auth', () => ({
  getToken: async () => 'tok',
  dropToken: () => {},
  NeedsSignIn: class extends Error {},
  CantReach: class extends Error {},
}));

const ID = 'sheet-id-00000000000000000000';
const today = todayIso();
let sheet: Record<string, unknown[][]>;
let ranges: string[][];

const colNum = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** Serves A1 ranges like 'Tab'!A5:ZZ, 'Tab'!A1:A40 and 'Tab'!1:5 from `sheet`. */
function fakeApi() {
  ranges = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/drive/v3/files/')) return json({ modifiedTime: 'm1' });
    const u = new URL(url);
    if (!u.pathname.endsWith('values:batchGet')) return json({ sheets: Object.keys(sheet).map((title) => ({ properties: { title } })) });
    const rs = u.searchParams.getAll('ranges');
    ranges.push(rs);
    return json({
      valueRanges: rs.map((range) => {
        const name = range.slice(1, range.indexOf("'!")).replace(/''/g, "'");
        const a1 = range.slice(range.indexOf("'!") + 2);
        const rows = sheet[name] ?? [];
        let m = a1.match(/^(\d+):(\d+)$/);
        if (m) return { range, values: rows.slice(Number(m[1]) - 1, Number(m[2])) };
        m = a1.match(/^([A-Z]+)(\d+):([A-Z]+)(\d*)$/)!;
        const r0 = Number(m[2]) - 1;
        const r1 = m[4] ? Number(m[4]) : rows.length;
        const c0 = colNum(m[1]) - 1;
        const c1 = colNum(m[3]);
        const values = rows.slice(r0, r1).map((r) => r.slice(c0, c1));
        return { range, values: values.length ? values : undefined };
      }),
    });
  }));
}

const day = (n: number) => addDays(today, -n);
function tracking(days: number): unknown[][] {
  const head = [['Date', 'Weight (Kg)'], [''], [''], [''], ['']];
  return [...head, ...Array.from({ length: days }, (_, i) => [isoToSerial(day(days - 1 - i)), 80 + (i % 5)])];
}

describe('quick refresh', () => {
  beforeEach(() => {
    vi.resetModules();
    idb.clear();
    sheet = {
      Tracking: tracking(200),
      Settings: [['key', 'value', 'note']],
      Tests: [['id']],
      'Oura Daily': [['Date', 'Steps'], ...Array.from({ length: 150 }, (_, i) => [day(149 - i), 5000 + i])],
    };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads every row first, then only the last 60 days, keeping older rows from the copy', async () => {
    fakeApi();
    const { fetchSnapshot, RECENT_DAYS } = await import('../src/data/store');
    const first = await fetchSnapshot(ID);
    expect(first.lastRead?.kind).toBe('full');
    expect(first.tracking).toHaveLength(205);
    // Today's weight typed into the sheet, and a new Oura day.
    sheet.Tracking[204] = [sheet.Tracking[204][0], 79.5];
    sheet['Oura Daily'].push([addDays(today, 1), 9999]);
    ranges = [];
    const second = await fetchSnapshot(ID);
    expect(second.lastRead?.kind).toBe('quick');
    const batch = ranges[ranges.length - 1];
    // Tracking: first column above the window, then rows from the window on.
    const firstRecent = 5 + 199 - RECENT_DAYS; // 0-based row of the day RECENT_DAYS ago
    expect(batch).toContain(`'Tracking'!A1:A${firstRecent}`);
    expect(batch).toContain(`'Tracking'!A${firstRecent + 1}:ZZ`);
    expect(second.tracking).toEqual(sheet.Tracking);
    expect(second.ouraDailyRows).toEqual(sheet['Oura Daily']);
    expect(second.fullReadAt).toBe(first.fullReadAt);
  });

  it('reads everything again when rows were added above the window', async () => {
    fakeApi();
    const { fetchSnapshot } = await import('../src/data/store');
    await fetchSnapshot(ID);
    sheet.Tracking.splice(10, 0, [isoToSerial(day(500)), 90]);
    const again = await fetchSnapshot(ID);
    expect(again.lastRead?.kind).toBe('full');
    expect(again.tracking).toEqual(sheet.Tracking);
  });

  it('reads from the first older row the app wrote to', async () => {
    fakeApi();
    const { fetchSnapshot } = await import('../src/data/store');
    const { batchUpdateValues } = await import('../src/google/sheets');
    await fetchSnapshot(ID);
    sheet.Tracking[20] = [sheet.Tracking[20][0], 70];
    await batchUpdateValues(ID, [{ range: "'Tracking'!B21", values: [[70]] }]);
    ranges = [];
    const again = await fetchSnapshot(ID);
    expect(ranges[ranges.length - 1]).toContain("'Tracking'!A21:ZZ");
    expect(again.tracking[20]).toEqual(sheet.Tracking[20]);
    // Picked up once: the next refresh goes back to the recent window.
    ranges = [];
    await fetchSnapshot(ID);
    expect(ranges[ranges.length - 1]).not.toContain("'Tracking'!A21:ZZ");
  });

  it('reads everything when asked', async () => {
    fakeApi();
    const { fetchSnapshot } = await import('../src/data/store');
    await fetchSnapshot(ID);
    const again = await fetchSnapshot(ID, { full: true });
    expect(again.lastRead?.kind).toBe('full');
  });

  it('reads lights-out times back, so getting up keeps them', async () => {
    const bed = isoToSerial(day(1)) + 22.5 / 24;
    const lights = bed + 40 / 1440;
    sheet['Sleep times'] = [['Bed', 'Up', 'Hours', 'Source', 'Note', 'Lights out'], [bed, '', '', 'App', '', lights]];
    fakeApi();
    vi.stubGlobal('navigator', { onLine: true });
    const { buildModel, fetchSnapshot, saveSleepOp } = await import('../src/data/store');
    const model = buildModel(await fetchSnapshot(ID));
    expect(model.sleepTaps).toMatchObject([{ bed, lights }]);
    const written: { range: string; values: unknown[][] }[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => { written.push(...JSON.parse(String(init.body)).data); return new Response('{}'); });
    await saveSleepOp(ID, model, { kind: 'up', bed, at: bed + 8 / 24 });
    expect(written).toEqual([{ range: "'Sleep times'!A2:F2", values: [[`${day(1)} 22:30`, `${day(0)} 06:30`, 8, 'App', '', `${day(1)} 23:10`]] }]);
  });

  it('tells when the sheet has not changed since the copy', async () => {
    fakeApi();
    const { fetchSnapshot, sheetUnchanged } = await import('../src/data/store');
    const snap = await fetchSnapshot(ID);
    expect(snap.modifiedTime).toBe('m1');
    expect(await sheetUnchanged(ID, snap)).toBe(true);
    expect(await sheetUnchanged(ID, { ...snap, modifiedTime: 'm0' })).toBe(false);
  });
});

describe('row dates', () => {
  it('reads serials, ISO text and day/month/year', async () => {
    const { recentStart } = await import('../src/data/store');
    expect(rowDate([isoToSerial('2026-11-01')])).toBe('2026-11-01');
    expect(rowDate(['2026-11-01 19:00'])).toBe('2026-11-01');
    expect(rowDate(['2020', '4/03/2020'])).toBe('2020-03-04');
    expect(rowDate(['Date'])).toBeNull();
    const rows = [['Date'], ['2026-01-01'], ['2026-06-01'], ['2026-11-01']];
    expect(recentStart(rows, '2026-05-01')).toBe(2);
    expect(recentStart(rows, '2026-12-01')).toBe(4);
    expect(recentStart(rows, '2026-05-01', 2)).toBe(1);
  });
});
