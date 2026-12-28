import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import { changedMoods, mergeMoods, parseMoods, planMoodWrite, readMoodFile, stressDays, stressFile, type MoodDay } from '../src/data/moods';
import { bodyHabits, findAll, groupChanges, prepare } from '../src/calc/findings';
import { measureCat } from '../src/calc/categories';
import { swapRow } from '../src/calc/status';
import type { OuraDay } from '../src/data/oura';
import type { DayRow } from '../src/data/tracking';
import type { Model } from '../src/data/store';
import { fakeGoogle, type Google } from './google';

// Made-up numbers only.

const oura = (date: string, f: Partial<OuraDay> = {}) => ({ date, stressMin: null, recoveryMin: null, hrv: null, lowestHr: null, readiness: null, ...f }) as OuraDay;
const file = (days: unknown, more = {}) => JSON.stringify({ from: 'LifeHelper', version: 1, written: '2033-06-02T13:05:00Z', scale: 'mood 1 to 5', days, ...more });
const TODAY = '2033-06-02';

describe('the stress file', () => {
  it('has whole numbers in range, and leaves out what is missing', () => {
    const days = stressDays([
      oura('2033-05-31'),
      oura('2033-06-01', { stressMin: 0, recoveryMin: 40.4, hrv: 38, lowestHr: 54, readiness: 71 }),
      oura('2033-06-02', { stressMin: 1500, hrv: 0, lowestHr: 19, readiness: 101, recoveryMin: 5 }),
    ], TODAY);
    expect(days).toEqual([
      { date: '2033-06-01', stressHighMin: 0, recoveryHighMin: 40, hrv: 38, restingHr: 54, readiness: 71 },
      { date: '2033-06-02', recoveryHighMin: 5 },
    ]);
    expect(JSON.parse(stressFile(days, new Date('2033-06-02T06:00:00.123Z')))).toEqual({ from: 'HealthDashboard', version: 1, written: '2033-06-02T06:00:00Z', days });
  });
  it('covers more than a year, and no days to come', () => {
    const all = Array.from({ length: 600 }, (_, i) => oura(addDays(TODAY, i - 590), { hrv: 40 }));
    const days = stressDays(all, TODAY);
    expect(days).toHaveLength(400);
    expect(days[days.length - 1].date).toBe(TODAY);
  });
});

describe('the mood file', () => {
  it('gives the days, without ones that cannot be right', () => {
    expect(readMoodFile(file([{ date: '2033-06-02', mood: 4, checkins: 1 }, { date: '2033-06-01', mood: 3.4, checkins: 3 }, { date: '2033-05-31', mood: 6 }, { date: 'x', mood: 3 }, null, { date: '2033-07-01', mood: 3 }, { date: '2033-05-30', mood: 2 }]), TODAY))
      .toEqual([{ date: '2033-05-30', mood: 2, checkins: null }, { date: '2033-06-01', mood: 3.4, checkins: 3 }, { date: '2033-06-02', mood: 4, checkins: 1 }]);
  });
  it('is refused when it is broken, from something else, or a newer kind', () => {
    for (const x of ['{', 'null', file([], { from: 'X' }), file({})]) expect(() => readMoodFile(x, TODAY)).toThrow(/couldn't be read/);
    expect(() => readMoodFile(file([], { version: 2 }), TODAY)).toThrow(/newer/);
  });
});

describe('the LifeHelper mood tab', () => {
  const first: MoodDay[] = [{ date: '2033-06-01', mood: 3.4, checkins: 3 }, { date: '2033-06-02', mood: 4, checkins: 1 }];
  const write = (rows: unknown[][], days: MoodDay[]) => {
    const w = planMoodWrite(rows, days)!;
    const out = rows.map((r) => [...r]);
    if (w.header) out[0] = w.header;
    w.values.forEach((v, i) => { out[w.from - 1 + i] = v.map((x) => (typeof x === 'string' && /^\d{4}-/.test(x) ? isoToSerial(x) : x)); });
    return out;
  };
  it('reads back as the same, and a changed day overwrites the old one', () => {
    const rows = write([], first);
    expect(parseMoods(rows)).toEqual(first);
    expect(planMoodWrite(rows, first)).toBeNull();
    const now = [first[0], { ...first[1], mood: 3.5, checkins: 2 }];
    expect(changedMoods(parseMoods(rows), now)).toEqual([now[1]]);
    expect(parseMoods(write(rows, [now[1]]))).toEqual(now);
  });
  it('goes on its day under a name of its own, next to the check-in mood', () => {
    const d = { date: '2033-06-01', row: 0, f: { 'check.mood': 2 }, ex: {}, supps: {} } as unknown as DayRow;
    mergeMoods([d], first);
    expect(d.f).toEqual({ 'check.mood': 2, 'lifehelper.mood': 3.4 });
  });
});

describe('LifeHelper mood in Findings', () => {
  let s = 11;
  const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const end = '2034-01-01';
  // Stressful days, at random, cost a point of mood.
  const days = Array.from({ length: 700 }, (_, i) => {
    const hard = r() < 0.4;
    return { date: addDays(end, i - 700), row: 0, ex: {}, supps: {}, f: { 'oura.stressMin': hard ? 150 : 40 + Math.round(r() * 20), 'lifehelper.mood': 3.8 - (hard ? 1 : 0) + (r() - 0.5) } } as unknown as DayRow;
  });
  const byDate = new Map(days.map((d) => [d.date, d]));
  it('is found with a stressful day, filed under how you feel, and is no news the first time', () => {
    const { findings } = findAll(byDate, bodyHabits(byDate, end), [], end, { p: prepare(byDate, end) });
    const f = findings.find((x) => x.outcome === 'lifehelper_mood_same' && x.habit.source === 'field:oura.stressMin')!;
    expect(f).toMatchObject({ group: 'confirmed', helps: false, kind: 'body', outcomeLabel: 'Mood that day (LifeHelper)' });
    expect(measureCat(f.outcome)).toBe('How you feel');
    const old = { key: 'field:oura.stressMin|at_least|100>steps_same', name: 'A', group: 'building' as const, sure: 0.9, method: 99, row: 2 };
    expect(groupChanges([old], [f], end).find((x) => x.key === f.key)!.since).toBeUndefined();
    expect(groupChanges([old, { ...old, key: 'supp:A|marked|>lifehelper_mood_same' }], [f], end).find((x) => x.key === f.key)!.since).toBe(end);
  });
});

it('shows on Status only where it is connected', () => {
  expect(swapRow(null, undefined, TODAY)).toEqual([]);
  expect(swapRow({ sentOn: TODAY, sharing: true }, TODAY, TODAY)[0]).toMatchObject({ level: 'ok', value: 'Today' });
  expect(swapRow({ sentOn: TODAY, sharing: false }, undefined, TODAY)[0].sub).toMatch(/off in LifeHelper/);
  expect(swapRow({ error: 'x' }, undefined, TODAY)[0]).toMatchObject({ level: 'late', sub: 'x' });
});

describe('the swap', () => {
  const store = new Map<string, string>();
  const today = todayIso();
  let g: Google;
  let mood: string | null;
  let sent: { path: string; mode: string; body: string }[];
  let refuse: { upload?: Response; download?: Response };
  let hrv: number;
  const model = () => ({ settings: { tabs: { moods: 'LifeHelper mood' } }, snapshot: { tabs: Object.keys(g.tabs) }, oura: { days: [oura(addDays(today, -1), { hrv })] }, moods: parseMoods(g.tabs['LifeHelper mood'] ?? []) }) as unknown as Model;
  const state = () => JSON.parse(store.get('hd.lifeHelper')!) as { error?: string; sharing?: boolean; sentDays?: number; triedAt: number };

  beforeEach(async () => {
    store.clear();
    mood = file([{ date: addDays(today, -1), mood: 3.4, checkins: 3 }, { date: today, mood: 4, checkins: 1 }]);
    sent = [];
    refuse = {};
    hrv = 40;
    vi.resetModules();
    g = fakeGoogle({ Tracking: [['Date']] });
    const google = globalThis.fetch;
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'short' }));
      const arg = (init?.headers as Record<string, string> | undefined)?.['Dropbox-API-Arg'];
      if (url.includes('/files/upload')) {
        if (refuse.upload) return refuse.upload;
        sent.push({ ...(JSON.parse(arg!) as { path: string; mode: string }), body: await (init!.body as Blob).text() });
        return new Response('{}');
      }
      if (url.includes('/files/download')) {
        expect(JSON.parse(arg!)).toEqual({ path: '/lifehelper/lifehelper-mood.json' });
        if (refuse.download) return refuse.download;
        return mood == null ? new Response('{"error_summary":"path/not_found/"}', { status: 409 }) : new Response(mood);
      }
      return google(url, init);
    });
    store.set('hd.lifeHelper', JSON.stringify({ appKey: 'k', refresh: 'r' }));
    const auth = await import('../src/google/auth');
    vi.spyOn(auth, 'getToken').mockResolvedValue('t');
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('sends the stress file once a day and when it changes, and brings in the moods', async () => {
    const { swapNow } = await import('../src/data/lifeHelper');
    expect(await swapNow('id', model())).toBe(2);
    expect(state()).toMatchObject({ sharing: true, sentDays: 1 });
    expect(state().error).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ path: '/lifehelper/healthdashboard-stress.json', mode: 'overwrite' });
    expect(JSON.parse(sent[0].body)).toMatchObject({ from: 'HealthDashboard', version: 1, days: [{ date: addDays(today, -1), hrv: 40 }] });
    expect(await swapNow('id', model())).toBe(0);
    expect(sent).toHaveLength(1);
    hrv = 41;
    mood = file([{ date: today, mood: 3, checkins: 2 }]);
    expect(await swapNow('id', model())).toBe(1);
    expect(sent).toHaveLength(2);
    // The day that is no longer in the file stays.
    expect(model().moods.map((m) => m.mood)).toEqual([3.4, 3]);
  });
  it('keeps the days it has when LifeHelper stops sharing', async () => {
    const { swapNow } = await import('../src/data/lifeHelper');
    await swapNow('id', model());
    mood = null;
    expect(await swapNow('id', model())).toBe(0);
    expect(state()).toMatchObject({ sharing: false });
    expect(state().error).toBeUndefined();
    expect(model().moods).toHaveLength(2);
  });
  it('does one half when the other fails, and says which', async () => {
    const { swapNow } = await import('../src/data/lifeHelper');
    refuse.download = new Response('{"error_summary":"missing_scope/"}', { status: 401 });
    await swapNow('id', model());
    expect(sent).toHaveLength(1);
    expect(state().error).toMatch(/^Mood didn't come in: .*files\.content\.read/);
    refuse = { upload: new Response('', { status: 500 }) };
    hrv = 45;
    expect(await swapNow('id', model())).toBe(2);
    expect(state().error).toBe("Stress wasn't sent: Dropbox answered 500.");
    refuse = {};
    await swapNow('id', model());
    expect(sent).toHaveLength(2);
    expect(state().error).toBeUndefined();
  });
  it('never sends an empty file', async () => {
    const { swapNow } = await import('../src/data/lifeHelper');
    await swapNow('id', { ...model(), oura: { days: [] } } as unknown as Model);
    expect(sent).toEqual([]);
  });
  it('waits an hour, and does nothing before it is connected', async () => {
    const { swapIfDue } = await import('../src/data/lifeHelper');
    await swapIfDue('id', model());
    expect(swapIfDue('id', model())).toBeNull();
    store.set('hd.lifeHelper', JSON.stringify({ ...state(), triedAt: Date.now() - 61 * 60_000 }));
    expect(swapIfDue('id', model())).not.toBeNull();
    store.clear();
    expect(swapIfDue('id', model())).toBeNull();
  });
  it('signs in apart from the backup', async () => {
    const d = await import('../src/data/dropbox');
    vi.stubGlobal('history', { replaceState: () => {} });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('HashChangeEvent', class {});
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ access_token: 'short', refresh_token: 'long' })));
    store.set('hd.dropbox', 'backup');
    store.set('hd.dropboxSignIn', JSON.stringify({ use: 'swap', appKey: 'k', verifier: 'v', state: 'mine', at: 1 }));
    let to = '';
    vi.stubGlobal('location', { search: '?code=c&state=mine', pathname: '/', origin: 'https://x', assign: (u: string) => { to = u; } });
    expect(await d.finishDropbox()).toMatch(/LifeHelper/);
    expect(store.get('hd.lifeHelper')).toBe('{"appKey":"k","refresh":"long"}');
    expect(store.get('hd.dropbox')).toBe('backup');
    await d.connectDropbox('k', 'swap');
    expect(new URL(to).searchParams.get('scope')).toBe('files.content.write files.content.read');
  });
});
