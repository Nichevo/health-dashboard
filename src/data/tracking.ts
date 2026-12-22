import { serialToIso, serialToTime, isIsoDate, type IsoDate } from './dates';
import { DEFAULT_EXERCISES, TRACKING_FIELDS, type ExerciseDef, type FieldDef } from './fields';
import { findColumn, parseColumnRef, type Column, type ColumnRef, type HeaderMap } from './headers';
import type { Settings } from './settings';

export const TRACKING_TAB = 'Tracking';

export type Value = number | string | null;

export interface DayRow {
  date: IsoDate;
  /** 1-based sheet row number. */
  row: number;
  f: Record<string, Value>;
  /** Exercise key -> { target, actual }. */
  ex: Record<string, { target: number | null; actual: number | null; kg?: number | null }>;
  /** Supplement column name -> taken. */
  supps: Record<string, boolean>;
}

/** Any strength work that day: a Tracking exercise, or a move added from the guide (Exercise log tab, marked in buildModel). */
export const didStrength = (d: DayRow): boolean => d.f['ex.added'] === 1 || Object.values(d.ex).some((e) => (e.actual ?? 0) > 0);

export interface ResolvedColumns {
  fields: Record<string, Column | undefined>;
  problems: { key: string; label: string; wanted: string; issue: 'missing' | 'ambiguous' }[];
  exercises: { def: ExerciseDef; target?: Column; actual?: Column; weight?: Column }[];
  supplements: Column[];
  dateColumn: Column;
}

export function fieldRef(def: FieldDef, settings: Pick<Settings, 'columns'>): ColumnRef {
  const o = settings.columns[def.key];
  return o ? parseColumnRef(o) : def.ref;
}

export function resolveColumns(map: HeaderMap, settings: Pick<Settings, 'columns' | 'supplementGroup'>): ResolvedColumns {
  const fields: Record<string, Column | undefined> = {};
  const problems: ResolvedColumns['problems'] = [];
  for (const def of TRACKING_FIELDS) {
    const ref = fieldRef(def, settings);
    const { column, ambiguous } = findColumn(map, ref);
    fields[def.key] = column;
    const wanted = ref.group ? `${ref.group} › ${ref.header}` : ref.header;
    if (!column) problems.push({ key: def.key, label: def.label, wanted, issue: 'missing' });
    else if (ambiguous) problems.push({ key: def.key, label: def.label, wanted, issue: 'ambiguous' });
  }
  const exercises = DEFAULT_EXERCISES.map((def) => ({
    def,
    target: findColumn(map, { group: def.group, header: 'Target' }).column,
    actual: findColumn(map, { group: def.group, header: 'Actual' }).column,
    weight: findColumn(map, { group: def.group, header: 'Weight' }).column,
  }));
  const g = settings.supplementGroup.trim().toLowerCase();
  const supplements = map.columns.filter((c) => c.group.trim().toLowerCase() === g && c.name);
  return { fields, problems, exercises, supplements, dateColumn: map.columns[0] };
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function readField(kind: FieldDef['kind'], v: unknown): Value {
  if (v == null || v === '') return null;
  if (kind === 'number') return toNumber(v);
  if (kind === 'time') {
    if (typeof v === 'number') return serialToTime(v);
    const s = String(v).trim();
    return /^\d{1,2}:\d{2}/.test(s) ? s.slice(0, 5).padStart(5, '0') : null;
  }
  return String(v);
}

export function readDate(v: unknown): IsoDate | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) return serialToIso(v);
  if (isIsoDate(v)) return v as IsoDate;
  return null;
}

const truthy = (v: unknown) => {
  if (v === true) return true;
  const s = String(v ?? '').trim().toLowerCase();
  return s !== '' && s !== '0' && s !== 'false' && s !== 'n' && s !== 'no';
};

/**
 * Parses Tracking data rows (read with valueRenderOption=UNFORMATTED_VALUE and
 * dateTimeRenderOption=SERIAL_NUMBER). `firstRow` is the 1-based sheet row of
 * values[0]. Rows without a valid date in column A are skipped, so blank or
 * note rows are harmless.
 */
export function parseTracking(values: unknown[][], firstRow: number, cols: ResolvedColumns): DayRow[] {
  const out: DayRow[] = [];
  values.forEach((r, i) => {
    const date = readDate(r?.[cols.dateColumn.index]);
    if (!date) return;
    const f: Record<string, Value> = {};
    for (const def of TRACKING_FIELDS) {
      const c = cols.fields[def.key];
      f[def.key] = c ? readField(def.kind, r[c.index]) : null;
    }
    const ex: DayRow['ex'] = {};
    for (const e of cols.exercises) {
      ex[e.def.key] = {
        target: e.target ? toNumber(r[e.target.index]) : null,
        actual: e.actual ? toNumber(r[e.actual.index]) : null,
        kg: e.weight ? toNumber(r[e.weight.index]) : null,
      };
    }
    const supps: Record<string, boolean> = {};
    for (const c of cols.supplements) supps[c.name] = truthy(r[c.index]);
    out.push({ date, row: firstRow + i, f, ex, supps });
  });
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return out;
}

export function num(day: DayRow | undefined, key: string): number | null {
  const v = day?.f[key];
  return typeof v === 'number' ? v : null;
}
