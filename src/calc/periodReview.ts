// Month, quarter and year in review: a few plain sentences on how a period
// went against the period before, built from the same numbers as the rest of
// the app, with small series for sparklines and month-by-month bars.

import { addDays, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import type { HistoryDay } from '../data/oura';
import { weighIns } from './weight';
import { trendLine } from './weightTrend';
import { chosenGoals, weekGoal, type GoalSettings } from './goals';

export type PeriodKind = 'month' | 'quarter' | 'year';
/** Keys: month "2026-11", quarter "2026-Q4", year "2026". */
export interface Period { kind: PeriodKind; key: string; from: IsoDate; to: IsoDate; title: string; short: string }

export interface ReviewLine { key: string; text: string; tone: 'good' | 'bad' | ''; spark: number[] }
export interface Bars { label: string; bars: { label: string; v: number; best?: boolean }[]; better: 'higher' | 'lower' }
export interface PeriodReview {
  period: Period;
  prev: Period;
  title: string;
  headline: string;
  lines: ReviewLine[];
  bars: Bars[];
  /** Findings, tests, experiments and life events in the period. */
  happened: string[];
  goals: string[];
  /** Same calendar year in past journeys (History tab), year view only. */
  past: string[];
  days: number;
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthEnd(ym: string): IsoDate {
  const [y, m] = ym.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return addDays(next, -1);
}
const ymOf = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

/** The period of a kind that holds a date. */
export function periodOf(kind: PeriodKind, date: IsoDate): Period {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  if (kind === 'month') {
    const key = ymOf(y, m);
    return { kind, key, from: `${key}-01`, to: monthEnd(key), title: `${MONTHS[m - 1]} ${y}`, short: MONTHS[m - 1] };
  }
  if (kind === 'quarter') {
    const q = Math.floor((m - 1) / 3) + 1;
    const first = (q - 1) * 3 + 1;
    const from = `${ymOf(y, first)}-01`;
    return { kind, key: `${y}-Q${q}`, from, to: monthEnd(ymOf(y, first + 2)), title: `${MONTHS[first - 1].slice(0, 3)} – ${MONTHS[first + 1].slice(0, 3)} ${y}`, short: `Q${q} ${y}` };
  }
  return { kind, key: String(y), from: `${y}-01-01`, to: `${y}-12-31`, title: String(y), short: String(y) };
}
export const prevPeriod = (p: Period): Period => periodOf(p.kind, addDays(p.from, -1));
export const nextPeriod = (p: Period): Period => periodOf(p.kind, addDays(p.to, 1));

/** Opens on the period just gone during the first week of a new one, otherwise on the one under way. */
export function defaultPeriod(kind: PeriodKind, today: IsoDate): Period {
  const now = periodOf(kind, today);
  return addDays(now.from, 6) >= today ? prevPeriod(now) : now;
}

/** In the first week of a new month, quarter or year, the review that's ready (the biggest one). */
export function readyReview(today: IsoDate): { kind: PeriodKind; title: string } | null {
  for (const kind of ['year', 'quarter', 'month'] as PeriodKind[]) {
    const now = periodOf(kind, today);
    if (addDays(now.from, 6) >= today) {
      const p = prevPeriod(now);
      return { kind, title: kind === 'quarter' ? `${p.title} quarter` : kind === 'year' ? `${p.title} year` : p.short };
    }
  }
  return null;
}

/** Month keys inside a period. */
function monthsIn(p: Period): string[] {
  const out: string[] = [];
  for (let d = p.from; d <= p.to; d = addDays(monthEnd(d.slice(0, 7)), 1)) out.push(d.slice(0, 7));
  return out;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const fmtN = (v: number, dp: number) => v.toLocaleString('en-NZ', { maximumFractionDigits: dp, minimumFractionDigits: dp });

type Reader = Pick<Model, 'byDate' | 'days' | 'findings' | 'settings'> & Partial<Pick<Model, 'tests' | 'experiments' | 'lifeEvents' | 'history' | 'exercise'>>;

function vals(model: Reader, key: string, from: IsoDate, to: IsoDate): { date: IsoDate; v: number }[] {
  const out: { date: IsoDate; v: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const v = num(model.byDate.get(d)?.f[key]); if (v != null) out.push({ date: d, v }); }
  return out;
}

export function periodReview(model: Reader, p: Period, today: IsoDate): PeriodReview {
  const from = p.from;
  const to = p.to < today ? p.to : today;
  const prev = prevPeriod(p);
  const length = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  // Fewest days with data before a line is shown: about a third of the period so far.
  const minFor = (base: number) => (p.kind === 'month' ? base : Math.max(base, Math.round(length / 3)));
  const months = monthsIn({ ...p, to });
  const sparkOf = (xs: { date: IsoDate; v: number }[]) => {
    if (p.kind === 'month') {
      const out: number[] = [];
      for (let i = 0; i < xs.length; i += 7) { const m = mean(xs.slice(i, i + 7).map((x) => x.v)); if (m != null) out.push(m); }
      return out;
    }
    return months.map((m) => mean(xs.filter((x) => x.date.startsWith(m)).map((x) => x.v))).filter((v): v is number => v != null);
  };
  const lines: ReviewLine[] = [];
  const word = p.kind === 'year' ? 'year' : p.kind;
  const cmp = (key: string, label: string, unit: string, dp: number, better: 'higher' | 'lower', minDays = 10, notice = 0) => {
    const cur = vals(model, key, from, to);
    const pre = vals(model, key, prev.from, prev.to);
    const a = mean(cur.map((x) => x.v));
    const b = mean(pre.map((x) => x.v));
    if (a == null || cur.length < minFor(minDays)) return;
    const f = (v: number) => fmtN(v, dp);
    const u = unit ? ` ${unit}` : '';
    if (b == null || pre.length < minFor(minDays)) { lines.push({ key, text: `${label} averaged ${f(a)}${u}.`, tone: '', spark: sparkOf(cur) }); return; }
    const d = a - b;
    const small = Math.abs(d) < Math.max(notice, 10 ** -dp / 2);
    const good = (d > 0) === (better === 'higher');
    lines.push({ key, text: small ? `${label} held steady at ${f(a)}${u}.` : `${label} ${d > 0 ? 'rose' : 'fell'} to ${f(a)}${u}, from ${f(b)} the ${word} before.`, tone: small ? '' : good ? 'good' : 'bad', spark: sparkOf(cur) });
  };

  // Weight: the trend at the end against the start.
  const t = trendLine(weighIns(model.days));
  const at = (d: IsoDate) => { for (let i = t.length - 1; i >= 0; i--) if (t[i].date <= d) return t[i]; return null; };
  const endP = at(to);
  const startP = at(addDays(from, -1)) ?? t.find((x) => x.date >= from) ?? null;
  let weightChange: number | null = null;
  if (endP && startP && endP.date >= from && endP !== startP) {
    const d = endP.trend - startP.trend;
    weightChange = d;
    const inP = t.filter((x) => x.date >= from && x.date <= to);
    const spark = p.kind === 'month' ? inP.map((x) => x.trend) : months.map((m) => [...inP].reverse().find((x) => x.date.startsWith(m))?.trend).filter((v): v is number => v != null);
    lines.push({ key: 'weight', text: Math.abs(d) < 0.2 ? `Weight held steady at about ${endP.trend.toFixed(1)} kg.` : `Weight trend ${d < 0 ? 'down' : 'up'} ${Math.abs(d).toFixed(1)} kg, to ${endP.trend.toFixed(1)} kg.`, tone: Math.abs(d) < 0.2 ? '' : d < 0 ? 'good' : 'bad', spark });
  }
  cmp('oura.sleepHours', 'Sleep', 'h', 1, 'higher', 10, 0.15);
  cmp('oura.hrv', 'Overnight HRV', 'ms', 0, 'higher', 10, 2);
  cmp('oura.lowestHr', 'Lowest heart rate', 'bpm', 0, 'lower', 10, 1);
  cmp('oura.steps', 'Steps', '', 0, 'higher', 10, 500);
  cmp('fast.hours', 'Fasts', 'h', 1, 'higher', 8, 0.5);

  const bars: Bars[] = [];
  const dshort = (x: IsoDate) => `${Number(x.slice(8))} ${MONTHS[Number(x.slice(5, 7)) - 1].slice(0, 3)}`;
  const score = vals(model, 'oura.sleepScore', from, to);
  if (p.kind === 'month') {
    // Best and worst week by sleep score.
    if (score.length >= 21) {
      const weeks: { start: IsoDate; v: number }[] = [];
      for (let i = 0; i + 7 <= score.length; i += 7) weeks.push({ start: score[i].date, v: mean(score.slice(i, i + 7).map((x) => x.v))! });
      if (weeks.length >= 2) {
        const best = weeks.reduce((a, b) => (b.v > a.v ? b : a));
        const worst = weeks.reduce((a, b) => (b.v < a.v ? b : a));
        lines.push({ key: 'weeks', text: `Best sleep week from ${dshort(best.start)} (score ${Math.round(best.v)}), weakest from ${dshort(worst.start)} (${Math.round(worst.v)}).`, tone: '', spark: weeks.map((w) => w.v) });
      }
    }
  } else {
    // Month by month: sleep score and steps (and weight over a year).
    const monthly = (key: string, label: string, better: 'higher' | 'lower', dp = 0): Bars | null => {
      const xs = months.map((m) => ({ m, v: mean(vals(model, key, `${m}-01`, monthEnd(m) < to ? monthEnd(m) : to).map((x) => x.v)) }));
      const have = xs.filter((x): x is { m: string; v: number } => x.v != null);
      if (have.length < 2) return null;
      const best = have.reduce((a, b) => ((better === 'higher' ? b.v > a.v : b.v < a.v) ? b : a));
      return { label, better, bars: xs.map((x) => ({ label: MONTHS[Number(x.m.slice(5)) - 1].slice(0, 3), v: x.v == null ? 0 : Number(x.v.toFixed(dp)), best: x.m === best.m })) };
    };
    if (p.kind === 'year' && t.length) {
      const xs = months.map((m) => [...t].reverse().find((x) => x.date.startsWith(m))?.trend ?? null);
      if (xs.filter((v) => v != null).length >= 2) bars.push({ label: 'Weight trend at the end of each month', better: 'lower', bars: xs.map((v, i) => ({ label: MONTHS[Number(months[i].slice(5)) - 1].slice(0, 1), v: v == null ? 0 : Number(v.toFixed(1)), best: i === xs.length - 1 && v != null })) });
    }
    const s = monthly('oura.sleepScore', 'Sleep score, month by month', 'higher');
    if (s) bars.push(s);
    const st = monthly('oura.steps', 'Steps, month by month', 'higher');
    if (st) bars.push(st);
    if (p.kind === 'year') {
      for (const [key, label, better] of [['oura.sleepHours', 'Sleep', 'higher'], ['oura.steps', 'Steps', 'higher']] as const) {
        const b = monthly(key, label, better, 1);
        const have = b?.bars.filter((x) => x.v);
        if (b && have && have.length >= 3) {
          const worst = have.reduce((a, c) => (c.v < a.v ? c : a));
          const best = b.bars.find((x) => x.best)!;
          const i = lines.findIndex((l) => l.key === key);
          if (i >= 0) lines[i] = { ...lines[i], text: `${lines[i].text.replace(/\.$/, '')}; best in ${fullMonth(best.label, months, b.bars)}, weakest in ${fullMonth(worst.label, months, b.bars)}.` };
        }
      }
    }
  }

  // What happened: findings, tests, experiments, life events.
  const inP = (d?: IsoDate | null) => !!d && d >= from && d <= to;
  const happened: string[] = [];
  const confirmed = model.findings.filter((r) => !r.archivedOn && r.group === 'confirmed' && inP(r.since));
  const list = (xs: string[], n = 3) => `${xs.slice(0, n).join('; ')}${xs.length > n ? '…' : ''}`;
  if (confirmed.length) happened.push(`${confirmed.length === 1 ? 'One finding' : `${confirmed.length} findings`} became Worth acting on: ${list(confirmed.map((r) => r.name))}.`);
  const tests = (model.tests ?? []).filter((x) => x.kind === 'compare' && inP(x.end) && x.end! < today);
  if (tests.length) happened.push(`${tests.length === 1 ? 'One focused test' : `${tests.length} focused tests`} finished: ${list(tests.map((x) => x.name))}.`);
  const started = (model.tests ?? []).filter((x) => x.kind === 'compare' && inP(x.start));
  if (started.length) happened.push(`${started.length === 1 ? 'One focused test' : `${started.length} focused tests`} started: ${list(started.map((x) => x.name))}.`);
  const exps = (model.experiments ?? []).filter((e) => inP(e.start));
  if (exps.length) happened.push(`${exps.length === 1 ? 'One experiment' : `${exps.length} experiments`} started: ${list(exps.map((e) => e.name))}.`);
  const events = (model.lifeEvents ?? []).filter((e) => e.from <= to && (e.to ?? today) >= from);
  if (events.length) happened.push(`Life events: ${list(events.map((e) => `${e.kind.toLowerCase()}${e.note ? ` (${e.note})` : ''}${p.kind === 'month' ? '' : `, ${MONTHS[Number((e.from < from ? from : e.from).slice(5, 7)) - 1].slice(0, 3)}`}`), 5)}.`);

  // Goals: weeks on track (quarter and year), counted over full weeks inside the period.
  const goals: string[] = [];
  if (p.kind !== 'month') {
    const gs = { ...(model.settings as unknown as GoalSettings) };
    const kinds = chosenGoals(gs);
    let mon = from;
    while (new Date(`${mon}T12:00:00Z`).getUTCDay() !== 1) mon = addDays(mon, 1);
    const weeks: { from: IsoDate; to: IsoDate }[] = [];
    for (let w = mon; addDays(w, 6) <= to; w = addDays(w, 7)) weeks.push({ from: w, to: addDays(w, 6) });
    for (const k of kinds) {
      const res = weeks.map((w) => weekGoal(k, model, gs, w, today)).filter((g) => g != null && g.onTrack != null);
      if (res.length < 2) continue;
      const ok = res.filter((g) => g!.onTrack).length;
      goals.push(`${goalName(k)}: on track ${ok} of ${res.length} weeks`);
    }
  }

  // Past journeys in the same calendar year (History tab).
  const past: string[] = [];
  if (p.kind === 'year' && model.history?.length) {
    const byJ = new Map<string, HistoryDay[]>();
    for (const r of model.history) byJ.set(r.journey, [...(byJ.get(r.journey) ?? []), r]);
    const cur = vals(model, 'oura.steps', from, to);
    const curSteps = mean(cur.map((x) => x.v));
    for (const [name, rows] of byJ) {
      const ws = rows.filter((r) => r.weight != null).sort((a, b) => (a.date < b.date ? -1 : 1));
      const steps = mean(rows.map((r) => r.steps).filter((v): v is number => v != null));
      const bits: string[] = [];
      if (ws.length >= 2) {
        const d = ws[ws.length - 1].weight! - ws[0].weight!;
        bits.push(`weight ${d < 0 ? 'down' : 'up'} ${Math.abs(d).toFixed(1)} kg over ${Math.round((Date.parse(ws[ws.length - 1].date) - Date.parse(ws[0].date)) / 86400000) + 1} days`);
      }
      if (steps != null) bits.push(`steps averaged ${fmtN(steps, 0)}`);
      if (bits.length) past.push(`${name}: ${bits.join(', ')}.`);
    }
    if (past.length && (weightChange != null || curSteps != null)) {
      const bits: string[] = [];
      if (weightChange != null) bits.push(`weight ${weightChange < 0 ? 'down' : 'up'} ${Math.abs(weightChange).toFixed(1)} kg`);
      if (curSteps != null) bits.push(`steps averaged ${fmtN(curSteps, 0)}`);
      past.unshift(`${p.title}${to < p.to ? ' so far' : ''}: ${bits.join(', ')}.`);
    }
  }

  return { period: p, prev, title: p.title, headline: makeHeadline(lines, weightChange, confirmed.length), lines, bars, happened, goals, past, days: length };
}

function fullMonth(label: string, months: string[], bars: { label: string }[]): string {
  const i = bars.findIndex((b) => b.label === label);
  return MONTHS[Number(months[i].slice(5)) - 1];
}

const goalName = (k: string) => ({ weight: 'Weight', walking: 'Walking', steps: 'Steps', sleep: 'Sleep', fast: 'Fasting', strength: 'Strength', carbs: 'Carbs' } as Record<string, string>)[k] ?? k;

/** One short sentence for the top: weight, then the clearest changes. */
function makeHeadline(lines: ReviewLine[], weightChange: number | null, newFindings: number): string {
  const parts: string[] = [];
  if (weightChange != null) parts.push(Math.abs(weightChange) < 0.2 ? 'weight steady' : `weight ${weightChange < 0 ? 'down' : 'up'} ${Math.abs(weightChange).toFixed(1)} kg`);
  const names: Record<string, string> = { 'oura.sleepHours': 'sleep', 'oura.hrv': 'HRV', 'oura.lowestHr': 'resting heart rate', 'oura.steps': 'steps', 'fast.hours': 'fasts' };
  for (const l of lines) {
    if (!names[l.key] || parts.length >= 3) continue;
    if (/held steady/.test(l.text)) continue;
    const m = /(rose|fell)/.exec(l.text);
    if (m) parts.push(`${names[l.key]} ${m[1] === 'rose' ? 'up' : 'down'}`);
  }
  if (newFindings && parts.length < 4) parts.push(`${newFindings} new finding${newFindings > 1 ? 's' : ''} to act on`);
  if (!parts.length) return lines.length ? 'A steady stretch' : 'Not much logged';
  const s = parts.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
