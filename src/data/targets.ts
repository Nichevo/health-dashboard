import { addDays, type IsoDate } from './dates';
import { readTable, toDate, toNum } from './oura';

// The Targets tab: what you aim for, by year. Every change is a row of its own
// (same Id, a later Saved date), so a past month can be judged by the targets
// as they were then. Changing a target twice on one day rewrites that day's row.

export const TARGETS_TAB = 'Targets';
export const TARGET_COLUMNS = ['Id', 'Year', 'What', 'Measure', 'Direction', 'Number', 'Kind', 'Days a week', 'Months', 'From', 'By', 'Step up', 'Done on', 'Saved', 'Status', 'Note'] as const;

/** Days a week, a weekly average, reaching it once, or holding it for some months. */
export type TargetKind = 'days' | 'avg' | 'once' | 'hold';
export type Direction = 'under' | 'over';

/** What has to happen, for a target or for a reward. */
export interface Goal {
  /** A measure's key (calc/targetMeasures.ts), or own:<name> for something you tick yourself. */
  measure: string;
  dir: Direction;
  /** Clock times are minutes after noon, so past midnight comes last. */
  value: number;
  kind: TargetKind;
  /** Kind days: how many a week. */
  days: number;
  /** Kind hold: how long. For a reward on a habit: how many months it has to be kept. */
  months: number;
}

export interface Target extends Goal {
  id: string;
  year: number;
  /** When it starts counting. For a hold that is already going: the day it began. */
  from: IsoDate | null;
  by: IsoDate | null;
  /** A habit that steps up: from these dates on it's this many days a week. `days` is the number it ends on. */
  steps: { from: IsoDate; days: number }[];
  /** For what you tick yourself: the days you did. */
  done: IsoDate[];
  saved: IsoDate;
  dropped: boolean;
  note: string;
  row: number;
}

export const isOwn = (measure: string) => measure.startsWith('own:');
export const isClock = (measure: string) => measure === 'oura.bedEve';

/** "23:00" from minutes after noon, and back (also from the fraction of a day a sheet makes of it). */
export function clockText(min: number): string {
  const m = (((Math.round(min) + 720) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function clockMin(v: unknown): number | null {
  const n = typeof v === 'number' ? v * 1440 : (() => { const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; })();
  return Number.isFinite(n) ? (Math.round(n) - 720 + 1440) % 1440 : null;
}

const KINDS: Record<TargetKind, string> = { days: 'Days a week', avg: 'Weekly average', once: 'Reach it', hold: 'Hold it' };
export const KIND_LABEL = KINDS;
const kindOf = (s: string) => (Object.keys(KINDS) as TargetKind[]).find((k) => KINDS[k].toLowerCase() === s.toLowerCase() || k === s.toLowerCase());

const datesIn = (v: unknown): IsoDate[] => (typeof v === 'number' ? [toDate(v)] : String(v ?? '').split(/[;,]/).map((x) => toDate(x.trim()))).filter((d): d is IsoDate => !!d);

export function parseTargets(rows: unknown[][]): Target[] {
  const out: Target[] = [];
  readTable(rows).rows.forEach((get, i) => {
    const s = (h: string) => String(get(h) ?? '').trim();
    const measure = s('Measure');
    const kind = kindOf(s('Kind'));
    const year = toNum(get('Year'));
    const value = isClock(measure) ? clockMin(get('Number')) : toNum(get('Number'));
    const saved = toDate(get('Saved'));
    if (!s('Id') || !measure || !kind || !year || value == null || !saved) return;
    out.push({
      id: s('Id'), year, measure, kind, value,
      dir: /^under/i.test(s('Direction')) ? 'under' : 'over',
      days: Math.min(7, Math.max(1, toNum(get('Days a week')) ?? 4)),
      months: Math.max(1, Math.round(toNum(get('Months')) ?? 6)),
      from: toDate(get('From')), by: toDate(get('By')),
      steps: s('Step up').split(';').map((x) => x.trim().match(/^(\d)\s+from\s+(\S+)$/)).filter((m) => m != null).map((m) => ({ days: Number(m[1]), from: toDate(m[2]) ?? '' })).filter((x) => x.from).sort((a, b) => (a.from < b.from ? -1 : 1)),
      done: datesIn(get('Done on')), saved, dropped: /^(dropped|removed)/i.test(s('Status')), note: s('Note'), row: i + 2,
    });
  });
  return out;
}

export function targetToRow(t: Omit<Target, 'row'>, what: string): (string | number)[] {
  return [
    t.id, t.year, what, t.measure, t.dir === 'under' ? 'under' : 'at least', isClock(t.measure) ? clockText(t.value) : t.value, KINDS[t.kind],
    t.kind === 'days' ? t.days : '', t.kind === 'hold' ? t.months : '', t.from ?? '', t.by ?? '',
    t.steps.map((x) => `${x.days} from ${x.from}`).join('; '), t.done.join('; '), t.saved, t.dropped ? 'Dropped' : 'Active', t.note,
  ];
}

export const newTargetId = (all: Pick<Target, 'id'>[], after = 0) => `t${Math.max(after, ...all.map((x) => Number(x.id.replace(/\D/g, '')) || 0)) + 1}`;

/** A year's targets as they were on a date: the last version of each saved by then. */
export function targetsOn(all: Target[], year: number, date: IsoDate): Target[] {
  const last = new Map<string, Target>();
  for (const t of all) {
    if (t.year !== year || t.saved > date) continue;
    const had = last.get(t.id);
    if (!had || t.saved > had.saved || (t.saved === had.saved && t.row > had.row)) last.set(t.id, t);
  }
  return [...last.values()].filter((t) => !t.dropped);
}

/** When each target of a year was first set: the plan starts there. */
export const firstSaved = (all: Target[], id: string): IsoDate => all.filter((t) => t.id === id).reduce((a, t) => (t.saved < a ? t.saved : a), '9999-12-31');

/** The same day `n` months later (31 January plus one month is the last day of February). */
export function plusMonths(date: IsoDate, n: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const at = y * 12 + (m - 1) + n;
  const first = (k: number) => `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`;
  const end = addDays(first(at + 1), -1);
  const want = `${first(at).slice(0, 8)}${String(d).padStart(2, '0')}`;
  return want > end ? end : want;
}
