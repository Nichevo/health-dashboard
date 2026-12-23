import { describe, expect, it } from 'vitest';
import { dayChecker, type DayNumbers } from '../src/calc/mixedUp';
import { SCALE } from '../src/data/dailyNumbers';
import { addDays } from '../src/data/dates';

// Made-up numbers only: 60 days that hardly change, and then a slip in one of them.

const FIRST = '2026-01-05';
const on = (i: number) => addDays(FIRST, i);
const wave = (i: number, by: number) => Number((((i * 7) % 5) * by - 2 * by).toFixed(2));
/** A day as the scale gives it: body fat follows from weight, muscle and bone. */
function real(i: number): DayNumbers['v'] {
  const weight = 80 + wave(i, 0.2);
  const muscle = 57 + wave(i + 2, 0.1);
  const bone = 3.1;
  return { weight, bodyFat: Number(((100 * (weight - muscle - bone)) / weight).toFixed(1)), water: 54 + wave(i, 0.1), bodyProtein: 17 + wave(i + 1, 0.1), metabolism: 1700 + ((i * 3) % 7), visceral: 9, muscle, bone, bodyAge: 44 };
}
const DAYS = Array.from({ length: 60 }, (_, i) => ({ date: on(i), v: real(i) }));
/** The same days with something else on day 30. */
const withDay30 = (v: DayNumbers['v']) => DAYS.map((d, i) => (i === 30 ? { ...d, v: { ...d.v, ...v } } : d));
const look = (days: DayNumbers[], i = 30) => dayChecker(days, SCALE).check(on(i));
const v30 = DAYS[30].v as Record<string, number>;

describe('days that look mixed up', () => {
  it('says nothing about days that are fine', () => {
    const c = dayChecker(DAYS, SCALE);
    expect(DAYS.map((d) => c.check(d.date)).filter(Boolean)).toEqual([]);
  });

  it('sees two numbers under each other’s heading, and how to put them right', () => {
    const f = look(withDay30({ bodyFat: v30.water, water: v30.bodyFat }));
    expect(f).toMatchObject({ kind: 'mixed', say: 'Looks mixed up: body fat and water swapped?', fix: { label: 'Swap them' } });
    expect(f!.fix!.moves).toEqual([{ from: 'bodyFat', to: 'water' }, { from: 'water', to: 'bodyFat' }]);
  });

  it('sees a number typed under the wrong heading', () => {
    expect(look(withDay30({ weight: null, muscle: v30.weight }))).toMatchObject({ kind: 'mixed', fix: { label: 'Move it to weight', moves: [{ from: 'muscle', to: 'weight' }] } });
  });

  it('sees a whole row typed one heading along', () => {
    const f = look(withDay30({ water: v30.bodyFat, bodyProtein: v30.water, metabolism: v30.bodyProtein, bodyFat: v30.metabolism }));
    expect(f).toMatchObject({ kind: 'mixed', fix: { label: 'Put them right' } });
    expect(Object.fromEntries(f!.fix!.moves.map((m) => [m.from, m.to]))).toEqual({ water: 'bodyFat', bodyProtein: 'water', metabolism: 'bodyProtein', bodyFat: 'metabolism' });
  });

  it('points out a slip in a digit without guessing what it should be', () => {
    const f = look(withDay30({ bodyFat: 52.3 }));
    expect(f).toMatchObject({ kind: 'far', cells: ['bodyFat'] });
    expect(f!.fix).toBeUndefined();
    expect(f!.say).toMatch(/^Body fat is far from the days around it \(about 2\d(\.\d)?\)\.$/);
    expect(look(withDay30({ visceral: 9.5 }))).toMatchObject({ kind: 'far', say: 'Visceral is always a whole number.' });
  });

  it('sees that the numbers of a day do not add up, and which one is off', () => {
    const f = look(withDay30({ muscle: v30.muscle + 1 }));
    expect(f).toMatchObject({ kind: 'sum', cells: ['muscle'] });
    expect(f!.say).toContain(`muscle would be ${Number(v30.muscle.toFixed(1))} kg`);
  });

  it("doesn't hold the sum against a scale that counts another way", () => {
    const other = withDay30({ muscle: v30.muscle + 1 }).map((d) => ({ ...d, v: { ...d.v, bone: 5 } }));
    expect(look(other)).toBeUndefined();
  });

  it('sees the same numbers typed on two days', () => {
    expect(look(withDay30(DAYS[29].v))).toMatchObject({ kind: 'same', say: `Exactly the same numbers as Tue 3 Feb. Typed on both days?` });
  });

  it('sees text where a number belongs', () => {
    expect(look(withDay30({ bodyFat: NaN }))).toEqual({ kind: 'text', cells: ['bodyFat'], say: "Body fat isn't a number, so charts skip it." });
  });

  it('offers no fix when a number would fit under more than one heading', () => {
    const defs = [{ key: 'a', label: 'A', far: 5 }, { key: 'b', label: 'B', far: 5 }, { key: 'c', label: 'C', far: 2 }];
    const usual = { a: 10, b: 12, c: 50 };
    const days = Array.from({ length: 11 }, (_, i) => ({ date: on(i), v: i === 5 ? { c: 11 } : usual }));
    expect(dayChecker(days, defs).check(on(5))).toEqual({ kind: 'far', cells: ['c'], say: 'C is far from the days around it (about 50).' });
    const one = days.map((d, i) => (i === 5 ? { ...d, v: { c: 11, b: 12 } } : d));
    expect(dayChecker(one, defs).check(on(5))!.fix!.moves).toEqual([{ from: 'c', to: 'a' }]);
  });

  it('needs a few days around it before it says anything', () => {
    expect(look(DAYS.slice(0, 3).map((d, i) => (i === 1 ? { ...d, v: { ...d.v, bodyFat: 54 } } : d)), 1)).toBeUndefined();
    const c = dayChecker(DAYS, SCALE);
    expect(c.usual('weight', on(30))).toBeCloseTo(80, 0);
    expect(c.usual('weight', '2020-01-01')).toBeUndefined();
  });
});
