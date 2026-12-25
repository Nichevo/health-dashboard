import { addDays, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { answerOf } from '../data/checkins';
import { bpPage, overLabel } from './bp';
import { evaluateAlert } from './testKinds';

// What Today shows first: a short heads-up list. The "To do today" list is in
// todayList. Pure, so Today and the wide-screen side menu read the same thing.

export interface HeadsUp {
  key: string;
  title: string;
  text: string;
  href: string;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Things worth a look today: BP over your limit, a rising early warning, columns that no longer match. */
export function headsUp(model: Model, today: IsoDate): HeadsUp[] {
  const s = model.settings;
  const out: HeadsUp[] = [];
  if (model.cols.problems.length) {
    out.push({ key: 'columns', title: 'Columns', text: `${plural(model.cols.problems.length, 'column')} couldn't be matched`, href: '#/setup' });
  }
  const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
  const bp = bpPage(model.days, today, { limits, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule }).last7;
  const over = overLabel(bp);
  if (over && bp.sys != null && bp.dia != null) {
    out.push({ key: 'bp', title: 'Blood pressure', text: `7-day ${Math.round(bp.sys)}/${Math.round(bp.dia)}, ${over.toLowerCase()} at or above your ${limits.sys}/${limits.dia} limit`, href: '#/trends/bp' });
  }
  for (const t of model.tests) {
    if (t.kind !== 'alert' || /done|off/i.test(t.status)) continue;
    const a = evaluateAlert(t, model.testByDate, today);
    if (a.state !== 'rising') continue;
    const ch = a.change == null ? '' : a.pct ? `${a.change > 0 ? '+' : '−'}${Math.abs(a.change).toFixed(0)}%` : `${a.change > 0 ? '+' : '−'}${Math.abs(a.change).toFixed(1)}`;
    out.push({ key: `alert-${t.id}`, title: t.name, text: `rising${ch ? `, ${ch}` : ''} on the 28 days before`, href: `#/tests/${t.id}` });
  }
  return out;
}

/** Average of one check-in item over the last n days (null when none). */
export function checkinAverage(model: Model, key: string, today: IsoDate, n = 7): { avg: number; days: number } | null {
  const from = addDays(today, -(n - 1));
  const vals = model.checkins.filter((c) => c.date >= from && c.date <= today).map((c) => answerOf(c, key)).filter((v): v is number => typeof v === 'number');
  if (!vals.length) return null;
  return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, days: vals.length };
}
