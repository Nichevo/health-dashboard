// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial } from '../src/data/dates';
import { clockMin, clockText, parseTargets, plusMonths, TARGET_COLUMNS, targetToRow, targetsOn, type Goal, type Target } from '../src/data/targets';
import { parseRewards, planRewards, REWARD_COLUMNS } from '../src/data/rewards';
import { behindFor, changesIn, checksFor, currentTargets, daysNeeded, holdFor, judge, pathAt, pathOf, pathReaches, problemsFor, rewardStates, stepUp, suggestNext, targetData, thisWeek, yearView } from '../src/calc/targets';
import { goalText, markOf, measureOf, readGoal, rewardText, targetMeasures, valueOn } from '../src/calc/targetMeasures';

type F = Record<string, number>;
const day = (date: string, f: F, ex = {}) => ({ date, f, ex, supps: {} });
const run = (from: string, n: number, f: (i: number, date: string) => F) => Array.from({ length: n }, (_, i) => day(addDays(from, i), f(i, addDays(from, i))));
const DEF = { key: 'pushups', label: 'Pushups', group: 'Pushups', unit: 'reps' };
function modelOf(days: ReturnType<typeof day>[], extra: Record<string, unknown> = {}) {
  const food = days.filter((d) => d.f['food.kcal'] != null).map((d) => ({ date: d.date, kcal: d.f['food.kcal'], protein: d.f.protein ?? null }));
  return {
    days, byDate: new Map(days.map((d) => [d.date, d])), checkins: [], leftOut: new Map(), history: [], timeSpent: [], nights: [], targets: [], rewards: [],
    cols: { exercises: [{ def: DEF }] }, supps: { items: [] }, oura: { days: [] }, food: { days: food, byDate: new Map(food.map((d) => [d.date, d])) }, settings: { raw: {}, heightM: 1.7 }, ...extra,
  } as never;
}
let row = 1;
const target = (t: Partial<Target>): Target => ({ id: 't1', year: 2030, measure: 'food.netCarbs', dir: 'under', value: 60, kind: 'days', days: 4, months: 6, from: null, by: null, steps: [], done: [], saved: '2029-12-20', dropped: false, note: '', row: ++row, ...t });

describe('the Targets tab', () => {
  it('reads back what it writes, a clock time and one date as Sheets turns them into numbers too', () => {
    const t = target({ id: 't2', measure: 'oura.bedEve', value: 690, steps: [{ from: '2030-01-01', days: 2 }, { from: '2030-02-01', days: 3 }], done: ['2030-01-04', '2030-01-09'], by: '2030-06-30' });
    const cells = targetToRow(t, 'In bed by 11:30 pm');
    expect(cells[5]).toBe('23:30');
    expect(parseTargets([[...TARGET_COLUMNS], cells])[0]).toEqual({ ...t, row: 2 });
    const typed = [...cells];
    typed[5] = 23.5 / 24; typed[10] = isoToSerial('2030-06-30'); typed[12] = isoToSerial('2030-01-04'); typed[13] = isoToSerial('2029-12-20');
    expect(parseTargets([[...TARGET_COLUMNS], typed])[0]).toMatchObject({ value: 690, by: '2030-06-30', done: ['2030-01-04'], saved: '2029-12-20' });
    expect(clockText(clockMin('00:30')!)).toBe('00:30');
    expect(clockMin('00:30')!).toBeGreaterThan(clockMin('23:30')!);
  });
  it('knows the targets as they were on a date', () => {
    const all = [target({ value: 60 }), target({ value: 50, saved: '2030-03-10' }), target({ saved: '2030-05-01', dropped: true }), target({ id: 't2', year: 2031 })];
    expect(targetsOn(all, 2030, '2030-02-28')).toMatchObject([{ value: 60 }]);
    expect(targetsOn(all, 2030, '2030-03-31')).toMatchObject([{ value: 50 }]);
    expect(targetsOn(all, 2030, '2030-05-31')).toEqual([]);
    expect(targetsOn(all, 2031, '2030-05-31')).toHaveLength(1);
  });
  it('adds months without running over the end of one', () => {
    expect(plusMonths('2030-10-25', 6)).toBe('2031-04-25');
    expect(plusMonths('2030-01-31', 1)).toBe('2030-02-28');
    expect(plusMonths('2029-12-01', 1)).toBe('2030-01-01');
  });
});

describe('days', () => {
  const days = run('2030-01-01', 28, (i) => ({ 'food.netCarbs': i % 2 ? 90 : 30, 'food.kcal': i === 0 ? 600 : i === 1 ? 500 : 2000 }));
  const x = targetData(modelOf(days), '2030-01-28');
  const carbs = measureOf(x.measures, 'food.netCarbs');
  it('a thinly logged day is not sure, unless it was already missed', () => {
    const g = { measure: 'food.netCarbs', dir: 'under', value: 60 } as const;
    expect(markOf(x.model, carbs, g, '2030-01-01', x.today)).toBe('unsure');
    expect(markOf(x.model, carbs, g, '2030-01-02', x.today)).toBe('missed');
    expect(markOf(x.model, carbs, g, '2030-01-03', x.today)).toBe('met');
    expect(markOf(x.model, carbs, g, '2030-01-05', '2030-01-05')).toBe('unsure');
    expect(markOf(x.model, carbs, g, '2030-02-05', x.today)).toBe('none');
  });
  it('within a day a week is close, not missed', () => {
    const month = { from: '2030-01-01', to: '2030-01-31' };
    // 13 of 27 days: 3.4 a week.
    expect(judge(x, target({ days: 3 }), [], month)).toMatchObject({ status: 'met', figure: '3.4 days a week' });
    expect(judge(x, target({ days: 4 }), [], month).status).toBe('close');
    expect(judge(x, target({ days: 5 }), [], month).status).toBe('missed');
    expect(judge(x, target({ from: '2030-02-01' }), [], month).status).toBe('open');
  });
  it('sick days count neither way', () => {
    const sick = targetData(modelOf(days, { leftOut: new Map(Array.from({ length: 14 }, (_, i) => [addDays('2030-01-01', i), 'Sick'])) }), '2030-01-28');
    const v = judge(sick, target({ days: 4 }), [], { from: '2030-01-01', to: '2030-01-28' });
    // The good days among them still do.
    expect(v.figure).toBe('4.6 days a week');
    expect(v.note).toBe('8 sick or travel days left out');
  });
  it('steps up month by month', () => {
    const steps = stepUp(1.4, 4, '2030-01-01');
    expect(steps).toEqual([{ days: 2, from: '2030-01-01' }, { days: 3, from: '2030-02-01' }, { days: 4, from: '2030-03-01' }]);
    expect(stepUp(1.4, 4, '2030-01-12').map((s) => s.from)).toEqual(['2030-01-12', '2030-02-01', '2030-03-01']);
    const t = target({ days: 4, steps });
    expect([daysNeeded(t, '2029-12-31'), daysNeeded(t, '2030-02-10'), daysNeeded(t, '2030-09-01')]).toEqual([2, 3, 4]);
  });
  it('says what this week still needs', () => {
    // 2030-01-28 is a Monday; look on the Thursday before.
    const at = targetData(modelOf(days), '2030-01-24');
    const [w] = thisWeek(at, [target({ days: 4 })]);
    expect(w).toMatchObject({ met: 2, need: 4, left: 3, possible: true, text: '2 more needed, 3 days left' });
    expect(thisWeek(at, [target({ days: 1 })])[0].text).toBe('done, 2 of 1');
  });
  it('warns after three missed weeks', () => {
    expect(behindFor(x, [target({ days: 6 })])).toMatchObject([{ weeks: 3 }]);
    expect(behindFor(x, [target({ days: 4 })])).toEqual([]);
  });
});

describe('holding a level', () => {
  const t = target({ measure: 'weight', value: 90, kind: 'hold', months: 3 });
  const at = (kg: (i: number) => number, n: number, more: Partial<Target> = {}) => {
    const x = targetData(modelOf(run('2030-01-01', n, (i) => ({ weight: kg(i) }))), addDays('2030-01-01', n - 1));
    return holdFor(x, { ...t, ...more });
  };
  it('one heavy morning changes nothing', () => {
    expect(at((i) => (i === 20 ? 92 : 89), 31)).toMatchObject({ state: 'counting', since: '2030-01-01', counted: 30, total: 90, end: '2030-04-01', pauses: [] });
  });
  it('pauses while the average is over and keeps the days', () => {
    const h = at((i) => (i >= 20 && i < 28 ? 91 : 89), 41);
    expect(h.state).toBe('counting');
    expect(h.pauses.length).toBeGreaterThan(5);
    expect(h.counted).toBe(40 - h.pauses.length);
    expect(h.resets).toEqual([]);
  });
  it('starts again after two full weeks over', () => {
    const h = at((i) => (i >= 20 && i < 40 ? 92 : 89), 60);
    expect(h.resets).toHaveLength(1);
    expect(h.since! > '2030-02-05').toBe(true);
  });
  it('is done after the months, and keeps the start you gave', () => {
    expect(at(() => 89, 120)).toMatchObject({ state: 'done', end: '2030-04-01' });
    // The average was still over on the first days.
    expect(at((i) => (i < 4 ? 90.5 : 89), 31, { from: '2030-01-01' })).toMatchObject({ since: '2030-01-01', counted: 30 });
    expect(at((i) => (i < 4 ? 90.5 : 89), 31).since).not.toBe('2030-01-01');
  });
});

describe('steps on the way', () => {
  const steps = [target({ id: 'a', measure: 'weight', kind: 'once', value: 95, by: '2030-03-31', saved: '2030-01-01' }), target({ id: 'b', measure: 'weight', kind: 'once', value: 90, by: '2030-06-30', saved: '2030-01-01' })];
  const x = targetData(modelOf(run('2029-12-01', 90, (i) => ({ weight: 100 - Math.max(0, i - 31) * 0.05 })), { targets: steps }), '2030-02-28');
  const path = pathOf(x, steps, 'weight');
  it('draws the path through each step', () => {
    expect(path.map((p) => p.date)).toEqual(['2030-01-01', '2030-03-31', '2030-06-30']);
    expect(pathAt(path, '2030-03-31')).toBe(95);
    expect(pathReaches(path, 92.5, 'under')! > '2030-04-30').toBe(true);
    expect(pathReaches(path, 80, 'under')).toBeNull();
  });
  it('judges only the next step against the path', () => {
    const feb = { from: '2030-02-01', to: '2030-02-28' };
    expect(judge(x, steps[0], steps, feb)).toMatchObject({ status: 'close', note: 'Behind the path, 96.7 kg by then' });
    expect(judge(x, steps[1], steps, feb).status).toBe('open');
  });
  it('checks the pace, the order and the date', () => {
    const say = (t: Target, others: Target[]) => checksFor(x, t, others).map((c) => c.title);
    expect(say({ ...steps[0], by: '2030-03-10' }, [])).toContain('Too fast');
    expect(say({ ...steps[0], by: '2030-09-30' }, [])).toContain('The pace is realistic');
    expect(say({ ...steps[1], value: 96 }, [steps[0]])).toContain('The steps are out of order');
    expect(say({ ...steps[1], by: '2030-03-31' }, [steps[0]])).toContain('Two steps on the same date');
    expect(say({ ...steps[0], value: 50, by: '2032-03-31' }, [])).toContain('Below a healthy weight');
    expect(say(target({ measure: 'weight', kind: 'hold', value: 95 }), steps)).toEqual(['It fits your steps']);
  });
  it('says so when weight climbs, and offers a hold after a step', () => {
    const up = targetData(modelOf(run('2030-01-01', 60, (i) => ({ weight: 97 + i * 0.05 })), { targets: steps }), '2030-03-01');
    expect(problemsFor(up, steps).map((p) => p.key)).toContain('rising');
    const got = targetData(modelOf(run('2030-01-01', 60, (i) => ({ weight: i < 30 ? 97 - i * 0.1 : 94 + (i - 30) * 0.06 })), { targets: steps }), '2030-03-01');
    expect(problemsFor(got, steps).map((p) => p.key)).toEqual(expect.arrayContaining(['regain', 'offer']));
  });
});

describe('habits against each other', () => {
  it('sleep and bedtime have to fit', () => {
    const nights = Array.from({ length: 30 }, () => ({ up: 45000 + 7 / 24 }));
    const x = targetData(modelOf(run('2030-01-01', 30, () => ({ 'oura.bedEve': 700, 'oura.sleepHours': 6.5 })), { nights, oura: { days: nights.map(() => ({ inBedMin: 460, sleepMin: 400 })) } }), '2030-01-30');
    const bed = target({ id: 'b', measure: 'oura.bedEve', value: 720, days: 5 });
    const sleep = target({ id: 's', measure: 'oura.sleepHours', dir: 'over', value: 7, days: 5 });
    // Up at 7, 7 hours asleep and an hour awake: in bed by 11.
    expect(checksFor(x, bed, [sleep]).find((c) => c.tone === 'bad')?.text).toContain('in bed by 11 pm');
    expect(checksFor(x, { ...bed, value: 660 }, [sleep]).some((c) => c.tone === 'bad')).toBe(false);
  });
  it('a big jump offers to step up', () => {
    const x = targetData(modelOf(run('2030-01-01', 28, (i) => ({ 'food.netCarbs': i % 7 ? 90 : 30, 'food.kcal': 2000 }))), '2030-01-28');
    const jump = checksFor(x, target({ days: 5 }), []).find((c) => c.fix);
    expect(jump?.fix?.change.steps?.map((s) => s.days)).toEqual([2, 3, 4, 5]);
    expect(suggestNext(x, target({ days: 5 }))).toEqual({ days: 1 });
  });
});

describe('rewards in words', () => {
  const list = targetMeasures(modelOf([]));
  const back = (g: Goal) => readGoal(list, rewardText(list, g));
  it('reads what is in the sheet', () => {
    expect(readGoal(list, '<92.5kg')).toMatchObject({ measure: 'weight', dir: 'under', value: 92.5, kind: 'once' });
    expect(readGoal(list, 'Maintain <90 kg for 6 months')).toMatchObject({ measure: 'weight', value: 90, kind: 'hold', months: 6 });
    expect(readGoal(list, '<25% BF')).toMatchObject({ measure: 'bodyFat', value: 25 });
    expect(readGoal(list, '20 pushups')).toMatchObject({ measure: 'ex:pushups', dir: 'over', value: 20 });
    expect(readGoal(list, '40 Books Read')).toMatchObject({ measure: 'own:Books Read', value: 40 });
    expect(readGoal(list, '300 Days of Pushups and Situps')).toBeNull();
    expect(readGoal(list, '15 years at the same job')).toBeNull();
  });
  it('reads back its own words for every measure and kind', () => {
    for (const m of list) for (const kind of ['days', 'avg', 'once', 'hold'] as const) {
      const g: Goal = { measure: m.key, dir: m.dir, value: m.start, kind, days: 5, months: 2 };
      const r = back(g);
      expect(r, rewardText(list, g)).toMatchObject({ measure: m.key, dir: m.dir, kind });
      expect(r!.value).toBeCloseTo(m.start, 2);
      if (kind !== 'once') expect(r!.months).toBe(2);
    }
    expect(goalText(measureOf(list, 'oura.bedEve'), { measure: 'oura.bedEve', dir: 'under', value: 645, kind: 'days', days: 5, months: 6 })).toBe('In bed by 10:45 pm, 5 nights a week');
  });
});

describe('the Reward Centre tab', () => {
  const head = ['', ...REWARD_COLUMNS];
  const rows = [[], ['', 'Rewards - 2030'], head, [], [], [], ['', 'Rewards - 2029'], head, ['', 'Lamp', '$1,050', '<90kg', '89.5', isoToSerial('2029-05-01')], ['', '', '', '20 situps'], []];
  it('reads every year, lines without an item too', () => {
    expect(parseRewards(rows)).toMatchObject([{ year: 2029, item: 'Lamp', cost: 1050, check: '89.5', date: '2029-05-01', row: 9 }, { year: 2029, item: '', achievement: '20 situps', row: 10 }]);
  });
  const next = { year: 2030, item: 'Kite', cost: 80, achievement: '<85kg', check: '', date: null, details: '', more: '' };
  const cell = (ws: ReturnType<typeof planRewards>, column: number) => ws.find((w) => w.column === column);
  it('puts a new one in the first empty row of its year', () => {
    expect(cell(planRewards(rows, [{ now: next }]), 1)).toEqual({ row: 4, column: 1, values: ['Kite'] });
    expect(planRewards(rows, [{ now: next }, { now: { ...next, item: 'Rope' } }]).filter((w) => w.column === 1).map((w) => w.row)).toEqual([4, 5]);
    // The empty row before the next year stays empty.
    expect(() => planRewards(rows, [{ now: next }, { now: next }, { now: next }])).toThrow(/full/);
  });
  it('makes a block for a new year below the rest', () => {
    const ws = planRewards(rows, [{ now: { ...next, year: 2031 } }]);
    expect(ws.slice(0, 2)).toEqual([{ row: 12, column: 1, values: ['Rewards - 2031'] }, { row: 13, column: 1, values: [...REWARD_COLUMNS] }]);
    expect(ws[2]).toEqual({ row: 14, column: 1, values: ['Kite'] });
  });
  it('finds a reward again after rows moved, and stops when it is gone', () => {
    const [lamp] = parseRewards(rows);
    const moved = [[], ...rows];
    expect(cell(planRewards(moved, [{ was: lamp, now: { ...lamp, cost: 900 } }]), 2)).toEqual({ row: 10, column: 2, values: [900] });
    expect(planRewards(rows, [{ was: lamp }]).every((w) => w.row === 9 && w.values[0] === '')).toBe(true);
    expect(() => planRewards(rows, [{ was: { ...lamp, item: 'Gone' } }])).toThrow(/Refresh/);
  });
});

describe('what earns a reward', () => {
  const steps = [target({ id: 'a', measure: 'weight', kind: 'once', value: 95, by: '2030-03-31', saved: '2030-01-01' })];
  const reward = (achievement: string) => ({ year: 2030, item: achievement, cost: null, achievement, check: '', date: null, details: '', more: '', row: 1 });
  it('goes by the target, the path and the count', () => {
    const x = targetData(modelOf(run('2030-01-01', 60, (i) => ({ weight: 100 - i * 0.05, 'food.netCarbs': 30, 'food.kcal': 2000 })), { targets: steps }), '2030-03-01');
    const books = target({ id: 'k', measure: 'own:Books', kind: 'once', dir: 'over', value: 2, done: ['2030-01-09', '2030-02-02'] });
    const [now, step, far, kept, own, words] = rewardStates(x, ['<98kg', '<95kg', '<80kg', 'Net carbs under 60 g, 4 days a week, kept for 2 months', '2 Books', '15 years at work'].map(reward), [...steps, books]);
    expect(now.earnedOn).toBe('2030-02-14');
    expect(step).toMatchObject({ target: { id: 'a' }, earnedOn: null, eta: '2030-03-31' });
    expect(far).toMatchObject({ target: null, eta: null });
    expect(kept.earnedOn).toBe('2030-02-28');
    expect(own.earnedOn).toBe('2030-02-02');
    expect(words.goal).toBeNull();
  });
});

describe('looking back', () => {
  it('judges each month by the targets as they were then', () => {
    const all = [target({ days: 3, saved: '2030-01-01' }), target({ days: 6, saved: '2030-02-05' })];
    const x = targetData(modelOf(run('2030-01-01', 70, (i) => ({ 'food.netCarbs': i % 2 ? 90 : 30, 'food.kcal': 2000 })), { targets: all }), '2030-03-11');
    const [r] = yearView(x, 2030);
    expect(r.months.slice(0, 4).map((m) => m?.status)).toEqual(['met', 'missed', 'missed', undefined]);
    expect(changesIn(x, all, 't1', '2030-02-01', '2030-02-28')).toMatchObject([{ saved: '2030-02-05', text: expect.stringContaining('6 days a week') }]);
    expect(currentTargets(x.model, 2030, x.today)).toHaveLength(1);
  });
});

describe('a new scale', () => {
  it('takes its difference off once there are five mornings on both', () => {
    const raw = { scale_new_from: '2030-01-05', scale_both: '2030-01-01 90 90.4 25 27; 2030-01-02 90 90.4 25 27; 2030-01-03 90 90.4 25 27; 2030-01-04 90 90.4 25 27; 2030-01-05 90 90.4 25 27' };
    const model = modelOf(run('2030-01-01', 8, () => ({ weight: 90, bodyFat: 0.27 })), { settings: { raw } });
    expect(valueOn(model, 'bodyFat', '2030-01-04')).toBe(27);
    expect(valueOn(model, 'bodyFat', '2030-01-06')).toBe(25);
    expect(valueOn(model, 'weight', '2030-01-06')).toBeCloseTo(89.6);
  });
});
