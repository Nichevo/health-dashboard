import { findColumn, parseColumnRef, type Column, type ColumnRef, type HeaderMap } from './headers';
import type { Settings } from './settings';

// The columns of Tracking you type yourself each day: the scale's numbers, the
// habits group, the ones you picked yourself and your comments. The Data page
// shows many days of them at once. This file knows where they are, how the sheet holds them and how to
// read what you type.

/** What a cell holds, as Google gives it: 0.214 for 21.4%. Null is empty. */
export type Raw = string | number | null;

export type DailyKind = 'number' | 'percent' | 'text' | 'tick';

interface ScaleDef {
  key: string;
  label: string;
  unit?: string;
  kind: 'number' | 'percent';
  /** Where it's looked for, best first. `column.<key>` in Settings goes before these. */
  refs: ColumnRef[];
  /** Decimals always shown. */
  places: number;
  /** The scale only gives whole numbers. */
  whole?: boolean;
  /** Anything outside this is a slip of the finger, and isn't saved. */
  min: number;
  max: number;
  /** How far from the days around it a number can be before it looks wrong. */
  far: number;
}

const M = 'Measures';

/** The numbers your scale gives, in the order they're shown. */
export const SCALE: ScaleDef[] = [
  { key: 'weight', label: 'Weight', unit: 'kg', kind: 'number', refs: [{ header: 'Weight (Kg)' }], places: 1, min: 30, max: 300, far: 2.5 },
  { key: 'bodyFat', label: 'Body fat', unit: '%', kind: 'percent', refs: [{ header: 'BF%' }, { group: M, header: 'Body fat' }], places: 1, min: 3, max: 70, far: 1.2 },
  { key: 'water', label: 'Water', unit: '%', kind: 'percent', refs: [{ group: M, header: 'Water' }], places: 1, min: 20, max: 80, far: 2.5 },
  { key: 'bodyProtein', label: 'Protein', unit: '%', kind: 'percent', refs: [{ group: M, header: 'Protein' }], places: 1, min: 5, max: 35, far: 2.6 },
  { key: 'metabolism', label: 'Metabolism', unit: 'kcal', kind: 'number', refs: [{ group: M, header: 'Basal metabolism (kcal)' }, { group: M, header: 'Basal metabolism' }], places: 0, whole: true, min: 700, max: 4500, far: 40 },
  { key: 'visceral', label: 'Visceral', kind: 'number', refs: [{ group: M, header: 'Visceral Fat' }], places: 0, whole: true, min: 1, max: 60, far: 2 },
  { key: 'muscle', label: 'Muscle', unit: 'kg', kind: 'number', refs: [{ group: M, header: 'Muscle (kg)' }, { group: M, header: 'Muscle' }], places: 1, min: 15, max: 150, far: 1.6 },
  { key: 'bone', label: 'Bone', unit: 'kg', kind: 'number', refs: [{ group: M, header: 'Bone mass (kg)' }, { group: M, header: 'Bone mass' }], places: 1, min: 0.5, max: 10, far: 0.3 },
  { key: 'bodyAge', label: 'Body age', kind: 'number', refs: [{ group: M, header: 'Body age' }], places: 0, whole: true, min: 5, max: 120, far: 4 },
];
const BMI: ScaleDef = { key: 'bmi', label: 'BMI', kind: 'number', refs: [{ group: M, header: 'BMI' }, { header: 'BMI' }], places: 1, min: 8, max: 100, far: 1.5 };

/** The group over the columns for habits: each named column in it is shown once you've used it lately. */
export const HABITS = 'Other Habits';

/** A column you put on the daily page yourself, held in Settings as "Waist (cm): number; Measures › Fat (kg): number". */
export interface PickedColumn { ref: string; kind: DailyKind }
const KINDS: DailyKind[] = ['number', 'percent', 'text', 'tick'];

export const pickedColumns = (setting: string | undefined): PickedColumn[] => (setting ?? '').split(';').flatMap((part) => {
  const m = part.trim().match(/^(.*\S)\s*:\s*(\w+)$/);
  const kind = KINDS.find((k) => k === m?.[2].toLowerCase());
  return m && kind ? [{ ref: m[1], kind }] : part.trim() ? [{ ref: part.trim(), kind: 'text' as const }] : [];
});
export const sayPicked = (list: PickedColumn[]) => list.map((x) => `${x.ref}: ${x.kind}`).join('; ');
/** What a column is called in that setting. */
export const refOf = (c: Pick<Column, 'name' | 'group'>) => (c.group ? `${c.group} › ${c.name}` : c.name);

export interface DailyColumn {
  key: string;
  label: string;
  unit?: string;
  kind: DailyKind;
  /** Part of the scale's set: these move together when a day's numbers were typed on the wrong day. */
  scale: boolean;
  /** Worked out from your weight and height, so you don't type it. */
  auto?: boolean;
  /** You put it here yourself. */
  picked?: boolean;
  column: Column;
  def?: ScaleDef;
}

export interface DailyColumns {
  columns: DailyColumn[];
  /** Scale columns that aren't in the sheet, by label. */
  missing: string[];
}

/** Days of a habits column looked at to see whether you still use it, and whether it's only ever "x". */
const LATELY = 180;

function columnOf(map: HeaderMap, settings: Pick<Settings, 'columns'>, { key, refs }: Pick<ScaleDef, 'key' | 'refs'>, taken?: Set<number>): Column | undefined {
  const own = settings.columns[key];
  for (const ref of own ? [parseColumnRef(own)] : refs) {
    const { column } = findColumn(map, ref);
    if (column && !taken?.has(column.index)) return column;
  }
  return undefined;
}

/** Whether the sheet has more of the scale's numbers than the weight, so that a weigh-in is best typed on the Data page. */
export const hasScale = (map: HeaderMap, settings: Pick<Settings, 'columns'>) => SCALE.some((d) => d.key !== 'weight' && columnOf(map, settings, d));

/** The columns with the scale's other numbers, by key. */
export const restOfScale = (map: HeaderMap, settings: Pick<Settings, 'columns'>) => SCALE.flatMap((def) => {
  const column = def.key === 'weight' ? undefined : columnOf(map, settings, def);
  return column ? [{ def, column }] : [];
});

/** `rows` are Tracking's rows up to today, oldest first. */
export function dailyColumns(map: HeaderMap, settings: Pick<Settings, 'columns' | 'heightM'> & Partial<Pick<Settings, 'raw'>>, rows: unknown[][]): DailyColumns {
  const columns: DailyColumn[] = [];
  const missing: string[] = [];
  const taken = new Set<number>([0]);
  const add = (c: DailyColumn) => { taken.add(c.column.index); columns.push(c); };
  for (const def of [...SCALE, BMI]) {
    const column = columnOf(map, settings, def, taken);
    if (column) add({ key: def.key, label: def.label, unit: def.unit, kind: def.kind, scale: true, auto: def === BMI && !!settings.heightM, column, def });
    else missing.push(def.label);
  }
  const recent = rows.slice(-LATELY);
  const picks = pickedColumns(settings.raw?.daily_columns).map(({ ref, kind }) => ({ kind, column: findColumn(map, parseColumnRef(ref)).column }));
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();
  for (const column of map.columns) {
    if (!column.name || !same(column.group, HABITS) || taken.has(column.index)) continue;
    const used = recent.map((r) => r?.[column.index]).filter((v) => v != null && v !== '');
    if (!used.length) continue;
    const ticks = used.filter((v) => String(v).trim().toLowerCase() === 'x').length;
    // One you added yourself keeps the kind you gave it.
    const own = picks.find((x) => x.column?.index === column.index)?.kind;
    add({ key: `habit:${column.name}`, label: column.name, ...(own === 'percent' ? { unit: '%' } : {}), kind: own ?? (ticks >= used.length * 0.9 ? 'tick' : 'text'), scale: false, column });
  }
  for (const { column, kind } of picks) {
    if (column?.name && !taken.has(column.index)) add({ key: `picked:${column.letter}`, label: column.name, ...(kind === 'percent' ? { unit: '%' } : {}), kind, scale: false, picked: true, column });
  }
  const comments = columnOf(map, settings, { key: 'comments', refs: [{ header: 'Comments' }] }, taken);
  if (comments) add({ key: 'comments', label: 'Comments', kind: 'text', scale: false, column: comments });
  return { columns, missing };
}

export const isBlank = (v: unknown): v is null | undefined | '' => v == null || v === '';

/**
 * Percentages are held as a fraction when typed with a % sign (0.214), and as
 * the number itself in older rows (21.4). No body percentage is as low as 1.5.
 */
export const isFraction = (v: unknown) => typeof v === 'number' && Math.abs(v) <= 1.5;

/** The number a cell stands for, percentages as 21.4 however they are held. NaN for text where a number belongs. */
export function valueOf(c: Pick<DailyColumn, 'kind'>, v: Raw | undefined): number | null {
  if (isBlank(v)) return null;
  const n = typeof v === 'number' ? v : v.trim() === '' ? NaN : Number(v.replace(/,/g, ''));
  return c.kind === 'percent' && isFraction(n) ? Number((n * 100).toFixed(6)) : n;
}

/** What a cell shows: at most two decimals, and text as it is. */
export function showCell(c: DailyColumn, v: Raw | undefined): string {
  if (isBlank(v)) return '';
  if (c.kind === 'text' || c.kind === 'tick') return String(v);
  const n = valueOf(c, v);
  if (n == null || Number.isNaN(n)) return String(v);
  const places = c.def?.places ?? 0;
  const full = n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  const has = full.split('.')[1]?.length ?? 0;
  return has >= places ? full : n.toFixed(places);
}

/** With its unit, for sentences: "21.4%", "80.2 kg". */
export function sayCell(c: DailyColumn, v: Raw | undefined): string {
  const s = showCell(c, v);
  if (s === '' || !c.unit || Number.isNaN(valueOf(c, v))) return s;
  return c.unit === '%' ? `${s}%` : `${s} ${c.unit}`;
}

/** Reads 80.2, 21,4 and 1,650 (with or without a unit): a comma before exactly three digits splits thousands, any other is a decimal comma. */
export function toNumber(text: string): number {
  const t = text.trim().replace(/\s+/g, '').replace(/(kg|kcal|%)+$/i, '');
  if (!/^[+-]?[\d.,]+$/.test(t)) return NaN;
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  return Number(t.replace(',', '.'));
}

export type Typed = { ok: true; raw: Raw } | { ok: false; why: string };

/**
 * What you typed or pasted, as the cell should hold it. `fraction` is how the
 * percentages around it are held (see fractionAt).
 */
export function readTyped(c: DailyColumn, text: string, fraction = true): Typed {
  const t = text.trim();
  if (t === '') return { ok: true, raw: null };
  if (c.kind === 'tick') return { ok: true, raw: 'x' };
  if (c.kind === 'text') return { ok: true, raw: /^\d+(\.\d+)?$/.test(t) ? Number(t) : t };
  let n = toNumber(t);
  if (Number.isNaN(n)) return { ok: false, why: `${c.label} takes a number.` };
  // 0.214, as another app might copy it.
  if (c.kind === 'percent' && n > 0 && n <= 1) n = Number((n * 100).toFixed(6));
  const { min, max } = c.def ?? { min: -Infinity, max: Infinity };
  if (n < min || n > max) return { ok: false, why: `${c.label} is between ${min} and ${max}${c.unit ? (c.unit === '%' ? '%' : ` ${c.unit}`) : ''}.` };
  return { ok: true, raw: c.kind === 'percent' && fraction ? Number((n / 100).toFixed(6)) : n };
}

/** Whether percentages near a row are held as fractions: as in the nearest filled cell of the column, else yes. */
export function fractionAt(rows: unknown[][], at: number, index: number): boolean {
  for (let d = 0; d < rows.length; d++) {
    for (const i of [at - d, at + d]) {
      const v = rows[i]?.[index];
      if (typeof v === 'number') return isFraction(v);
    }
  }
  return true;
}

/** BMI as scales show it: cut off after one decimal, not rounded. */
export const bmiOf = (kg: number, heightM: number) => Math.floor((kg / (heightM * heightM)) * 10 + 1e-6) / 10;
