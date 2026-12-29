import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeGoogle, type Google } from './google';
import type { Snapshot } from '../src/data/snapshot';
import type { Target } from '../src/data/targets';

// Made-up rows only. What saving a target or a reward leaves in the sheet.

vi.mock('../src/google/auth', () => ({ getToken: async () => 'tok', dropToken: () => {}, NeedsSignIn: class extends Error {}, CantReach: class extends Error {} }));
const { buildModel, saveTargets } = await import('../src/data/store');
const { parseTargets } = await import('../src/data/targets');
const { parseRewards } = await import('../src/data/rewards');

const ID = 'sheet-id-00000000000000000000';
const HEAD = ['', 'Item', 'ItemCost', 'Required Achievement', 'Check', 'Date', 'Details'];
let g: Google;
beforeEach(() => {
  g = fakeGoogle({
    Tracking: [['Date']],
    'Reward Centre': [[], ['', 'Rewards - 2031'], HEAD, [], [], [], ['', 'Rewards - 2030'], HEAD, ['', 'Kite', 120, '<90kg', 'x', ''], ['', 'Boots', 300, '<85kg', '', '']],
  });
});
afterEach(() => vi.unstubAllGlobals());
/** The app's data, with the tabs as they were a moment ago. */
const model = () => buildModel({ loadedAt: Date.now(), header: [[], ['Date'], [], [], []], tracking: [], trackingFirstRow: 6, settingsRows: [['key', 'value']], testsRows: [], tabs: Object.keys(g.tabs) } as unknown as Snapshot);
const target = (t: Partial<Omit<Target, 'row'>> = {}): Omit<Target, 'row'> => ({ id: 't1', year: 2031, measure: 'weight', dir: 'under', value: 82, kind: 'once', days: 4, months: 6, from: null, by: '2031-06-30', steps: [], done: [], saved: '2030-12-20', dropped: false, note: '', ...t });
const targets = () => parseTargets(g.tabs.Targets);

describe('saving targets', () => {
  it('makes the tab the first time, changes a row on the same day and adds one on a later day', async () => {
    await saveTargets(ID, model(), [{ target: target(), what: 'Weight under 82 kg' }]);
    expect(targets()).toEqual([{ ...target(), row: 2 }]);
    await saveTargets(ID, model(), [{ target: target({ value: 83 }), what: 'Weight under 83 kg' }]);
    expect(targets().map((t) => t.value)).toEqual([83]);
    await saveTargets(ID, model(), [{ target: target({ value: 84, saved: '2031-02-01' }), what: 'Weight under 84 kg' }]);
    expect(targets().map((t) => [t.id, t.value, t.saved])).toEqual([['t1', 83, '2030-12-20'], ['t1', 84, '2031-02-01']]);
  });

  it('finds the row by what it holds, also when rows were moved in the sheet since', async () => {
    await saveTargets(ID, model(), [{ target: target(), what: 'a' }, { target: target({ id: 't2', value: 78 }), what: 'b' }]);
    const old = model();
    g.tabs.Targets.splice(1, 0, []);
    await saveTargets(ID, old, [{ target: target({ id: 't2', value: 79 }), what: 'b' }]);
    expect(targets().map((t) => [t.id, t.value, t.row])).toEqual([['t1', 82, 3], ['t2', 79, 4]]);
  });
});

describe('saving rewards', () => {
  const reward = { item: 'Boots', cost: 300, achievement: '<85kg', check: '', date: null, details: '', more: '' };
  it('goes in the year’s own block and leaves the other years as they are', async () => {
    const before = structuredClone(g.tabs['Reward Centre'].slice(6));
    const now = parseRewards(g.tabs['Reward Centre'])[0];
    await saveTargets(ID, model(), [], [{ now: { ...now, ...reward, year: 2031 } }]);
    expect(g.tabs['Reward Centre'].slice(6)).toEqual(before);
    expect(parseRewards(g.tabs['Reward Centre']).filter((r) => r.year === 2031).map((r) => [r.item, r.cost, r.achievement])).toEqual([['Boots', 300, '<85kg']]);
    expect(g.tabs.Targets).toBeUndefined();
  });

  it('starts a block for a new year below the rest', async () => {
    const now = parseRewards(g.tabs['Reward Centre'])[0];
    await saveTargets(ID, model(), [], [{ now: { ...now, ...reward, year: 2032 } }]);
    expect(g.tabs['Reward Centre'].slice(11).map((r) => r.slice(1, 4))).toEqual([['Rewards - 2032'], ['Item', 'ItemCost', 'Required Achievement'], ['Boots', 300, '<85kg']]);
  });
});
