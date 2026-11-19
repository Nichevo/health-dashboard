import { addDays, formatShort, todayIso, type IsoDate } from '../data/dates';
import type { DayRow } from '../data/tracking';
import type { TestDef } from '../data/tests';
import { noticeFor, sizeOf } from './effect';
import { GLUCOSE_OUTCOMES, OUTCOMES, evaluate } from './testEngine';
import { RECOVERY, evaluateAlert, evaluateEvent } from './testKinds';
import type { Read } from './food';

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

export interface Effect {
  id: string;
  label: string;
  unit: string;
  /** This test: averages on test days and on the other days (with days borrowed from just before and after). */
  test: number | null;
  other: number | null;
  gap: number | null;
  read: Read;
  /** Other days borrowed from just before the test started and just after it ended. */
  near: number;
  /** All your history pooled with this test, worked out like the main answer's confidence. */
  hist: { gap: number; sure: number; days: number } | null;
  /** better / worse for you, by the outcome's direction; null when there's no real difference. */
  verdict: 'better' | 'worse' | null;
  /** Clear rather than leaning. */
  strong: boolean;
  main: boolean;
  n: [number, number];
}

const READ_OF: Record<string, Read> = { clear: 'clear', leaning: 'leaning', none: 'none' };

/**
 * Every outcome the app knows, test days vs days without. Each measure is read
 * the same way as the main answer: this test's days (borrowing days without it
 * from just before and after when the test had too few), pooled with every
 * earlier period of your history. Main outcome first, then the surest.
 */
export function otherEffects(t: TestDef, byDate: Map<IsoDate, DayRow>, today = todayIso(), settings?: Record<string, string>): Effect[] {
  const out: Effect[] = [];
  const glucoseTest = GLUCOSE_OUTCOMES.has(t.outcome);
  for (const o of OUTCOMES) {
    if (GLUCOSE_OUTCOMES.has(o.id) && !glucoseTest && o.id !== t.outcome) continue;
    const main = o.id === t.outcome;
    const want = (main && t.better ? t.better : o.better) as 'higher' | 'lower';
    const to: TestDef = { ...t, outcome: o.id, better: main ? t.better : '' };
    const r = evaluate(to, byDate, today, { running: false });
    const tn = thenAndNow(to, byDate, today, settings);
    const conf = tn?.confidence ?? null;
    const enoughHere = r.test.length >= 3 && r.comparison.length >= 3;
    if (!enoughHere && !conf) continue;
    let verdict: Effect['verdict'] = null;
    let strong = false;
    if (conf) {
      if (conf.sure >= 0.8) verdict = conf.better === 'test' ? 'better' : 'worse';
      strong = conf.sure >= 0.95;
    } else if ((r.verdict === 'clear' || r.verdict === 'leaning') && r.gap) {
      verdict = (r.gap > 0) === (want === 'higher') ? 'better' : 'worse';
      strong = r.verdict === 'clear';
    }
    out.push({
      id: o.id,
      label: o.label,
      unit: o.unit ?? '',
      test: enoughHere ? r.testMean : null,
      other: enoughHere ? r.compMean : null,
      gap: enoughHere ? r.gap : null,
      read: enoughHere ? READ_OF[r.verdict] ?? 'few' : 'few',
      near: (r.before ?? 0) + (r.after ?? 0),
      hist: conf ? { gap: conf.gap, sure: conf.sure, days: conf.days } : null,
      verdict,
      strong,
      main,
      n: [r.test.length, r.comparison.length],
    });
  }
  const rank = (e: Effect) => (e.main ? 2 : e.hist ? e.hist.sure : e.read === 'clear' ? 0.95 : e.read === 'leaning' ? 0.8 : 0.5);
  return out.sort((x, y) => rank(y) - rank(x));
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
  const ended = !!t.end && t.end < today;
  const near = [r.before ? `${r.before} from just before it started` : '', r.after ? `${r.after} from just after it ended` : ''].filter(Boolean).join(' and ');
  const pre = near ? ` Of the other days, ${near}.` : '';
  if (ended && (r.verdict === 'collecting' || r.verdict === 'early')) {
    const need = t.daysEachSide || 7;
    return {
      tone: 'info',
      tag: 'Ended, too few days',
      title: 'Not enough days for an answer',
      line: r.verdict === 'early' ? `What it got: ${nums}` : `It got ${plural(r.test.length, 'test day')} and ${plural(r.comparison.length, 'other day')} with the outcome recorded.`,
      sub: `An answer needs ${need} of each.${pre} Run it again, or move the end date later.`,
      short: `Too few days · ${r.test.length} test vs ${r.comparison.length} other`,
    };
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
  if (a.state === 'maybe') return { tone: 'lean', tag: 'Maybe', title: `${label} may be moving the wrong way`, line: `${line} Only ${Math.round((a.sure ?? 0.5) * 100)}% sure it's more than the usual swings from week to week, so it isn't flagged yet.`, short: `Maybe: ${lc(label)} ${change}` };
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

const HISTORY_MIN = 10;

// ---------- then and now ----------

export interface EraRow {
  label: string;
  from: IsoDate;
  to: IsoDate;
  gap: number | null;
  lo: number | null;
  hi: number | null;
  test: number;
  other: number;
  better: 'test' | 'comparison' | null;
  read: 'clear' | 'leaning' | 'none' | 'few';
  /** Separate days these are worth, once similar days count less. */
  worth: number;
}

export interface ThenNow {
  rows: EraRow[];
  /** How the recent effect compares with the earlier one. */
  change: 'stronger' | 'weaker' | 'same' | 'reversed' | null;
  line: string;
  confidence: Confidence | null;
}

export interface Confidence {
  /** 0.5 to 1: how sure all the days together make the direction. */
  sure: number;
  better: 'test' | 'comparison';
  gap: number;
  days: number;
  word: 'Low' | 'Some' | 'Good' | 'High' | 'Very high';
  /** Size: the gap's uncertainty, 80% likely range, the smallest change you'd notice and how sure it's at least that. */
  se: number;
  lo: number;
  hi: number;
  notice: number;
  pNotice: number;
  worth: number;
}

import { phi, stdev } from './stats';
export { phi };

/** The smallest change you'd notice for a test's outcome; outcomes with no default use a fifth of their spread over the last year. */
export function testNotice(t: Pick<TestDef, 'outcome'>, byDate: Map<IsoDate, DayRow>, today: IsoDate, settings?: Record<string, string>): number {
  const o = OUTCOMES.find((x) => x.id === t.outcome);
  const vals: number[] = [];
  if (o) for (let d = addDays(today, -365); d < today; d = addDays(d, 1)) { const v = o.value(byDate, d); if (v != null) vals.push(v); }
  return noticeFor(t.outcome, settings, stdev(vals));
}

/**
 * Pools periods that don't overlap (inverse-variance weights), so each new
 * day adds to what history already showed instead of starting again.
 */
export function pooledConfidence(rows: EraRow[], want: 'higher' | 'lower', notice = 0): Confidence | null {
  let w = 0;
  let wg = 0;
  let days = 0;
  let worth = 0;
  for (const r of rows) {
    if (r.gap == null || r.hi == null || r.test < 3 || r.other < 3) continue;
    const se = (r.hi - r.gap) / 2;
    if (!se) continue;
    w += 1 / (se * se);
    wg += r.gap / (se * se);
    days += r.test + r.other;
    worth += r.worth;
  }
  if (!w) return null;
  const gap = wg / w;
  const se = 1 / Math.sqrt(w);
  const size = sizeOf(gap, se, notice);
  const sure = size.sure;
  const better = (gap > 0) === (want === 'higher') ? 'test' : 'comparison';
  const word = sure >= 0.99 ? 'Very high' : sure >= 0.95 ? 'High' : sure >= 0.85 ? 'Good' : sure >= 0.7 ? 'Some' : 'Low';
  return { sure, better, gap, days, word, se, lo: size.lo, hi: size.hi, notice, pNotice: size.pNotice, worth };
}

/**
 * The same comparison over earlier years, the last 12 months, and the test's
 * own dates, so you can see whether a past lesson still holds, has grown, or
 * has faded, without rerunning the test.
 */
export function thenAndNow(t: TestDef, byDate: Map<IsoDate, DayRow>, today = todayIso(), settings?: Record<string, string>): ThenNow | null {
  if (t.kind !== 'compare' || t.testRule === 'on_dates' || t.testSource.startsWith('days:')) return null;
  let first: IsoDate | null = null;
  for (const d of byDate.keys()) if (!first || d < first) first = d;
  if (!first) return null;
  const started = !!t.start && t.start <= today;
  const recentEnd = started ? addDays(t.start!, -1) : addDays(today, -1);
  const recentStart = addDays(recentEnd, -364);
  const earlierEnd = addDays(recentStart, -1);
  const era = (label: string, from: IsoDate, to: IsoDate, need: number): EraRow | null => {
    if (to < from) return null;
    const r = evaluate({ ...t, start: from, end: to, daysEachSide: need }, byDate, today, { after: label === 'This test', running: false });
    if (!r.test.length && !r.comparison.length) return null;
    const enough = r.test.length >= need && r.comparison.length >= need;
    const read: EraRow['read'] = !enough ? 'few' : r.verdict === 'clear' ? 'clear' : r.verdict === 'leaning' ? 'leaning' : 'none';
    return { label, from, to, gap: r.gap, lo: r.se != null && r.gap != null ? r.gap - 2 * r.se : null, hi: r.se != null && r.gap != null ? r.gap + 2 * r.se : null, test: r.test.length, other: r.comparison.length, better: r.better, read, worth: r.worth };
  };
  const rows = [
    era('Earlier years', first, earlierEnd, HISTORY_MIN),
    era('Last 12 months', recentStart < first ? first : recentStart, recentEnd, HISTORY_MIN),
    started ? era('This test', t.start!, t.end && t.end < today ? t.end : today, t.daysEachSide || 7) : null,
  ].filter((x): x is EraRow => !!x);
  const [a, b] = [rows.find((r) => r.label === 'Earlier years'), rows.find((r) => r.label === 'Last 12 months')];
  let change: ThenNow['change'] = null;
  let line = 'Not enough days in both the earlier years and the last 12 months to compare them yet.';
  if (a && b && a.read !== 'few' && b.read !== 'few' && a.gap != null && b.gap != null && a.hi != null && b.hi != null) {
    const seA = (a.hi - a.gap) / 2;
    const seB = (b.hi - b.gap) / 2;
    const se = Math.sqrt(seA * seA + seB * seB);
    const diff = b.gap - a.gap;
    if (Math.sign(a.gap) !== Math.sign(b.gap) && a.read !== 'none' && b.read !== 'none') change = 'reversed';
    else if (!se || Math.abs(diff) < 2 * se) change = 'same';
    else change = Math.abs(b.gap) > Math.abs(a.gap) ? 'stronger' : 'weaker';
    line = {
      same: 'The last 12 months look like the earlier years: the past lesson still holds.',
      stronger: 'The effect is stronger in the last 12 months than in earlier years.',
      weaker: 'The effect is weaker in the last 12 months than in earlier years.',
      reversed: 'The effect has flipped: the last 12 months go the other way from earlier years.',
    }[change];
  }
  const want = (t.better || OUTCOMES.find((o) => o.id === t.outcome)?.better || 'higher') as 'higher' | 'lower';
  return { rows, change, line, confidence: pooledConfidence(rows, want, testNotice(t, byDate, today, settings)) };
}
