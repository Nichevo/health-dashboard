import { addDays, formatShort, todayIso, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import type { TestDef } from '../data/tests';
import { GLUCOSE_OUTCOMES, OUTCOMES, compareDates, compareFilter, evaluate, matches } from './testEngine';
import { RECOVERY, evaluateAlert, evaluateEvent } from './testKinds';
import { difference, type Read } from './food';

// Plain-words answers for every test, and what else moved on test days.

export type Tone = 'clear' | 'lean' | 'none' | 'early' | 'watch' | 'info';

export const TONE_TAG: Record<Tone, string> = {
  clear: 'Best choice',
  lean: 'Leaning',
  none: 'No clear best',
  early: 'Too early to say',
  watch: 'Watch',
  info: 'Status',
};

export interface Answer {
  tone: Tone;
  tag: string;
  title: string;
  /** May hold <b>…</b> around numbers; render with AnswerText, never as HTML. */
  line: string;
  sub?: string;
  /** One line for the list card. */
  short: string;
}

const f = (n: number | null | undefined, dp = 1) => (n == null ? '–' : (Math.round(n * 10 ** dp) / 10 ** dp).toLocaleString('en-NZ', { minimumFractionDigits: 0, maximumFractionDigits: dp }));
const sg = (n: number | null | undefined, dp = 1) => (n == null ? '–' : `${n > 0 ? '+' : n < 0 ? '−' : '±'}${f(Math.abs(n), dp)}`);
const dpFor = (xs: (number | null)[]) => (xs.some((x) => x != null && Math.abs(x) >= 100) ? 0 : 1);
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The test and comparison days a compare test uses, by the same rules as evaluate(). */
export function splitDays(t: Pick<TestDef, 'testSource' | 'testRule' | 'testValue' | 'start' | 'end'> & { compare?: string }, byDate: Map<IsoDate, DayRow>, today = todayIso()) {
  const test: IsoDate[] = [];
  const comp: IsoDate[] = [];
  if (!t.start || t.start > today) return { test, comp };
  const end = t.end && t.end < today ? t.end : today;
  const limit = compareFilter(t.compare ?? '');
  const range = compareDates(t.compare ?? '');
  for (let d = t.start; d <= end; d = addDays(d, 1)) {
    const m = matches(byDate.get(d), t.testSource, t.testRule, t.testValue);
    if (m == null) continue;
    if (limit && matches(byDate.get(d), t.testSource, limit.rule, limit.value) !== true) continue;
    if (!m && range && (d < range.from || d > range.to)) continue;
    (m ? test : comp).push(d);
  }
  return { test, comp };
}

export interface Effect {
  id: string;
  label: string;
  unit: string;
  test: number | null;
  other: number | null;
  gap: number | null;
  read: Read;
  /** better / worse for you, by the outcome's direction; null when there's no real difference. */
  verdict: 'better' | 'worse' | null;
  main: boolean;
  n: [number, number];
}

/** Every outcome the app knows, test days vs the other days. Main outcome first, then the clearest. */
export function otherEffects(t: TestDef, byDate: Map<IsoDate, DayRow>, today = todayIso()): Effect[] {
  const { test, comp } = splitDays(t, byDate, today);
  const out: Effect[] = [];
  const glucoseTest = GLUCOSE_OUTCOMES.has(t.outcome);
  for (const o of OUTCOMES) {
    if (GLUCOSE_OUTCOMES.has(o.id) && !glucoseTest && o.id !== t.outcome) continue;
    const a = test.map((d) => o.value(byDate, d)).filter((v): v is number => v != null);
    const b = comp.map((d) => o.value(byDate, d)).filter((v): v is number => v != null);
    if (a.length < 3 || b.length < 3) continue;
    const r = difference(a, b, 5);
    const want = o.id === t.outcome && t.better ? t.better : o.better;
    const sure = r.read === 'clear' || r.read === 'leaning';
    out.push({
      id: o.id,
      label: o.label,
      unit: o.unit ?? '',
      test: r.a,
      other: r.b,
      gap: r.diff,
      read: r.read,
      verdict: sure && r.diff ? ((r.diff > 0) === (want === 'higher') ? 'better' : 'worse') : null,
      main: o.id === t.outcome,
      n: r.n,
    });
  }
  const rank = (e: Effect) => (e.main ? 0 : e.read === 'clear' ? 1 : e.read === 'leaning' ? 2 : e.read === 'none' ? 3 : 4);
  return out.sort((x, y) => rank(x) - rank(y));
}

function compareAnswer(t: TestDef, byDate: Map<IsoDate, DayRow>, today: IsoDate): Answer {
  const r = evaluate(t, byDate, today);
  const o = OUTCOMES.find((x) => x.id === t.outcome);
  const label = o?.label ?? t.outcome;
  const unit = o?.unit ? ` ${o.unit}` : '';
  const dp = dpFor([r.testMean, r.compMean]);
  const nums = `${label} <b>${f(r.testMean, dp)}${unit}</b> on test days vs <b>${f(r.compMean, dp)}${unit}</b> on other days, ${sg(r.gap, dp)}.`;
  const days = `${r.test.length} vs ${r.comparison.length} days`;
  const z = r.z != null ? `${f(Math.abs(r.z), 1)}×` : '';
  const shortGap = `${lc(label)} ${sg(r.gap, dp)}`;
  if (r.verdict === 'not_started') {
    const starts = t.start && t.start > today;
    return { tone: 'info', tag: starts ? 'Planned' : 'Waiting', title: starts ? `Starts ${formatShort(t.start!)}` : 'No days to read yet', line: starts ? 'Nothing to read until it starts.' : 'No days in the period have both the test value and the outcome yet.', short: starts ? 'Not started' : 'No days yet' };
  }
  if (r.small && (r.verdict === 'leaning' || r.verdict === 'none')) {
    const few = `${plural(r.test.length, 'test day')} vs ${plural(r.comparison.length, 'other day')}`;
    if (r.verdict === 'none') return { tone: 'none', tag: TONE_TAG.none, title: 'Either is fine', line: nums, sub: `The days overlap, so no clear difference from ${few}.`, short: `Either is fine · ${lc(label)} about the same` };
    const forTest = r.better === 'test';
    return { tone: 'lean', tag: TONE_TAG.lean, title: `Probably: ${forTest ? lc(t.name) : `not ${lc(t.name)}`}`, line: nums, sub: `Every ${forTest ? 'test' : 'other'} day did better than every ${forTest ? 'other' : 'test'} day, but that's from only ${few}. Repeat it to be sure.`, short: `Probably ${forTest ? 'yes' : 'not'} · ${shortGap}` };
  }
  if (r.verdict === 'collecting' || r.verdict === 'early') {
    const need = t.daysEachSide || 7;
    const early = r.verdict === 'early' ? `Early read: ${nums}` : 'Fewer than 3 days on one side so far.';
    return { tone: 'early', tag: TONE_TAG.early, title: t.name, line: early, sub: `${Math.min(r.test.length, need)} of ${need} test days and ${Math.min(r.comparison.length, need)} of ${need} other days.`, short: r.verdict === 'early' ? `Early read: ${shortGap}` : 'Collecting days' };
  }
  if (r.verdict === 'none') {
    return { tone: 'none', tag: TONE_TAG.none, title: 'Either is fine', line: nums, sub: `No clear difference after ${days}. Pick whichever is easier.`, short: `Either is fine · ${lc(label)} about the same` };
  }
  const forTest = r.better === 'test';
  const choice = forTest ? t.name : `Not this: ${lc(t.name)}`;
  if (r.verdict === 'clear') {
    return { tone: 'clear', tag: TONE_TAG.clear, title: choice, line: nums, sub: `Clear: the gap is ${z} its uncertainty, from ${days}.${t.retestAfterDays ? ` Re-check in ${t.retestAfterDays} days.` : ''}`, short: `${forTest ? 'Best' : 'Better without it'} · ${shortGap}` };
  }
  return { tone: 'lean', tag: TONE_TAG.lean, title: `Probably: ${forTest ? lc(t.name) : `not ${lc(t.name)}`}`, line: nums, sub: `Leaning: the gap is ${z} its uncertainty, from ${days}. A few more days would settle it.`, short: `Probably ${forTest ? 'yes' : 'not'} · ${shortGap}` };
}

function eventAnswer(t: TestDef, byDate: Map<IsoDate, DayRow>, today: IsoDate, rounds: TestDef[]): Answer {
  const r = evaluateEvent(t, byDate, today);
  const rec = RECOVERY.find((x) => x.id === t.outcome);
  const unit = rec?.unit ?? 'days';
  if (r.status === 'not_started') return { tone: 'info', tag: 'Waiting', title: 'No events yet', line: t.start && t.start > today ? `Starts ${formatShort(t.start)}.` : 'Nothing has triggered this event in the test period yet.', short: 'No events yet' };
  const done = r.events.filter((e) => !e.waiting && e.days != null).map((e) => e.days!);
  const range = done.length ? `range ${Math.min(...done)} to ${Math.max(...done)}` : '';
  const prev = rounds.filter((x) => x.round < t.round).sort((a, b) => b.round - a.round)[0];
  const prevAvg = prev ? evaluateEvent(prev, byDate, today).avgDays : null;
  const vs = prevAvg != null && r.avgDays != null ? ` Round ${prev!.round} was ${f(prevAvg)}, so you're recovering ${r.avgDays < prevAvg ? 'faster' : r.avgDays > prevAvg ? 'slower' : 'at the same pace'}.` : '';
  const notBack = r.notBack ? ` ${plural(r.notBack, 'event')} not back within 7.` : '';
  if (r.status === 'enough') {
    return { tone: r.notBack > r.counted / 2 ? 'watch' : 'clear', tag: 'Answer', title: r.avgDays != null ? `Usually back in ${f(r.avgDays)} ${unit}` : 'Not back within 7', line: `${rec?.label ?? 'Recovery'}: ${f(r.avgDays)} on average${range ? ` (${range})` : ''}.${notBack}`, sub: `${plural(r.counted, 'event')}.${vs}`, short: r.avgDays != null ? `Usually back in ${f(r.avgDays)} ${unit}` : 'Not back within 7' };
  }
  return { tone: 'early', tag: TONE_TAG.early, title: r.avgDays != null ? `So far: back in ${f(r.avgDays)} ${unit}` : 'Waiting on the first recovery', line: `${r.counted} of ${r.target} events with an answer.${notBack}`, short: r.avgDays != null ? `So far: back in ${f(r.avgDays)} ${unit}` : `${r.counted} of ${r.target} events` };
}

function alertAnswer(t: TestDef, byDate: Map<IsoDate, DayRow>, today: IsoDate, label: string): Answer {
  const a = evaluateAlert(t, byDate, today);
  const dp = dpFor([a.now, a.before]);
  const change = a.change == null ? '–' : a.pct ? `${sg(a.change, 0)}%` : sg(a.change, dp);
  if (a.state === 'no_data') return { tone: 'info', tag: 'No data', title: `Not enough ${lc(label)} readings`, line: 'Needs 4 or more readings in each 28-day window.', short: 'Not enough readings' };
  const line = `${label} <b>${f(a.now, dp)}</b> over the last 28 days vs <b>${f(a.before, dp)}</b> the 28 before, ${change} (limit ${a.limit}).`;
  if (a.state === 'rising') return { tone: 'watch', tag: TONE_TAG.watch, title: `${label} is moving the wrong way`, line, sub: t.notes && !/^new\./i.test(t.notes) ? t.notes : undefined, short: `Watch: ${lc(label)} ${change}` };
  return { tone: 'clear', tag: 'Quiet', title: `${label} is steady`, line, short: `Quiet · ${lc(label)} ${change}` };
}

/** The answer for any test kind. History and planned tests get a short status. */
export function answerFor(t: TestDef, all: TestDef[], byDate: Map<IsoDate, DayRow>, label: (src: string) => string, today = todayIso()): Answer {
  if (t.kind === 'compare') return compareAnswer(t, byDate, today);
  if (t.kind === 'event') return eventAnswer(t, byDate, today, all.filter((x) => x.name === t.name));
  if (t.kind === 'alert') return alertAnswer(t, byDate, today, label(t.testSource));
  if (t.kind === 'history') return { tone: 'info', tag: 'From your history', title: t.name, line: t.notes || 'Worked out from the years in your sheet.', short: 'Answer ready' };
  return { tone: 'info', tag: t.status || 'Planned', title: t.status || 'Planned', line: t.notes || 'Nothing to read yet.', short: t.status || 'Planned' };
}
