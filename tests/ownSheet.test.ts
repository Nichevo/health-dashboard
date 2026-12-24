import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial, todayIso } from '../src/data/dates';
import type { Side, Tabs } from './twice';
import { twice } from './twice';

// Every way of saving, done to a sheet and to the dashboard's own database.
// All data is made up.

const idb = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(idb.get(k)),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
  update: async (k: string, f: (v: unknown) => unknown) => void idb.set(k, structuredClone(f(structuredClone(idb.get(k))))),
}));

let today: string;
const day = (back: number) => addDays(today, -back);
const serial = (back: number, time = 0) => isoToSerial(day(back)) + time;
/** A time of day as it's compared. */
const hour = (h: number) => Number((h / 24).toPrecision(12));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 12, 10, 0) });
  today = todayIso();
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile', maxTouchPoints: 5 });
  vi.stubGlobal('__BUILD_TIME__', '2026-01-01T00:00:00.000Z');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const DAYS = 12;
/** Two months before that aren't written down, then twelve days in a row. */
const madeUp = (): Tabs => ({
  Tracking: [
    ['', 'Measures', '', '', 'Fasting', '', 'Pushups', '', '', 'Vits', '', 'Rewards'],
    ['Date', 'Weight (Kg)', 'Water', 'BF%', 'Fast start', 'Fast end', 'Target', 'Actual', 'Weight', 'Iron', 'Zinc', 'Comments'],
    [], [], [],
    ...Array.from({ length: DAYS }, (_, i) => { const back = DAYS - i; return [serial(back), 70 + (i % 5) / 2, 0.5, 0.3, 0.8, 0.5, 10, i % 3 ? 10 : '', '', i % 2 ? 'x' : '', '', i % 4 ? '' : 'Quiet']; }),
  ],
  Settings: [['key', 'value', 'note'], ['goal_weight', 65, ''], ['drink_goal_l', 2, 'litres']],
  Tests: [['id', 'name', 'category', 'kind', 'status', 'round'], ['t1', 'Tea late', 'Sleep and stress', 'compare', 'Planned', 1]],
  'My Water': [['Date', 'Time', 'Drink', 'Volume (ml)', 'Water balance (ml)'], [serial(2), 0.375, 'Tea', 250, 212], [serial(1), 0.5, 'Water', 300, 300], [serial(1), 0.5625, 'Coffee', 200, 160]],
  Pantry: [['Food', 'Left', 'Bought'], ['Rice', 3, serial(9)], ['Oats', 1, serial(3)], ['Beans', 4, serial(1)]],
});

/** The same thing on both sides, which has to come out the same, also in the sheet that follows the database. The database's own tab isn't in the sheet. */
async function same(doIt: (s: Side) => Promise<unknown>, tabs: () => Tabs = madeUp): Promise<Tabs> {
  const { sheet, database, kept } = await twice(tabs, idb, doIt);
  const { _app: own, ...rest } = database;
  expect(rest).toEqual(sheet);
  expect(kept).toEqual(sheet);
  return own ? { ...rest, _app: own } : rest;
}
/** Doing nothing gives the tabs as they were made. */
const asMade = () => same(async () => {});

describe('every way of saving, to a sheet and to your own database', () => {
  it('starts from the same tabs', async () => {
    const tabs = await asMade();
    expect([Object.keys(tabs), tabs.Tracking.length, tabs.Tracking[5]]).toEqual([['Tracking', 'Settings', 'Tests', 'My Water', 'Pantry'], 5 + DAYS, [serial(12), 70, 0.5, 0.3, 0.8, 0.5, 10, '', '', '', '', 'Quiet']]);
  });

  it('the day log', async () => {
    const tabs = await same(async ({ store, model }) => {
      const m = await model();
      await store.saveEntry('x', m, { date: day(1), fields: { weight: '69.4', fastStart: '19:30' }, exercises: { pushups: '12' }, supps: { Iron: false, Zinc: true }, targets: { pushups: 11 }, kg: { pushups: 2.5 } });
      await store.saveEntry('x', m, { date: day(2), fields: { weight: '' }, exercises: { pushups: '' }, supps: {}, clear: ['weight', 'pushups'] });
      // A day that has no row yet.
      await store.saveEntry('x', m, { date: today, fields: { weight: '69.1', fastEnd: '12:15' }, exercises: {}, supps: { Zinc: true } });
    });
    expect(tabs.Tracking.slice(-3)).toEqual([
      [serial(2), '', 0.5, 0.3, 0.8, 0.5, 10, '', '', '', '', ''].slice(0, 7),
      [serial(1), 69.4, 0.5, 0.3, 0.8125, 0.5, 11, 12, 2.5, '', 'x'],
      [serial(0), 69.1, '', '', '', hour(12.25), '', '', '', '', 'x'],
    ]);
  });

  it('entries that waited on the device', async () => {
    const tabs = await same(async ({ store, model }) => {
      const m = await model();
      await store.saveEntry('x', m, { date: day(3), fields: { weight: '70.7' }, exercises: {}, supps: {} }, true);
      await store.saveEntry('x', m, { date: day(3), fields: { fastStart: '21:00' }, exercises: {}, supps: { Iron: true } }, true);
      await store.saveEntry('x', m, { date: day(20), fields: { weight: '72' }, exercises: {}, supps: {} }, true);
      expect(await store.flushOutbox('x', m)).toBe(2);
      expect(await store.pendingEntries()).toEqual([]);
    });
    expect([tabs.Tracking[14].slice(0, 5), tabs.Tracking[17]]).toEqual([[serial(3), 70.7, 0.5, 0.3, 0.875], [serial(20), 72]]);
  });

  it('settings, tests and findings', async () => {
    const finding = { key: 'tea~sleep', name: 'Tea late, sleep', group: 'building' as const, sure: 0.93, since: day(5) };
    const tabs = await same(async ({ store, model }) => {
      let m = await model();
      await store.saveSettings('x', m, { goal_weight: '64.5', 'goal.new': '08:30', note_to_self: 'not a sum' });
      await store.addTest('x', { id: 't2', name: 'Walks', category: 'Fitness', kind: 'compare', status: 'Planned', round: 1, testSource: 'oura.steps', testRule: 'at_least', testValue: '8000', compare: '', outcome: 'oura.hrv', readWhen: 'that_night', better: 'higher', daysEachSide: 14, notes: '', retestAfterDays: 0, start: day(4) }, m);
      m = await model();
      await store.setTestStatus('x', m.tests.find((t) => t.id === 't1')!, 'Archived');
      await store.saveFindings('x', m, [finding]);
      m = await model();
      await store.saveFindings('x', m, [{ ...finding, sure: 0.97, importance: 'mine' }, { ...finding, key: 'walk~hrv', name: 'Walks, HRV', group: 'small' }]);
    });
    expect([tabs.Settings.slice(1), tabs.Tests.length, tabs.Tests[1][4], tabs.Findings.map((r) => r[0])]).toEqual([
      [['goal_weight', 64.5], ['drink_goal_l', 2, 'litres'], ['goal.new', hour(8.5)], ['note_to_self', 'not a sum']],
      3, 'Archived', ['key', 'tea~sleep', 'walk~hrv'],
    ]);
  });

  it('life events, reviews, blood tests, experiments and exercise', async () => {
    const review = { week: day(3), period: '' as const, saved: today, onTrack: '3 of 4', inTheWay: ['Work'], focus: 'Sleep', note: 'Fine' };
    const experiment = { id: 'e1', name: 'No tea', source: 'drink.lateTeaMl', rule: 'at_least' as const, value: '1', habitName: 'Late tea', outcomes: ['oura.hrv'], schedule: 'weeks' as const, start: day(1), weeks: 4, status: 'Running', note: '' };
    const tabs = await same(async ({ store, model }) => {
      let m = await model();
      await store.addLifeEvent('x', m, { kind: 'Travel', from: day(6), to: null, note: 'By train', leaveOut: true });
      m = await model();
      await store.endLifeEvent('x', m, m.lifeEvents[0], day(4));
      await store.saveReview('x', m, review);
      m = await model();
      await store.saveReview('x', m, { ...review, focus: 'Walks' });
      await store.saveReview('x', m, { ...review, week: '2026-03-01', period: 'month' });
      await store.addLabs('x', m, [{ date: day(8), test: 'Iron', text: '<5', unit: 'umol/L', low: 10, high: 30, lab: '', note: '' }, { date: day(8), test: 'B12', text: '310', unit: 'pmol/L', low: 150, high: null, lab: 'Lab', note: '' }]);
      await store.saveExperiment('x', m, experiment);
      m = await model();
      await store.saveExperiment('x', m, { ...experiment, status: 'Stopped' });
      await store.addLevelRows('x', m, [{ date: today, exercise: 'pushups', level: 12, unit: 'reps', kg: null, why: 'Step up' }]);
      await store.addExLog('x', m, [{ date: today, exercise: 'lunges', amount: 20, kg: 5, unit: 'reps' }, { date: today, exercise: 'dips', amount: 8, kg: null, unit: 'reps' }]);
    });
    expect([tabs['Life events'][1].slice(0, 3), tabs.Reviews.length, tabs.Labs.length, tabs.Experiments.length, tabs['Exercise levels'].length, tabs['Exercise log'].length]).toEqual([['Travel', serial(6), serial(4)], 3, 3, 2, 2, 3]);
  });

  it('several tests at once, and taps that waited on the device', async () => {
    const test = { category: 'Food', kind: 'compare' as const, status: 'Planned', round: 1, testSource: 'food.alcoholMl', testRule: 'below' as const, testValue: '1', compare: '', outcome: 'oura.hrv', readWhen: 'that_night' as const, better: 'higher' as const, daysEachSide: 14, notes: '', retestAfterDays: 0, start: day(4) };
    const tabs = await same(async ({ store, model }) => {
      const m = await model();
      await store.addTests('x', [{ ...test, id: 'a1', name: 'One' }, { ...test, id: 'a2', name: 'Two' }], m);
      await store.saveSleepOp('x', m, { kind: 'bed', at: serial(1, 0.93) }, true);
      await store.saveSleepOp('x', m, { kind: 'up', bed: serial(1, 0.93), at: serial(0, 0.28) }, true);
      expect(await store.flushSleepOps('x', model)).toBe(2);
      await store.saveSuppOp('x', m, { kind: 'take', take: { date: today, time: '08:00', name: 'Iron', amount: 20, unit: 'mg', pills: 1, slot: 'Morning', vsPlan: '', source: 'App', note: '' } }, true);
      expect(await store.flushSuppOps('x', model)).toBe(1);
    });
    expect([tabs.Tests.map((r) => r[0]), tabs['Sleep times'].length, tabs['Supplement log'].length]).toEqual([['id', 't1', 'a1', 'a2'], 2, 2]);
  });

  it('check-ins', async () => {
    const tabs = await same(async ({ store, model }) => {
      await store.queueCheckIn({ c: { date: day(1), time: '07:10', values: { sleep: 4, mood: 3 }, tags: ['Office day'], note: '' } });
      await store.queueCheckIn({ c: { date: today, time: '07:30', values: { sleep: 2 }, tags: [], note: '10/12 was better' } });
      expect(await store.flushCheckIns('x', model)).toBe(2);
      await store.queueCheckIn({ c: { date: today, time: '07:30', values: { sleep: 2, mood_evening: 5 }, tags: [], symptoms: ['Sneezing'], note: '10/12 was better' }, known: (await model()).checkins[1] });
      expect(await store.flushCheckIns('x', model)).toBe(1);
    });
    expect(tabs['Check-ins']).toHaveLength(3);
  });

  it('fasts, with their times in Tracking', async () => {
    const at = (back: number, hours: number) => serial(back, hours / 24);
    const tabs = await same(async ({ store, model }) => {
      let m = await model();
      await store.saveFastOp('x', m, { kind: 'start', start: at(2, 19.5), target: 16 });
      m = await model();
      await store.saveFastOp('x', m, { kind: 'target', start: at(2, 19.5), target: 18 });
      m = await model();
      await store.saveFastOp('x', m, { kind: 'end', start: at(2, 19.5), end: at(1, 13), brokeWith: 'Food', note: 'soup', target: null });
      // Kept on the device first.
      m = await model();
      await store.saveFastOp('x', m, { kind: 'start', start: at(1, 20), target: null }, true);
      await store.saveFastOp('x', m, { kind: 'end', start: at(1, 20), end: at(0, 9), brokeWith: 'Food', note: '', target: null }, true);
      expect(await store.flushFastOps('x', model)).toBe(2);
      // Ended a day earlier than was written down.
      m = await model();
      const old = m.fasts.find((f) => f.start === at(2, 19.5))!;
      await store.saveFast('x', m, { ...old, start: at(3, 20), end: at(2, 14), note: 'mended' }, old);
      await store.saveFast('x', m, { start: at(6, 19), end: at(5, 12), target: 16, brokeWith: '', note: '', source: 'App', check: '', leaveOut: false });
    });
    expect(tabs.Fasts).toHaveLength(4);
    expect([2, 1, 0].map((back) => tabs.Tracking.find((r) => r[0] === serial(back))?.slice(4, 6))).toEqual([[hour(20), hour(14)], ['', ''], [hour(20), hour(9)]]);
  });

  it('going to bed and getting up', async () => {
    const tabs = await same(async ({ store, model }) => {
      let m = await model();
      await store.saveSleepOp('x', m, { kind: 'bed', at: serial(1, 0.93) });
      m = await model();
      await store.saveSleepOp('x', m, { kind: 'lights', bed: serial(1, 0.93), at: serial(1, 0.95) });
      m = await model();
      await store.saveSleepOp('x', m, { kind: 'up', bed: serial(1, 0.93), at: serial(0, 0.28) });
      m = await model();
      await store.saveSleepTap('x', m, { bed: serial(1, 0.94), up: serial(0, 0.28), lights: serial(1, 0.95), source: 'App', note: 'about' }, m.sleepTaps[0]);
      await store.saveSleepTap('x', m, { bed: serial(3, 0.9), up: serial(2, 0.3), source: 'App', note: '' });
    });
    expect(tabs['Sleep times']).toHaveLength(3);
  });

  it('drinks', async () => {
    const tabs = await same(async ({ store, model }) => {
      const m = await model();
      expect(await store.saveDrinkBackfill('x', m)).toBe(true);
      await store.saveDrinkOp({ kind: 'add', drink: { date: today, time: '08:05', name: 'Coffee', ml: 220 } });
      await store.saveDrinkOp({ kind: 'edit', old: { date: today, time: '08:05', name: 'Coffee', ml: 220 }, drink: { date: today, time: '08:15', name: 'Coffee', ml: 250 } });
      await store.saveDrinkOp({ kind: 'remove', drink: { date: day(1), time: '12:00', name: 'Water', ml: 300 } });
      expect(await store.flushDrinkOps('x', model)).toBe(3);
      const merged = await store.importDrinks('x', await model(), [{ date: day(2), time: '09:00', name: 'Tea', ml: 250, balance: 212 }, { date: day(2), time: '15:20', name: 'Water', ml: 500, balance: 500 }]);
      expect(merged.added).toHaveLength(1);
    });
    expect(tabs['My Water'].map((r) => r.slice(2, 4))).toEqual([['Drink', 'Volume (ml)'], ['Tea', 250], ['Water', 500], ['Coffee', 200], ['Coffee', 250]]);
  });

  it('supplements and bottles', async () => {
    const take = (name: string, time = '08:00', more = {}) => ({ date: today, time, name, amount: 20, unit: 'mg', pills: 1, slot: 'Morning', vsPlan: '', source: 'App', note: '', ...more });
    const bottle = { name: 'Night mix', per: 'capsule', usual: 2, size: 60, opened: day(3), finished: null, expires: '2027-01-31', cost: 24.5, link: '', forName: 'Zinc', ings: [{ ingredient: 'Zinc', amount: 15, unit: 'mg', countsAs: 'Zinc' }, { ingredient: 'Copper', amount: 1, unit: 'mg', countsAs: 'Copper' }] };
    const tabs = await same(async ({ store, model }) => {
      let m = await model();
      await store.saveBottle('x', m, bottle);
      m = await model();
      await store.saveBottle('x', m, { ...bottle, cost: 20, ings: bottle.ings.slice(0, 1) }, m.supps.bottles[0]);
      m = await model();
      await store.finishBottle('x', m, m.supps.bottles[0], today);
      await store.saveSuppSettings('x', m, [{ name: 'Iron', status: 'paused', usual: 25, unit: 'mg' }]);
      m = await model();
      await store.saveSuppSettings('x', m, [{ name: 'Iron', status: 'taking' }]);
      await store.saveSuppOp('x', m, { kind: 'take', take: take('Iron') });
      await store.saveSuppOp('x', m, { kind: 'take', take: take('Iron', '08:10') });
      await store.saveSuppOp('x', m, { kind: 'takes', date: today, slot: 'Night', clear: [], bottles: ['Night mix'], takes: [take('Zinc', '21:00', { slot: 'Night', bottle: 'Night mix' }), take('Copper', '21:00', { slot: 'Night', bottle: 'Night mix' })] });
      await store.saveSuppOp('x', m, { kind: 'edit', id: '1', date: today, old: [take('Copper', '21:00', { slot: 'Night', bottle: 'Night mix' })], takes: [] });
      await store.saveSuppOp('x', m, { kind: 'untake', date: today, name: 'Iron', slot: 'Morning' });
      await store.saveSuppOp('x', m, { kind: 'take', take: take('Magnesium', '21:30', { slot: 'Night' }) });
    });
    // Unticked rows are emptied, and the last of those is where the next one goes.
    expect(tabs['Supplement log'].map((r) => r[2])).toEqual(['Supplement', undefined, 'Zinc', 'Magnesium']);
    expect(tabs['Supplement bottles'][1].slice(0, 2)).toEqual(['Night mix', 'Zinc']);
  });

  it('short fasts that stood in for the real one', async () => {
    const tabs = await same(async ({ store, model }) => {
      const m = await model();
      const fast = (start: number, end: number) => ({ start, end, target: null, brokeWith: '', note: '', source: 'App', check: '', leaveOut: false });
      await store.saveFast('x', m, fast(serial(2, 0.75), serial(1, 0.5)));
      await store.saveFast('x', m, fast(serial(1, 0.6), serial(1, 0.7)));
      // An older phone app wrote the short one in Tracking.
      await store.saveEntry('x', m, { date: day(1), fields: { fastStart: '14:24', fastEnd: '16:48' }, exercises: {}, supps: {} });
      expect(await store.saveTrackingFastRepairs('x', await model())).toBe(true);
    });
    expect(tabs.Tracking[16].slice(4, 6)).toEqual([0.75, 0.5]);
  });
});

describe('the Data page, on a sheet and on your own database', () => {
  const column = (letter: string, name: string, group: string) => ({ letter, name, group });
  const weight = { column: column('B', 'Weight (Kg)', 'Measures'), label: 'Weight', as: 'number' as const };
  const water = { column: column('C', 'Water', 'Measures'), label: 'Water', as: 'percent' as const };
  const comments = { column: column('L', 'Comments', 'Rewards'), label: 'Comments', as: 'text' as const };
  /** Makes changes and sends them. Gives how each ended. */
  const change = async ({ cells }: Side, ...changes: Parameters<Side['cells']['addChange']>[0][]) => {
    for (const c of changes) await cells.addChange(c);
    return (await cells.sendCells('x')).map((c) => [c.state, c.note]);
  };

  it('cells of a day: typed, moved, swapped, cleared, pasted and undone', async () => {
    const tabs = await same(async (s) => {
      const at = (back: number, of: typeof weight | typeof water | typeof comments, before: string | number | null, after: string | number | null) => ({ day: day(back), ...of, before, after });
      expect(await change(s, { kind: 'typed', what: 'a', cells: [at(1, weight, 70.5, 69.8), at(1, water, 0.5, 0.514), at(1, comments, null, '=1+1')] })).toEqual([['saved', undefined]]);
      expect(await change(s, { kind: 'moved', what: 'b', cells: [at(2, weight, 70, null), at(3, weight, 72, 70)] })).toEqual([['saved', undefined]]);
      // It isn't what you saw any more.
      expect(await change(s, { kind: 'swapped', what: 'c', cells: [at(4, weight, 11, 70), at(5, weight, 70, 11)] })).toEqual([['refused', 'Weight on Sun 8 Mar has changed since: it\'s 71.5 now.']]);
      expect(await change(s, { kind: 'cleared', what: 'd', cells: [at(6, water, 0.5, null)] })).toEqual([['saved', undefined]]);
      // A day without a row.
      expect(await change(s, { kind: 'pasted', what: 'e', cells: [at(0, weight, null, 69), at(0, comments, null, '12/3'), at(15, weight, null, 73)] })).toEqual([['saved', undefined]]);
      const done = (await s.cells.allChanges())[0];
      expect(await change(s, s.cells.undoOf(done))).toEqual([['saved', undefined]]);
    });
    expect(tabs.Tracking.slice(-5)).toEqual([
      [serial(3), 70, 0.5, 0.3, 0.8, 0.5, 10, '', '', 'x'],
      [serial(2), '', 0.5, 0.3, 0.8, 0.5, 10, 10],
      [serial(1), 70.5, 0.5, 0.3, 0.8, 0.5, 10, 10, '', 'x'],
      [serial(15), 73],
      [serial(0), 69, '', '', '', '', '', '', '', '', '', '12/3'],
    ]);
  });

  const table = { head: 1, first: 0, names: ['Food', 'Left', 'Bought'], as: ['text' as const, 'number' as const, 'date' as const] };
  const row = (n: number, ...was: (string | number | null)[]) => ({ row: n, was });
  const left = { column: column('B', 'Left', ''), label: 'Left', as: 'number' as const, day: '' };

  it('rows of another tab: changed, added, taken out, put back and followed when they moved', async () => {
    const tabs = await same(async (s) => {
      const rice = row(2, 'Rice', 3, serial(9));
      expect(await change(s, { tab: 'Pantry', kind: 'typed', what: 'a', table, rows: [rice], cells: [{ ...left, row: 2, before: 3, after: 2 }] })).toEqual([['saved', undefined]]);
      expect(await change(s, { tab: 'Pantry', kind: 'added', what: 'b', table, whole: 'in', cells: [], rows: [row(0, 'Lentils', 5, serial(0)), row(0, '007', null, null)] })).toEqual([['saved', undefined]]);
      expect(await change(s, { tab: 'Pantry', kind: 'removed', what: 'c', table, whole: 'out', cells: [], rows: [row(3, 'Oats', 1, serial(3))] })).toEqual([['saved', undefined]]);
      const gone = (await s.cells.allChanges())[2];
      expect(await change(s, s.cells.undoOf(gone))).toEqual([['saved', undefined]]);
      // As it was when you opened the page, two rows higher up.
      expect(await change(s, { tab: 'Pantry', kind: 'typed', what: 'd', table, rows: [row(2, 'Beans', 4, serial(1))], cells: [{ ...left, row: 2, before: 4, after: 3 }] })).toEqual([['saved', undefined]]);
      // Somebody else had it first.
      expect((await change(s, { tab: 'Pantry', kind: 'typed', what: 'e', table, rows: [row(2, 'Rice', 3, serial(9))], cells: [{ ...left, row: 2, before: 3, after: 1 }] }))[0][0]).toBe('refused');
    });
    expect(tabs.Pantry.slice(1)).toEqual([['Rice', 2, serial(9)], ['Oats', 1, serial(3)], ['Beans', 3, serial(1)], ['Lentils', 5, serial(0)], ['007']]);
  });

  it('a column of your own', async () => {
    const tabs = await same(async ({ source, store, model }) => {
      expect(await source.addColumn('x', 'Tracking', { index: 12, head: 2, name: 'Naps', band: 'Other', format: { type: 'TIME', pattern: 'hh:mm' } })).toBe(true);
      // Somebody added one there in the meantime.
      expect(await source.addColumn('x', 'Tracking', { index: 12, head: 2, name: 'Walks' })).toBe(false);
      await expect(source.addColumn('x', 'Cellar', { index: 1, head: 1, name: 'x' })).rejects.toThrow('no tab “Cellar” any more');
      await store.saveSettings('x', await model(), { other_columns: 'Naps' });
    });
    // What the sheet keeps as the column's format, the database keeps in a tab of its own.
    expect([tabs.Tracking[0][12], tabs.Tracking[1][12], tabs._app]).toEqual(['Other', 'Naps', [['column', 'Tracking', 12, 'TIME']]]);
  });
});
