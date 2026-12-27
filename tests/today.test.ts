// Made-up sample data only. Never put real values here.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, isoToSerial } from '../src/data/dates';
import { buildModel, buildSupps, type Model } from '../src/data/store';
import type { CheckIn } from '../src/data/checkins';
import type { SuppSetting, SuppTake } from '../src/data/supplements';
import { headsUp } from '../src/calc/today';
import { suppUsualTime, takenTimes, todayList, type ListRow, type TodayList } from '../src/calc/todayList';
import { clock, learnUsual, minutesOf, usualText } from '../src/calc/usual';
import { withAnswers } from '../src/calc/checkin';
import { buildStatus } from '../src/calc/status';
import type { TestDef } from '../src/data/tests';
import { HEADER_ROWS, dataRow } from './fixtures';

const START = '2030-01-01'; // a Tuesday
const at = (h: number, m = 0) => h * 60 + m;

function model(days = 10, missing = (i: number) => i >= 3 && i <= 5): Model {
  const rows = [];
  for (let i = 0; i < days; i++) rows.push(dataRow(addDays(START, i), { kg: missing(i) ? undefined : 100 - i * 0.1 }));
  return buildModel({
    loadedAt: 0, header: HEADER_ROWS, tracking: [...HEADER_ROWS, ...rows], trackingFirstRow: 1,
    settingsRows: [], testsRows: [], tabs: ['Tracking', 'Settings', 'Tests'],
  });
}

const all = (l: TodayList) => [...l.now, ...l.entered, ...l.later, ...l.some];
const keys = (rows: ListRow[]) => rows.map((r) => r.key);
const names = (r?: ListRow) => r?.items.map((i) => i.name) ?? [];
const row = (rows: ListRow[], key: string) => rows.find((r) => r.key === key);

describe('learning when things are usually entered', () => {
  const today = addDays(START, 28);
  const times = (list: string[]) => list.map((time, i) => ({ date: addDays(START, i), time }));

  it('reads clock times and the day fractions a sheet can hold', () => {
    expect([minutesOf('9:05'), minutesOf('21:30'), minutesOf('0.5'), minutesOf(''), minutesOf(undefined), minutesOf('soon')]).toEqual([545, 1290, 720, null, null, null]);
  });

  it('uses the fixed time until there are five days to go by', () => {
    expect(learnUsual(times(['12:00', '12:10', '12:20', '12:30']), today, 60)).toEqual({ from: 60, to: 60, learned: false });
    expect(learnUsual(times(['12:00', '12:10', '12:20', '12:30', '12:40']), today, 60)).toEqual({ from: 720, to: 780, typical: 740, learned: true });
  });

  it('leaves out a stray early or late day, and counts the first time each day', () => {
    const t = times(['05:00', ...Array(18).fill('09:10'), '23:00']);
    expect(learnUsual([...t, { date: addDays(START, 3), time: '18:00' }], today, 0)).toEqual({ from: 540, to: 570, typical: 550, learned: true });
  });

  it('counts just after midnight as late the evening before, and ignores today and older days', () => {
    expect(learnUsual(times(Array(10).fill('00:20')), today, 0)).toEqual({ from: 1320, to: 1470, typical: 1435, learned: true });
    expect(learnUsual([{ date: today, time: '03:00' }, ...Array.from({ length: 9 }, (_, i) => ({ date: addDays(START, -1 - i), time: '03:00' }))], today, 7).learned).toBe(false);
  });

  it('says it in plain words', () => {
    expect([clock(0), clock(720), clock(510), clock(1470)]).toEqual(['midnight', '12 pm', '8:30 am', '12:30 am']);
    expect(usualText({ from: 540, to: 900, learned: true })).toBe('any time from 9 am to 3 pm');
    expect(usualText({ from: 360, to: 480, learned: true })).toBe('usually 6 am to 8 am');
    expect(usualText({ from: 540, to: 570, learned: true })).toBe('usually about 9 am');
    expect(usualText({ from: 540, to: 540, learned: false })).toBe('');
  });
});

describe('Today: one To do list', () => {
  it("shows today's weight once it's in, and asks for it until then", () => {
    const m = model();
    const done = row(todayList(m, addDays(START, 9), at(8)).entered, 'measures')!;
    expect(done.items.find((i) => i.name === 'Weight')?.value).toBe('99.1 kg');
    const open = row(todayList(m, addDays(START, 5), at(8)).now, 'measures')!;
    expect(open.items.find((i) => i.name === 'Weight')?.value).toBeNull();
    // Saved a moment ago, before the fresh copy of the sheet is in.
    const held = todayList(m, addDays(START, 5), at(8), { weight: 98.76 });
    expect(row(held.entered, 'measures')?.items[0].value).toBe('98.8 kg');
    expect(held.toEnter).toBe(todayList(m, addDays(START, 5), at(8)).toEnter - 1);
  });

  it('asks for body fat and the rest next to the weight, until all of them are in', () => {
    const heads = [['', 'Measures', '', '', ''], ['Date', 'Weight (Kg)', 'BF%', 'Muscle (kg)', 'Water']];
    const end = addDays(START, 9);
    const list = (last: unknown[], saved = {}) => {
      const rows = Array.from({ length: 10 }, (_, i) => [isoToSerial(addDays(START, i)), ...(i < 9 ? [80, 0.251, 57, ''] : last)]);
      const m = buildModel({ loadedAt: 0, header: heads, tracking: [...heads, ...rows], trackingFirstRow: 1, settingsRows: [], testsRows: [], tabs: ['Tracking'] });
      const l = todayList(m, end, at(8), saved);
      const r = row(l.now, 'measures') ?? row(l.entered, 'measures')!;
      return { l, item: r.items.find((i) => i.id === 'scale')!, names: names(r) };
    };
    const none = list([80, '', '', '']);
    expect(none.names.slice(0, 2)).toEqual(['Weight', 'Body fat and the rest']);
    expect([none.item.value, none.item.hint, none.item.bucket]).toEqual([null, undefined, 'now']);
    expect(list([80, '', 57.2, '']).item.hint).toBe('1 of 2');
    // Water is never filled in, so it isn't missed.
    const all = list([80, 0.249, 57.2, '']);
    expect([all.item.value, all.l.toEnter]).toEqual(['24.9%', none.l.toEnter - 1]);
    // Typed a moment ago.
    expect(list([80, '', 57.2, ''], { 'scale:bodyFat': 0.248 }).item.value).toBe('24.8%');
  });

  it('shows each thing once: no weigh-in row from the Status list as well', () => {
    const l = todayList(model(), addDays(START, 5), at(8));
    expect(keys(all(l))).not.toContain('status-weight');
    const ids = all(l).flatMap((r) => r.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(l.now[0].key).toBe('checkin-morning');
  });

  it('keeps tests and retests off the To do list (daily data collection only)', () => {
    const m = model();
    const today = addDays(START, 9);
    const base: TestDef = { id: 'T1', name: 'Sample test', category: 'Fitness', kind: 'compare', status: 'Running', round: 1, testSource: 'x', testRule: '', testValue: '', compare: '', outcome: 'y', readWhen: '', better: '', daysEachSide: 7, notes: '', retestAfterDays: 0, row: 2 };
    m.tests.push(
      { ...base, start: addDays(START, 0), end: addDays(START, 7) },
      { ...base, id: 'T2', name: 'Old test', status: 'Done', start: '2029-10-01', end: '2029-11-01', retestAfterDays: 30 },
    );
    const status = buildStatus(m, today).updates.map((u) => u.key);
    expect(status).toContain('test-T1');
    expect(status).toContain('retest-T2');
    expect(keys(all(todayList(m, today, at(8)))).some((k) => /^status-(re)?test-/.test(k))).toBe(false);
  });

  it('adds going to bed in the evening without counting it', () => {
    const m = model();
    const l = todayList(m, addDays(START, 9), at(20));
    expect(keys(all(todayList(m, addDays(START, 9), at(8))))).not.toContain('bed');
    expect(keys(l.now)).toContain('bed');
    expect(l.toEnter).toBe(l.now.flatMap((r) => r.items).filter((i) => i.value == null && !i.optional).length);
  });

  it('adds the Sunday review row on Sunday and Monday only', () => {
    const has = (d: string) => keys(all(todayList(model(), d, at(9)))).includes('review');
    expect([has('2030-01-06'), has('2030-01-07'), has('2030-01-08')]).toEqual([true, true, false]);
  });

  it('heads-up only lists things that need a look (here: the sample sheet is missing columns)', () => {
    const h = headsUp(model(), addDays(START, 9));
    expect(h.map((x) => x.key)).toEqual(['columns']);
    expect(h[0].text).toMatch(/couldn't be matched/);
  });
});

describe('Today: check-in questions', () => {
  const today = addDays(START, 20);
  const past = (o: Partial<CheckIn>, n = 20): CheckIn[] => Array.from({ length: n }, (_, i) => ({ date: addDays(START, i), time: '', values: {}, tags: [], note: '', row: i + 2, ...o }));

  it('asks each part from its fixed hour until your own times are known', () => {
    const l = todayList(model(), addDays(START, 9), at(8));
    expect(keys(l.now)).toContain('checkin-morning');
    expect(l.later.filter((r) => r.part).map((r) => [r.key, r.note])).toEqual([['checkin-mid_morning', 'from 9 am'], ['checkin-midday', 'from 11 am'], ['checkin-evening', 'from 5 pm']]);
    expect(todayList(model(), addDays(START, 9), at(19)).later.filter((r) => r.part)).toEqual([]);
  });

  it('then asks around when you usually answer, latest first at night', () => {
    const m = model(21);
    m.checkins = past({ values: { stool_midday: 4, energy_evening: 3 }, midTime: '14:10', eveTime: '0.9' });
    expect(row(todayList(m, today, at(12)).later, 'checkin-midday')?.note).toBe('usually about 2 pm');
    expect(keys(todayList(m, today, at(14)).now)).toContain('checkin-midday');
    expect(keys(todayList(m, today, at(18)).now)).not.toContain('checkin-evening');
    expect(todayList(m, today, at(21, 30)).now[0].key).toBe('checkin-evening');
  });

  it('shows what is answered next to what is not, and moves the row down once it is all in', () => {
    const m = model(21);
    m.checkins = [{ date: today, time: '07:00', values: { mood: 4 }, tags: [], note: '', row: 2 }];
    const r = row(todayList(m, today, at(8)).now, 'checkin-morning')!;
    expect(r.items.map((i) => [i.name, i.value])).toEqual([['Mood', '4'], ['Sleep felt', null], ['Night water', null]]);
    expect(r.note).toBe('1 of 3 entered');
    m.checkins[0].values.sleep_felt = 3;
    m.checkins[0].values.night_water = 2;
    expect(row(todayList(m, today, at(8)).entered, 'checkin-morning')!.items.map((i) => i.value)).toEqual(['4', '3', 'a glass']);
    const l = todayList(m, today, at(8));
    expect(keys(l.now)).not.toContain('checkin-morning');
    expect(keys(l.entered)).toContain('checkin-morning');
  });

  it('never counts day tags or the note as missing', () => {
    const l = todayList(model(21), today, at(19));
    const r = row(l.now, 'checkin-evening')!;
    expect(r.items.filter((i) => i.optional).map((i) => i.name)).toEqual(['Day tags', 'Note']);
    expect(l.toEnter).toBe(l.now.flatMap((x) => x.items).filter((i) => i.value == null && !i.optional).length);
  });

  it('one new answer leaves the rest of the day alone', () => {
    const had: CheckIn = { date: today, time: '07:00', mmTime: '10:00', values: { mood: 4, allergy_mid_morning: 2 }, tags: ['Travel'], symptoms: ['Sneezing'], note: 'made up', row: 5 };
    expect(withAnswers(had, today, 'evening', { values: { allergy: 0 } }, '21:15')).toEqual({
      date: today, time: '07:00', mmTime: '10:00', eveTime: '21:15', values: { mood: 4, allergy_mid_morning: 2, allergy_evening: 0 }, tags: ['Travel'], symptoms: ['Sneezing'], note: 'made up',
    });
    const cleared = withAnswers(had, today, 'mid_morning', { values: { allergy: undefined } }, '11:00');
    expect([cleared.values, cleared.mmTime, cleared.symptoms]).toEqual([{ mood: 4 }, '10:00', []]);
  });
});

describe('Today: supplements', () => {
  const today = addDays(START, 28);
  // Days taken stop at the real today, so the clock goes to the sample day.
  beforeAll(() => { vi.useFakeTimers({ now: new Date(`${today}T12:00:00`) }); });
  afterAll(() => { vi.useRealTimers(); });
  const setting = (name: string, o: Partial<SuppSetting> = {}): SuppSetting => ({ name, status: 'taking', usual: 1, unit: 'tablet', pill: null, howOften: 'Daily', timing: 'AM', changedOn: null, note: '', row: 2, ...o });
  const take = (date: string, time: string, name: string, slot = 'Morning'): SuppTake => ({ date, time, name, amount: 1, unit: 'tablet', pills: null, slot, vsPlan: '', source: 'App', note: '', row: 2 });
  function supps(list: SuppSetting[], log: SuppTake[]): Model {
    const m = model(29, () => false);
    return { ...m, supps: buildSupps(m, list, log, []) };
  }
  const daily = (name: string, time: string, every = 1, slot = 'Morning') => Array.from({ length: 28 }, (_, i) => i).filter((i) => i % every === 0).map((i) => take(addDays(START, i), time, name, slot));

  it('asks when you usually take it, whatever its time of day on the plan', () => {
    const m = supps([setting('Alpha'), setting('Beta')], [...daily('Alpha', '13:05'), ...daily('Beta', '08:10')]);
    const l = todayList(m, today, at(9));
    expect(names(row(l.now, 'supps'))).toEqual(['Beta']);
    expect(names(row(l.later, 'supps'))).toEqual(['Alpha']);
    expect(row(l.later, 'supps')?.note).toBe('usually about 1 pm');
  });

  it('folds away what you take on less than half the days, and shows it once taken', () => {
    const list = [setting('Alpha'), setting('Beta')];
    const log = [...daily('Alpha', '08:00'), ...daily('Beta', '08:00', 3)];
    const l = todayList(supps(list, log), today, at(9));
    expect([names(row(l.now, 'supps')), names(row(l.some, 'supps'))]).toEqual([['Alpha'], ['Beta']]);
    const after = todayList(supps(list, [...log, take(today, '08:30', 'Beta')]), today, at(9));
    expect(row(after.now, 'supps')?.items.map((i) => [i.name, i.value])).toEqual([['Alpha', null], ['Beta', '8:30 am']]);
    expect(row(after.some, 'supps')).toBeUndefined();
  });

  it('keeps one that is only due every three days, or just started, on the list', () => {
    const m = supps([setting('Alpha', { howOften: 'Every 3 days' }), setting('Gamma', { changedOn: addDays(today, -2) })], daily('Alpha', '08:00', 3).slice(0, -1));
    expect(names(row(todayList(m, today, at(12)).now, 'supps'))).toEqual(['Alpha', 'Gamma']);
  });

  it('asks for an as-needed one you take most days, and shows every time it was taken', () => {
    const list = [setting('Delta', { status: 'needed' }), setting('Omega', { status: 'needed' }), setting('Never', { status: 'needed' })];
    const log = [...daily('Delta', '09:00', 1, 'Any time'), ...daily('Omega', '09:00', 7, 'Any time')];
    const l = todayList(supps(list, log), today, at(10));
    expect([names(row(l.now, 'supps')), names(row(l.some, 'supps'))]).toEqual([['Delta'], ['Omega']]);
    const twice = todayList(supps(list, [...log, take(today, '12:17', 'Delta', 'Any time'), take(today, '17:22', 'Delta', 'Any time')]), today, at(18));
    expect(row(twice.entered, 'supps')?.items[0].value).toBe('12:17 pm, 5:22 pm');
  });

  it('asks morning and bed doses of the same supplement separately', () => {
    const m = supps([setting('Alpha', { timing: 'AM, Bed' })], [take(today, '08:00', 'Alpha')]);
    const l = todayList(m, today, at(9));
    expect(row(l.entered, 'supps')?.items.map((i) => [i.name, i.value])).toEqual([['Alpha (morning)', '8 am']]);
    expect(names(row(l.later, 'supps'))).toEqual(['Alpha (bed)']);
  });

  it('looking back, asks for everything at once and offers the usual time', () => {
    const list = [setting('Alpha'), setting('Beta', { timing: 'Bed' }), setting('Rare')];
    const day = addDays(today, -1);
    const log = [...daily('Alpha', '13:05'), ...daily('Beta', '21:40', 1, 'Bed'), ...daily('Rare', '08:00', 3)].filter((t) => t.date !== day);
    const l = todayList(supps(list, log), day, at(24), {}, true);
    const r = row(l.now, 'supps')!;
    expect([names(r), names(row(l.some, 'supps')), l.later]).toEqual([['Alpha', 'Beta'], ['Rare'], []]);
    expect(r.items.map((i) => i.usual.typical)).toEqual([at(13, 5), at(21, 40)]);
    expect(r.note).toBe('');
  });

  it('for an earlier day on Supplements: the usual time by slot, and the times already logged', () => {
    const day = addDays(today, -1);
    const m = supps([setting('Alpha', { timing: 'AM, Bed' }), setting('Beta', { timing: 'Bed' })], [...daily('Alpha', '09:10'), ...daily('Alpha', '22:05', 1, 'Bed'), take(day, '11:30', 'Alpha')]);
    const [alpha, beta] = ['alpha', 'beta'].map((k) => m.supps.items.find((i) => i.key === k)!);
    expect([suppUsualTime(m, alpha, 'am', day), suppUsualTime(m, alpha, 'bed', day), suppUsualTime(m, beta, 'bed', day)]).toEqual(['09:10', '22:05', '21:30']);
    expect(takenTimes(m.supps.log, alpha, 'bed', day)).toBe('10:05 pm');
    expect(takenTimes(m.supps.log, alpha, 'am', day)).toBe('9:10 am, 11:30 am');
    expect(takenTimes(m.supps.log, beta, 'bed', day)).toBe('');
  });
});

describe('Today: an earlier day', () => {
  const day = addDays(START, 19);
  const answers = (i: number) => ({ mood: 3, sleep_felt: 4, ...(i % 5 ? {} : { libido_evening: 2 }), energy_evening: 3 });
  const m = () => {
    const x = model(21, () => false);
    x.checkins = Array.from({ length: 19 }, (_, i) => ({ date: addDays(START, i), time: '07:00', eveTime: '21:00', values: answers(i), tags: [], note: '', row: i + 2 }));
    return x;
  };

  it('counts only what you usually answer, and folds the questions you mostly skip', () => {
    const l = todayList(m(), day, at(24), {}, true);
    expect(names(row(l.now, 'checkin-evening')).filter((n) => n !== 'Day tags' && n !== 'Note')).toEqual(['Energy']);
    expect(names(row(l.some, 'checkin-evening'))).toContain('Libido');
    expect(l.toEnter).toBe(3);
  });

  it('leaves out what is only about now: bed, the review and late feeds', () => {
    const ks = keys(all(todayList(m(), day, at(24), {}, true)));
    expect(ks.filter((k) => k === 'bed' || k === 'review' || k.startsWith('status-'))).toEqual([]);
  });

  it('keeps no time for an answer added afterwards, so no wrong time is learned', () => {
    const c = withAnswers(undefined, day, 'evening', { values: { energy: 4 } }, '');
    expect(c).toEqual({ date: day, time: '', values: { energy_evening: 4 }, tags: [], symptoms: [], note: '' });
  });
});
