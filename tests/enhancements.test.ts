import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../src/data/dates';
import { bodySignals } from '../src/calc/bodySignals';
import { dailyLoad, groupLoads, groupShares, walkLoad, weeklyLoad } from '../src/calc/trainingLoad';
import { backupRow, loginRows } from '../src/calc/status';
import { walkDays } from '../src/calc/exerciseModel';
import { MOVES } from '../src/calc/exercises';
import type { OuraDay } from '../src/data/oura';

// Made-up numbers only.

const TODAY = '2033-06-15'; // a Wednesday

describe('body signals', () => {
  const night = (i: number, x: Partial<OuraDay> = {}) => ({ date: addDays(TODAY, -i), sleepScore: 80 + (i % 5), sleepMin: 420 + (i % 7) * 5, hrv: 40 + (i % 6), lowestHr: 55 + (i % 4), readiness: 78 + (i % 5), ...x }) as OuraDay;
  const past = Array.from({ length: 50 }, (_, i) => night(50 - i));

  it('counts the ones in your usual range and names the rest, with the better side marked', () => {
    const b = bodySignals([...past, night(0, { hrv: 20, lowestHr: 45 })], TODAY)!;
    expect(b.signals).toHaveLength(5);
    expect(b.outside.map((s) => [s.label, s.where, s.good])).toEqual([['HRV', 'low', false], ['Lowest heart rate', 'low', true]]);
  });
  it("uses yesterday's night until today's arrives, and nothing older", () => {
    expect(bodySignals(past, TODAY)?.date).toBe(addDays(TODAY, -1));
    expect(bodySignals(past.slice(0, -1), TODAY)).toBeNull();
  });
  it('says nothing without enough history', () => {
    expect(bodySignals([night(1), night(0)], TODAY)).toBeNull();
  });
});

describe('training load', () => {
  type Ex = Parameters<typeof dailyLoad>[0];
  const ex = (a: Record<string, [number, number, number?][]>, levels: Record<string, [number, number | null]>): Ex => ({
    amounts: new Map(Object.entries(a).map(([k, v]) => [k, new Map(v.map(([ago, n, kg]) => [addDays(TODAY, -ago), { v: n, kg: kg ?? null }]))])),
    levels: new Map(Object.entries(levels).map(([k, [level, kg]]) => [k, { level, kg }])),
  }) as unknown as Ex;

  it('gives every move a main group and halves for the ones it helps', () => {
    for (const m of MOVES) expect([...groupShares(m).values()].filter((v) => v === 1)).toHaveLength(1);
    expect(Object.fromEntries(groupShares(MOVES.find((m) => m.key === 'pushups')!))).toEqual({ Chest: 1, Shoulders: 0.5, Arms: 0.5, Core: 0.5 });
  });
  it('counts sessions at your level, with weight as reps times kg', () => {
    const l = dailyLoad(ex({ pushups: [[1, 30]], dumbbells: [[1, 10, 12], [2, 10]] }, { pushups: [20, null], dumbbells: [10, 8] }));
    const day = l.get(addDays(TODAY, -1))!;
    expect(day.get('Chest')).toBeCloseTo(1.5);
    expect(day.get('Arms')).toBeCloseTo(0.75 + 1.5);
    expect(l.get(addDays(TODAY, -2))!.get('Arms')).toBeCloseTo(1); // no weight noted
  });
  it('compares the last 7 days with the 4 weeks before', () => {
    const l = dailyLoad(ex({ pushups: [[0, 20], [6, 20], [7, 20], [14, 20], [21, 20], [28, 20]], situps: [[8, 10]] }, { pushups: [20, null], situps: [10, null] }));
    const g = Object.fromEntries(groupLoads(l, TODAY).map((x) => [x.group, x]));
    expect(g.Chest).toMatchObject({ last7: 2, usual: 1, word: 'more' });
    expect(g.Legs).toMatchObject({ last7: 0, usual: null, word: 'none' });
    const w = weeklyLoad(l, 'Chest', TODAY, 6);
    expect(w[w.length - 1].week).toBe('2033-06-13');
    expect(w.reduce((a, x) => a + x.v, 0)).toBe(6);
  });
  it('counts a day at the walking target as half a session for the legs, and no more', () => {
    const e = ex({ squats: [[0, 10]], walk: [[0, 40], [1, 90], [2, 20], [3, 0], [8, 40], [15, 40]] }, { squats: [10, null], walk: [40, null] });
    const g = groupLoads(dailyLoad(e), TODAY, walkLoad(e)).find((x) => x.group === 'Legs')!;
    expect(g).toMatchObject({ last7: 2.25, walk7: 1.25, usual: 0.25, word: 'more' });
    expect(walkDays(e, addDays(TODAY, -6), TODAY)).toBe(2);
  });
  it('says so when the legs only got walking', () => {
    const e = ex({ pushups: [[0, 20]], walk: [[0, 40]] }, { pushups: [20, null], walk: [40, null] });
    const g = groupLoads(dailyLoad(e), TODAY, walkLoad(e));
    expect(g.find((x) => x.group === 'Legs')).toMatchObject({ last7: 0.5, walk7: 0.5, word: 'walk' });
    expect(g.find((x) => x.group === 'Chest')).toMatchObject({ last7: 1, walk7: 0, word: 'new' });
  });
});

describe('status of this device', () => {
  const now = Date.UTC(2033, 5, 15);
  it('says how long the dashboard login has left', () => {
    expect(loginRows({ dashboard: now + 20.5 * 86_400_000 }, now)[0]).toMatchObject({ value: '20 days', level: 'ok' });
    expect(loginRows({ dashboard: now + 86_400_000 }, now)[0].level).toBe('due');
    expect(loginRows(null, now).map((r) => r.level)).toEqual(['info', 'info']);
  });
  it('warns when Google put an end on its sign-in', () => {
    expect(loginRows({ dashboard: now + 1e10, google: now + 6.5 * 86_400_000 }, now)[1]).toMatchObject({ value: '6 days', level: 'late' });
  });
  it('shows the last backup', () => {
    expect(backupRow(null, TODAY).value).toBe('Off');
    expect(backupRow({ day: TODAY }, TODAY)).toMatchObject({ level: 'ok', value: 'Today' });
    expect(backupRow({ day: addDays(TODAY, -5), error: 'x' }, TODAY)).toMatchObject({ level: 'late', sub: 'x' });
  });
});

describe('Dropbox backup', () => {
  const store = new Map<string, string>();
  let calls: { url: string; init?: RequestInit }[];
  let uploads = 200;
  beforeEach(() => {
    store.clear();
    calls = [];
    uploads = 200;
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'short', refresh_token: 'long' }));
      return new Response(uploads === 200 ? '{}' : '{"error_summary":"path/insufficient_space/"}', { status: uploads });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const make = async () => ({ blob: new Blob(['sheet']), ext: 'xlsx' as const });
  const state = () => JSON.parse(store.get('hd.dropbox')!) as Record<string, unknown>;

  it('saves a weekday and a month copy, once a day', async () => {
    const d = await import('../src/data/dropbox');
    expect(d.backupFiles('2033-06-15', 'xlsx')).toEqual(['/Daily - Wednesday.xlsx', '/Monthly - 2033-06.xlsx']);
    expect(d.backUpIfDue('id', make)).toBeNull(); // not connected
    store.set('hd.dropbox', JSON.stringify({ appKey: 'k', refresh: 'r' }));
    await d.backUpIfDue('id', make);
    expect(calls.filter((c) => c.url.includes('/files/upload'))).toHaveLength(2);
    expect(String(calls[0].init!.body)).toBe('grant_type=refresh_token&refresh_token=r&client_id=k');
    expect(state()).toMatchObject({ bytes: 5, refresh: 'r' });
    expect(d.backUpIfDue('id', make)).toBeNull();
  });
  it('keeps why it failed, and waits an hour before trying again', async () => {
    const d = await import('../src/data/dropbox');
    store.set('hd.dropbox', JSON.stringify({ appKey: 'k', refresh: 'r', day: '2000-01-01' }));
    uploads = 409;
    await d.backUpIfDue('id', make);
    expect(state()).toMatchObject({ error: 'Your Dropbox is full.', day: '2000-01-01' });
    expect(d.backUpIfDue('id', make)).toBeNull();
    uploads = 200;
    await d.backUpNow('id', make);
    expect(state().error).toBeUndefined();
  });
  it('connects only when Dropbox sends back the same state', async () => {
    const d = await import('../src/data/dropbox');
    vi.stubGlobal('history', { replaceState: () => {} });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('HashChangeEvent', class {});
    store.set('hd.dropboxSignIn', JSON.stringify({ appKey: 'k', verifier: 'v', state: 'mine', at: 1 }));
    vi.stubGlobal('location', { search: '?code=c&state=other', pathname: '/', origin: 'https://x' });
    expect(await d.finishDropbox()).toBeNull();
    expect(calls).toHaveLength(0);
    vi.stubGlobal('location', { search: '?code=c&state=mine', pathname: '/', origin: 'https://x' });
    expect(await d.finishDropbox()).toMatch(/connected/);
    expect(state()).toEqual({ appKey: 'k', refresh: 'long' });
    expect(await d.finishDropbox()).toBeNull(); // the code is used once
  });
});
