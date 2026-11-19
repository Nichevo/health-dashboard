import type { IsoDate } from './dates';
import { readTable, toDate, toNum, toTime } from './oura';
import { safeText } from './write';

// Two small app tabs sit beside the Plan tab and the Tracking x marks:
//  - "Supplement list": one row per supplement with its status (Taking,
//    Paused, As needed), your usual amount, unit and pill size, and optional
//    overrides for how often and when. The Plan tab is never written by the app.
//  - "Supplement log": one row per tick, with the amount really taken.
// Tracking keeps its plain x per day; the app writes it as before.

export const SUPP_LIST_TAB = 'Supplement list';
export const SUPP_LOG_TAB = 'Supplement log';
export const SUPP_LIST_COLUMNS = ['Supplement', 'Status', 'Usual amount', 'Unit', 'Pill size', 'How often', 'Timing', 'Changed on', 'Note'] as const;
export const SUPP_LOG_COLUMNS = ['Date', 'Time', 'Supplement', 'Amount', 'Unit', 'Pills', 'Slot', 'vs plan', 'Source', 'Note', 'Bottle'] as const;

export type SuppStatus = 'taking' | 'paused' | 'needed';
export const STATUS_LABEL: Record<SuppStatus, string> = { taking: 'Taking', paused: 'Paused', needed: 'As needed' };

export function parseStatus(s: string): SuppStatus | null {
  const t = s.trim().toLowerCase();
  if (t.startsWith('tak') || t === 'on' || t === 'yes') return 'taking';
  if (t.startsWith('pause') || t.startsWith('stop') || t === 'off' || t === 'no') return 'paused';
  if (t.includes('need') || t.startsWith('occasional')) return 'needed';
  return null;
}

export interface SuppSetting {
  name: string;
  status: SuppStatus | null;
  usual: number | null;
  unit: string;
  pill: number | null;
  howOften: string;
  timing: string;
  changedOn: IsoDate | null;
  note: string;
  /** Sheet row (1-based). */
  row: number;
}

export interface SuppTake {
  date: IsoDate;
  time: string;
  name: string;
  amount: number | null;
  unit: string;
  pills: number | null;
  slot: string;
  vsPlan: string;
  source: string;
  note: string;
  /** The bottle this came from (Supplement bottles tab), or ''. */
  bottle?: string;
  /** Sheet row (1-based); 0 when only queued on this device. */
  row: number;
}

const str = (v: unknown) => String(v ?? '').trim();

export function parseSuppList(rows: unknown[][]): SuppSetting[] {
  const t = readTable(rows);
  const out: SuppSetting[] = [];
  t.rows.forEach((get, i) => {
    const name = str(get('Supplement'));
    if (!name) return;
    out.push({
      name,
      status: parseStatus(str(get('Status'))),
      usual: toNum(get('Usual amount')),
      unit: normUnit(str(get('Unit'))),
      pill: toNum(get('Pill size')),
      howOften: str(get('How often')),
      timing: str(get('Timing')),
      changedOn: toDate(get('Changed on')),
      note: str(get('Note')),
      row: i + 2,
    });
  });
  return out;
}

export function parseSuppLog(rows: unknown[][]): SuppTake[] {
  const t = readTable(rows);
  const out: SuppTake[] = [];
  t.rows.forEach((get, i) => {
    const date = toDate(get('Date'));
    const name = str(get('Supplement'));
    if (!date || !name) return; // cleared rows (an untick) are skipped
    out.push({
      date, name,
      time: toTime(get('Time')) ?? '',
      amount: toNum(get('Amount')),
      unit: normUnit(str(get('Unit'))),
      pills: toNum(get('Pills')),
      slot: str(get('Slot')),
      vsPlan: str(get('vs plan')),
      source: str(get('Source')),
      note: str(get('Note')),
      bottle: str(get('Bottle')),
      row: i + 2,
    });
  });
  return out;
}

export function settingToRow(s: Omit<SuppSetting, 'row'>): (string | number)[] {
  return [safeText(s.name), s.status ? STATUS_LABEL[s.status] : '', s.usual ?? '', s.unit, s.pill ?? '', safeText(s.howOften), safeText(s.timing), s.changedOn ?? '', safeText(s.note)];
}

export function takeToRow(t: Omit<SuppTake, 'row'>): (string | number)[] {
  return [t.date, t.time, safeText(t.name), t.amount ?? '', t.unit, t.pills ?? '', t.slot, t.vsPlan, t.source, safeText(t.note), safeText(t.bottle ?? '')];
}

export const BLANK_LOG_ROW = SUPP_LOG_COLUMNS.map(() => '');

// ---------- amounts ----------

/** Units are kept short and consistent: mg, g, mcg, IU, billion CFU, capsule, tablet, serve. */
export function normUnit(u: string): string {
  const t = u.trim().toLowerCase().replace(/\.$/, '');
  if (!t) return '';
  if (t === 'mg' || t.startsWith('milligram')) return 'mg';
  if (t === 'g' || t.startsWith('gram')) return 'g';
  if (t === 'mcg' || t === 'µg' || t === 'ug' || t.startsWith('microgram')) return 'mcg';
  if (t === 'iu') return 'IU';
  if (t.includes('cfu')) return 'billion CFU';
  if (t.startsWith('cap')) return 'capsule';
  if (t.startsWith('tab')) return 'tablet';
  if (t.startsWith('serv') || t.startsWith('scoop') || t.startsWith('sachet')) return 'serve';
  return t;
}

const MG: Record<string, number> = { mg: 1, g: 1000, mcg: 0.001 };
/** Converts between mg, g and mcg; null when the units can't be compared. */
export function convert(value: number, from: string, to: string): number | null {
  if (from === to) return value;
  if (MG[from] == null || MG[to] == null) return null;
  return (value * MG[from]) / MG[to];
}

export interface DoseRange {
  lo: number;
  hi: number;
  unit: string;
}

/**
 * Reads the first amount in a Plan dose like "250 – 500 mg", "5g",
 * "5k IU / 100mcg", "10–50 Billion CFU" or "1 Capsule (B-100/B-50)".
 */
export function parseDose(text: string): DoseRange | null {
  const t = text.replace(/(\d),(\d{3})/g, '$1$2');
  const m = t.match(/(\d+(?:\.\d+)?)\s*(k)?\s*(?:(?:–|-|to)\s*(\d+(?:\.\d+)?)\s*(k)?)?\s*(mg|mcg|µg|g\b|iu|billion\s*cfu|cfu|capsules?|caps?\b|tablets?|tabs?\b|serves?|scoops?)?/i);
  if (!m) return null;
  const k = (v: string, kk?: string) => Number(v) * (kk ? 1000 : 1);
  const lo = k(m[1], m[2]);
  const hi = m[3] ? k(m[3], m[4] ?? m[2]) : lo;
  const unit = normUnit(m[5] ?? '');
  if (!unit) return null;
  return { lo: Math.min(lo, hi), hi: Math.max(lo, hi), unit };
}

/** "1000mg" from 'My Dose per Pill', as a number in `unit` (or the pill's own unit). */
export function parsePill(text: string, unit: string): number | null {
  const d = parseDose(text);
  if (!d) return null;
  return convert(d.lo, d.unit, unit || d.unit);
}

export function fmtAmount(value: number | null, unit: string): string {
  if (value == null) return '–';
  if (unit === 'capsule' || unit === 'tablet' || unit === 'serve') return `${trim(value)} ${unit}${value === 1 ? '' : 's'}`;
  const v = value >= 1000 ? Math.round(value).toLocaleString('en-NZ') : trim(value);
  return unit ? `${v} ${unit}` : v;
}

const trim = (n: number) => String(Math.round(n * 100) / 100);

/** 'Within', 'Above', 'Below' or '' against a plan range, after converting units. */
export function vsPlan(value: number | null, unit: string, range: DoseRange | null): '' | 'Within' | 'Above' | 'Below' {
  if (value == null || !range) return '';
  const lo = convert(range.lo, range.unit, unit);
  const hi = convert(range.hi, range.unit, unit);
  if (lo == null || hi == null) return '';
  const eps = 1e-9;
  return value > hi + eps ? 'Above' : value < lo - eps ? 'Below' : 'Within';
}
