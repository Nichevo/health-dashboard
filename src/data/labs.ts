import type { IsoDate } from './dates';
import { readTable, toDate, toNum } from './oura';

// The Labs tab: one row per blood test result, typed in the sheet or the app.

export const LAB_COLUMNS = ['Date', 'Test', 'Value', 'Unit', 'Low', 'High', 'Lab', 'Note'] as const;

export interface LabResult {
  date: IsoDate;
  test: string;
  value: number | null;
  /** The value as written, for results like "<5". */
  text: string;
  unit: string;
  low: number | null;
  high: number | null;
  lab: string;
  note: string;
  row: number;
}

export function parseLabs(rows: unknown[][]): LabResult[] {
  const t = readTable(rows);
  const out: LabResult[] = [];
  t.rows.forEach((get, i) => {
    const date = toDate(get('Date'));
    const test = String(get('Test') ?? '').trim();
    if (!date || !test) return;
    const s = (h: string) => String(get(h) ?? '').trim();
    out.push({ date, test, value: toNum(get('Value')), text: s('Value'), unit: s('Unit'), low: toNum(get('Low')), high: toNum(get('High')), lab: s('Lab'), note: s('Note'), row: i + 2 });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function labToRow(r: Omit<LabResult, 'row' | 'value'>): string[] {
  return [r.date, r.test, r.text, r.unit, r.low == null ? '' : String(r.low), r.high == null ? '' : String(r.high), r.lab, r.note];
}

/**
 * Tests people on low carb and fasting often ask their doctor about, grouped,
 * with what each tells you. A starting point for that conversation, not advice.
 */
export const LAB_IDEAS: { group: string; tests: { name: string; why: string }[] }[] = [
  { group: 'Blood sugar', tests: [
    { name: 'HbA1c', why: 'Your average blood sugar over about 3 months.' },
    { name: 'Fasting glucose and insulin', why: 'Together they show how hard your body works to keep sugar steady (insulin resistance).' },
  ] },
  { group: 'Heart and fats', tests: [
    { name: 'Lipid panel (LDL, HDL, triglycerides)', why: 'LDL often moves on low carb, up or down, so a before-and-after is useful.' },
    { name: 'ApoB', why: 'Counts the particles that carry LDL; some doctors prefer it to LDL alone.' },
  ] },
  { group: 'Kidneys and liver', tests: [
    { name: 'Creatinine and eGFR', why: 'Kidney function. Creatine supplements raise creatinine a little, so mention you take it.' },
    { name: 'Liver tests (ALT, GGT)', why: 'Often improve with weight loss; a baseline helps.' },
  ] },
  { group: 'Other', tests: [
    { name: 'Ferritin and iron', why: 'Iron stores.' },
    { name: 'Vitamin D', why: 'Shows whether your D3 dose is about right.' },
    { name: 'TSH (thyroid)', why: 'Thyroid function, which affects energy and weight.' },
    { name: 'CRP', why: 'General inflammation.' },
  ] },
];
