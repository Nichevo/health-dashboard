import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import { mergeTimeSpent, parseTimeSpent, planTimeWrite, readDayFile, timeField, timeGroups, type TimeDay } from '../src/data/timeSpent';
import { confounder, findAll, groupChanges, moreHabits, prepare } from '../src/calc/findings';
import { habitCat } from '../src/calc/categories';
import { timeFeedRow } from '../src/calc/status';
import type { DayRow } from '../src/data/tracking';
import type { Model } from '../src/data/store';
import { fakeGoogle, type Google } from './google';

// Made-up numbers only.

const day = (date: string, f: DayRow['f'] = {}): DayRow => ({ date, row: 0, f, ex: {}, supps: {} }) as DayRow;
const spent = (date: string, minutes: Record<string, number>, version = 'v1'): TimeDay => ({ date, version, minutes });
/** The tab after a write, dates as the sheet keeps them. */
const after = (rows: unknown[][], days: TimeDay[]) => {
  const w = planTimeWrite(rows, days)!;
  const out = rows.map((r) => [...r]);
  if (w.header) out[0] = w.header;
  w.values.forEach((v, i) => { out[w.from - 1 + i] = v.map((x) => (typeof x === 'string' && /^\d{4}-/.test(x) ? isoToSerial(x) : x)); });
  return out;
};

describe('a daily file', () => {
  it('gives the minutes by group and nothing else', () => {
    expect(readDayFile('{"date":"2033-06-01","minutes":{"Home":900,"Work":480},"visits":[{"place":"X"}]}', '2033-06-01')).toEqual({ Home: 900, Work: 480 });
    expect(readDayFile('{"date":"2033-06-01","minutes":{"Home":"900","Work":-5}}', '2033-06-01')).toEqual({});
  });
  it('is left out when it is about another day, has no time by group, or is broken', () => {
    for (const x of ['{"date":"2033-06-02","minutes":{"Home":900}}', '{"date":"2033-06-01","visits":[]}', '{"date":"2033-06-01","minutes":[1]}', 'null', '{']) expect(readDayFile(x, '2033-06-01')).toBeNull();
  });
});

describe('the Time spent tab', () => {
  const first = after([], [spent('2033-06-02', { Home: 900, Work: 480 }), spent('2033-06-01', { Home: 1440 })]);
  it('keeps days in order, and reads back as the same', () => {
    expect(first[0]).toEqual(['Date', 'File version', 'Home (min)', 'Work (min)']);
    expect(parseTimeSpent(first)).toEqual([spent('2033-06-01', { Home: 1440 }), spent('2033-06-02', { Home: 900, Work: 480 })]);
    expect(planTimeWrite(first, parseTimeSpent(first))).toBeNull();
  });
  it('writes only from the first changed day down, and clears what a corrected day no longer has', () => {
    const w = planTimeWrite(first, [spent('2033-06-02', { Home: 1000, Gym: 60 }, 'v2')])!;
    expect(w).toMatchObject({ from: 3, columns: 5, header: ['Date', 'File version', 'Home (min)', 'Work (min)', 'Gym (min)'] });
    expect(w.values).toEqual([['2033-06-02', 'v2', 1000, '', 60]]);
  });
  it('puts older days that come later above the others', () => {
    const rows = after(first, [spent('2033-05-30', { Home: 700 })]);
    expect(parseTimeSpent(rows).map((d) => d.date)).toEqual(['2033-05-30', '2033-06-01', '2033-06-02']);
  });
  it("doesn't let a group's name become a formula", () => {
    expect(planTimeWrite([], [spent('2033-06-01', { '=1+1': 5 })])!.header![2]).toBe("'=1+1 (min)");
  });
  it('leaves your own notes with their day', () => {
    const rows = [[...first[0], 'Note'], [...first[1], 'mine'], first[2]];
    expect(after(rows, [spent('2033-05-30', { Home: 700 })])[2][4]).toBe('mine');
  });
});

describe('time on your days', () => {
  it('counts a group that is missing as none, but not on a day with gaps or before it was first seen', () => {
    const ds = ['2033-06-01', '2033-06-02', '2033-06-03', '2033-06-04'].map((d) => day(d));
    mergeTimeSpent(ds, [spent('2033-06-01', { Home: 1440 }), spent('2033-06-02', { Home: 900, Work: 540 }), spent('2033-06-03', { Home: 300 }), spent('2033-06-04', { Work: 500, Home: 840, Private: 100 })]);
    expect(ds.map((d) => d.f)).toEqual([{ 'time.Home': 1440 }, { 'time.Home': 900, 'time.Work': 540 }, {}, { 'time.Home': 840, 'time.Work': 500 }]);
  });
  it('gives names without the signs a finding uses, most time first', () => {
    expect(timeField('Friends & family > x|y')).toBe('time.Friends + family x y');
    expect(timeGroups([spent('2033-06-01', { Work: 480, Home: 900, Private: 1000 })])).toEqual(['Home', 'Work']);
  });
});

describe('time in Findings', () => {
  const TODAY = '2034-01-01';
  let s = 7;
  const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  // Long work days, at random, cost 9 points of sleep.
  const ds = Array.from({ length: 500 }, (_, i) => ({ d: addDays(TODAY, i - 500), long: r() < 0.4, some: r() < 0.3 }));
  const days = ds.map(({ d }, i) => day(d, { 'oura.sleepScore': 80 + (r() + r() + r() - 1.5) * 6 - (ds[i - 1]?.long ? 9 : 0) }));
  mergeTimeSpent(days, ds.map(({ d, long, some }) => spent(d, { Work: long ? 600 : 200 + Math.round(r() * 60), Home: long ? 700 : 1100, ...(some ? { Social: 90 } : {}) })));
  const byDate = new Map(days.map((d) => [d.date, d]));
  const habits = moreHabits(byDate, TODAY).filter((h) => h.source.startsWith('field:time.'));

  it('makes a long, a short and an any-at-all habit of the groups', () => {
    const names = habits.map((h) => h.name);
    expect(names).toEqual(expect.arrayContaining(['Work 10 h+', 'Any Social time']));
    expect(names.some((n) => /^Work under/.test(n))).toBe(true);
    expect(habitCat('field:time.Work')).toBe('Time spent');
  });
  it('finds the link with sleep, and never explains one group by another', () => {
    const p = prepare(byDate, TODAY);
    const { findings } = findAll(byDate, habits, [], TODAY, { p });
    const f = findings.find((x) => x.habit.name === 'Work 10 h+' && x.outcome === 'sleep_score_night' && x.kind === 'daily')!;
    expect(f).toMatchObject({ group: 'confirmed', helps: false });
    expect(confounder(p, f, habits)).toBeNull();
    // The first ones aren't news on Today; later ones are.
    const old = { key: 'supp:A|marked|>sleep_score_night', name: 'A', group: 'building' as const, sure: 0.9, method: 99, row: 2 };
    expect(groupChanges([old], [f], TODAY).find((x) => x.key === f.key)!.since).toBeUndefined();
    expect(groupChanges([old, { ...old, key: 'field:time.Home|below|600>sleep_score_night' }], [f], TODAY).find((x) => x.key === f.key)!.since).toBe(TODAY);
  });
  it('waits for 60 days', () => {
    expect(moreHabits(new Map(days.slice(-59).map((d) => [d.date, d])), TODAY).filter((h) => h.source.startsWith('field:time.'))).toEqual([]);
  });
});

it('shows how far the days go on Status, only where they are fetched', () => {
  expect(timeFeedRow(null, '2033-06-01', '2033-06-02')).toEqual([]);
  expect(timeFeedRow({}, '2033-06-01', '2033-06-02')[0].level).toBe('ok');
  expect(timeFeedRow({ error: 'x' }, undefined, '2033-06-02')[0]).toMatchObject({ level: 'late', value: 'None yet', sub: 'x' });
});

describe('fetching the files', () => {
  const store = new Map<string, string>();
  let g: Google;
  let files: Record<string, { rev: string; body: string }>;
  let fetched: string[];
  let lists: number;
  let missing: boolean;
  const yesterday = addDays(todayIso(), -1);
  const file = (date: string, minutes: unknown, rev = 'a1') => { files[`${date}.json`] = { rev, body: JSON.stringify({ date, ...(minutes ? { minutes } : {}) }) }; };
  const model = () => ({ settings: { tabs: { timeSpent: 'Time spent' } }, snapshot: { tabs: Object.keys(g.tabs) }, timeSpent: parseTimeSpent(g.tabs['Time spent'] ?? []) }) as unknown as Model;
  const state = () => JSON.parse(store.get('hd.timeFeed')!) as { error?: string; day?: string };

  beforeEach(async () => {
    store.clear();
    files = {};
    fetched = [];
    lists = 0;
    missing = false;
    vi.resetModules();
    g = fakeGoogle({ Tracking: [['Date']] });
    const google = globalThis.fetch;
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'short' }));
      if (url.includes('/files/list_folder')) {
        lists++;
        if (missing) return new Response('{"error_summary":"path/not_found/"}', { status: 409 });
        // One file a page.
        const names = Object.keys(files);
        const at = Number((JSON.parse(String(init!.body)) as { cursor?: string }).cursor ?? 0);
        return new Response(JSON.stringify({ entries: names.slice(at, at + 1).map((name) => ({ '.tag': 'file', name, rev: files[name].rev, size: 90, path_lower: `/feed/${name}` })), cursor: String(at + 1), has_more: at + 1 < names.length }));
      }
      if (url.includes('/files/download')) {
        const { path } = JSON.parse((init!.headers as Record<string, string>)['Dropbox-API-Arg']) as { path: string };
        fetched.push(path);
        return new Response(files[path.replace('/feed/', '')].body);
      }
      return google(url, init);
    });
    store.set('hd.timeFeed', JSON.stringify({ appKey: 'k', refresh: 'r' }));
    const auth = await import('../src/google/auth');
    vi.spyOn(auth, 'getToken').mockResolvedValue('t');
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('brings in all days once, then only the new and corrected ones', async () => {
    const { bringInTime } = await import('../src/data/timeSpentFeed');
    file(addDays(yesterday, -1), { Home: 1440 });
    file(yesterday, { Home: 960, Work: 480 });
    expect(await bringInTime('id', model())).toBe(2);
    expect(state().error).toBeUndefined();
    expect(model().timeSpent.map((t) => t.minutes)).toEqual([{ Home: 1440 }, { Home: 960, Work: 480 }]);
    fetched = [];
    expect(await bringInTime('id', model())).toBe(0);
    expect(fetched).toEqual([]);
    file(yesterday, { Home: 900, Work: 540 }, 'b2');
    expect(await bringInTime('id', model())).toBe(1);
    expect(model().timeSpent[1]).toEqual(spent(yesterday, { Home: 900, Work: 540 }, 'vb2'));
    expect(g.tabs['Time spent']).toHaveLength(3);
  });
  it('makes room for years of older days', async () => {
    const { bringInTime } = await import('../src/data/timeSpentFeed');
    for (let i = 0; i < 350; i++) file(addDays(yesterday, -i), { Home: 1440 });
    expect(await bringInTime('id', model())).toBe(350);
    expect(model().timeSpent).toHaveLength(350);
    expect(model().timeSpent[0].date).toBe(addDays(yesterday, -349));
  });
  it('looks once an hour until yesterday is in, then once a day', async () => {
    const { bringInTimeIfDue } = await import('../src/data/timeSpentFeed');
    file(addDays(yesterday, -1), { Home: 1440 });
    await bringInTimeIfDue('id', model());
    expect(bringInTimeIfDue('id', model())).toBeNull();
    const later = Date.now() + 61 * 60_000;
    const set = JSON.parse(store.get('hd.timeFeed')!);
    store.set('hd.timeFeed', JSON.stringify({ ...set, triedAt: later - 122 * 60_000 }));
    file(yesterday, { Home: 1440 });
    expect(await bringInTimeIfDue('id', model())).toBe(1);
    store.set('hd.timeFeed', JSON.stringify({ ...set, triedAt: 0 }));
    expect(bringInTimeIfDue('id', model())).toBeNull();
  });
  it("says what's still missing on LifeData's side", async () => {
    const { bringInTime } = await import('../src/data/timeSpentFeed');
    missing = true;
    expect(await bringInTime('id', model())).toBe(0);
    expect(state().error).toMatch(/daily file/);
    missing = false;
    file(yesterday, null);
    await bringInTime('id', model());
    expect(state().error).toMatch(/Time by group/);
    expect(g.tabs['Time spent']).toBeUndefined();
  });
  it('does nothing without a connection to LifeData', async () => {
    const { bringInTimeIfDue } = await import('../src/data/timeSpentFeed');
    store.clear();
    expect(bringInTimeIfDue('id', model())).toBeNull();
    expect(lists).toBe(0);
  });
  it('keeps the two sign-ins apart', async () => {
    const d = await import('../src/data/dropbox');
    vi.stubGlobal('history', { replaceState: () => {} });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('HashChangeEvent', class {});
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ access_token: 'short', refresh_token: 'long' })));
    store.set('hd.dropbox', 'backup');
    store.set('hd.dropboxSignIn', JSON.stringify({ use: 'time', appKey: 'k', verifier: 'v', state: 'mine', at: 1 }));
    vi.stubGlobal('location', { search: '?code=c&state=mine', pathname: '/', origin: 'https://x' });
    expect(await d.finishDropbox()).toMatch(/LifeData/);
    expect(store.get('hd.timeFeed')).toBe('{"appKey":"k","refresh":"long"}');
    d.disconnectDropbox('time');
    expect([store.get('hd.timeFeed'), store.get('hd.dropbox')]).toEqual([undefined, 'backup']);
    d.disconnectDropbox();
    expect(store.size).toBe(0);
  });
});
