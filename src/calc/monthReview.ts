// A month in review: a few plain sentences on how a month went against the
// month before, built from the same numbers as the rest of the app, each with
// a small series for a sparkline.

import { addDays, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { weighIns } from './weight';
import { trendLine } from './weightTrend';

export interface ReviewLine { key: string; text: string; tone: 'good' | 'bad' | ''; spark: number[] }
export interface MonthReview { month: string; title: string; lines: ReviewLine[]; days: number }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthStart = (ym: string): IsoDate => `${ym}-01`;
export function monthEnd(ym: string): IsoDate {
  const [y, m] = ym.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return addDays(next, -1);
}
export function prevMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function vals(model: Pick<Model, 'byDate'>, key: string, from: IsoDate, to: IsoDate): { date: IsoDate; v: number }[] {
  const out: { date: IsoDate; v: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const v = num(model.byDate.get(d)?.f[key]); if (v != null) out.push({ date: d, v }); }
  return out;
}

/** Weekly averages inside the month, for sparklines. */
const weekly = (xs: { date: IsoDate; v: number }[]) => {
  const out: number[] = [];
  for (let i = 0; i < xs.length; i += 7) { const m = mean(xs.slice(i, i + 7).map((x) => x.v)); if (m != null) out.push(m); }
  return out;
};

export function monthReview(model: Pick<Model, 'byDate' | 'days' | 'findings' | 'settings'>, ym: string, today: IsoDate): MonthReview {
  const from = monthStart(ym);
  const to = monthEnd(ym) < today ? monthEnd(ym) : today;
  const pm = prevMonth(ym);
  const pFrom = monthStart(pm);
  const pTo = monthEnd(pm);
  const lines: ReviewLine[] = [];
  const cmp = (key: string, label: string, unit: string, dp: number, better: 'higher' | 'lower', minDays = 10, notice = 0) => {
    const cur = vals(model, key, from, to);
    const prev = vals(model, key, pFrom, pTo);
    const a = mean(cur.map((x) => x.v));
    const b = mean(prev.map((x) => x.v));
    if (a == null || cur.length < minDays) return;
    const f = (v: number) => v.toLocaleString('en-NZ', { maximumFractionDigits: dp, minimumFractionDigits: dp });
    const u = unit ? ` ${unit}` : '';
    if (b == null || prev.length < minDays) { lines.push({ key, text: `${label} averaged ${f(a)}${u}.`, tone: '', spark: weekly(cur) }); return; }
    const d = a - b;
    const small = Math.abs(d) < Math.max(notice, 10 ** -dp / 2);
    const good = (d > 0) === (better === 'higher');
    lines.push({ key, text: small ? `${label} held steady at ${f(a)}${u}.` : `${label} ${d > 0 ? 'rose' : 'fell'} to ${f(a)}${u}, from ${f(b)} the month before.`, tone: small ? '' : good ? 'good' : 'bad', spark: weekly(cur) });
  };

  // Weight: the trend at the end against the start.
  const t = trendLine(weighIns(model.days));
  const at = (d: IsoDate) => [...t].reverse().find((p) => p.date <= d) ?? null;
  const endP = at(to);
  const startP = at(addDays(from, -1)) ?? t.find((p) => p.date >= from) ?? null;
  if (endP && startP && endP.date >= from && endP !== startP) {
    const d = endP.trend - startP.trend;
    lines.push({ key: 'weight', text: Math.abs(d) < 0.2 ? `Weight held steady at about ${endP.trend.toFixed(1)} kg.` : `Weight trend ${d < 0 ? 'down' : 'up'} ${Math.abs(d).toFixed(1)} kg, to ${endP.trend.toFixed(1)} kg.`, tone: Math.abs(d) < 0.2 ? '' : d < 0 ? 'good' : 'bad', spark: t.filter((p) => p.date >= from && p.date <= to).map((p) => p.trend) });
  }
  cmp('oura.sleepHours', 'Sleep', 'h', 1, 'higher', 10, 0.15);
  cmp('oura.hrv', 'Overnight HRV', 'ms', 0, 'higher', 10, 2);
  cmp('oura.lowestHr', 'Lowest heart rate', 'bpm', 0, 'lower', 10, 1);
  cmp('oura.steps', 'Steps', '', 0, 'higher', 10, 500);
  cmp('fast.hours', 'Fasts', 'h', 1, 'higher', 8, 0.5);

  // Best and worst week by sleep score.
  const score = vals(model, 'oura.sleepScore', from, to);
  if (score.length >= 21) {
    const weeks: { start: IsoDate; v: number }[] = [];
    for (let i = 0; i + 7 <= score.length; i += 7) weeks.push({ start: score[i].date, v: mean(score.slice(i, i + 7).map((x) => x.v))! });
    if (weeks.length >= 2) {
      const best = weeks.reduce((a, b) => (b.v > a.v ? b : a));
      const worst = weeks.reduce((a, b) => (b.v < a.v ? b : a));
      const d = (x: IsoDate) => `${Number(x.slice(8))} ${MONTHS[Number(x.slice(5, 7)) - 1].slice(0, 3)}`;
      lines.push({ key: 'weeks', text: `Best sleep week from ${d(best.start)} (score ${Math.round(best.v)}), weakest from ${d(worst.start)} (${Math.round(worst.v)}).`, tone: '', spark: weeks.map((w) => w.v) });
    }
  }

  // Findings that became Worth acting on this month.
  const confirmed = model.findings.filter((r) => !r.archivedOn && r.group === 'confirmed' && r.since && r.since >= from && r.since <= to);
  if (confirmed.length) lines.push({ key: 'findings', text: `${confirmed.length === 1 ? 'One finding' : `${confirmed.length} findings`} became Worth acting on: ${confirmed.slice(0, 3).map((r) => r.name).join('; ')}${confirmed.length > 3 ? '…' : ''}.`, tone: 'good', spark: [] });

  const [y, m] = ym.split('-').map(Number);
  return { month: ym, title: `${MONTHS[m - 1]} ${y}`, lines, days: Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 };
}
export function nextMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
