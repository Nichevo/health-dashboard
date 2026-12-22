import type { IsoDate } from './dates';
import { TRACKING_FIELDS } from './fields';
import type { Column } from './headers';
import type { DayRow, ResolvedColumns } from './tracking';

/** What the Log screen collects. Inputs are raw strings straight from the form. */
export interface LogEntry {
  date: IsoDate;
  fields: Record<string, string>;
  exercises: Record<string, string>;
  supps: Record<string, boolean>;
  /** That day's level per exercise, written into its Target cell. */
  targets?: Record<string, number>;
  /** Dumbbell weight used, written into the exercise's Weight cell. */
  kg?: Record<string, number>;
  /** Fields and exercises you emptied on purpose: their cells are cleared. A blank that isn't listed here is left alone. */
  clear?: string[];
}

export interface CellWrite {
  column: Column;
  label: string;
  value: string | number;
}

export interface WritePlan {
  cells: CellWrite[];
  skipped: { label: string; reason: string }[];
}

/** Stops text like "=IMPORTDATA(...)" being stored as a formula. */
export function safeText(s: string): string {
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

function parseNumber(s: string): number | null {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(n) ? n : null;
}

function parseTime(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : null;
}

const isFormula = (v: unknown) => typeof v === 'string' && v.startsWith('=');

/**
 * Works out which cells to write for a Log entry. Only fields the user filled
 * in and that differ from the sheet are written; cells holding a formula are
 * never overwritten. `formulas` is the existing row read with
 * valueRenderOption=FORMULA (empty if the row is new).
 */
export function planLogWrite(entry: LogEntry, cols: ResolvedColumns, existing: DayRow | undefined, formulas: unknown[] = []): WritePlan {
  const cells: CellWrite[] = [];
  const skipped: WritePlan['skipped'] = [];

  const push = (column: Column | undefined, label: string, value: string | number, current: unknown) => {
    if (!column) {
      skipped.push({ label, reason: 'column not found in the sheet' });
      return;
    }
    if (isFormula(formulas[column.index])) {
      skipped.push({ label, reason: 'that cell holds a formula' });
      return;
    }
    if (current === value || (current == null && value === '')) return;
    cells.push({ column, label, value });
  };

  for (const def of TRACKING_FIELDS) {
    if (!def.loggable) continue;
    const input = entry.fields[def.key];
    if (input == null) continue;
    const current = existing?.f[def.key] ?? null;
    if (input.trim() === '') {
      if (entry.clear?.includes(def.key) && current != null) push(cols.fields[def.key], def.label, '', current);
      continue;
    }
    if (def.kind === 'number') {
      const n = parseNumber(input);
      if (n == null) skipped.push({ label: def.label, reason: 'not a number' });
      else push(cols.fields[def.key], def.label, n, current);
    } else if (def.kind === 'time') {
      const t = parseTime(input);
      if (t == null) skipped.push({ label: def.label, reason: 'not a time (use HH:MM)' });
      else push(cols.fields[def.key], def.label, t, current);
    } else {
      push(cols.fields[def.key], def.label, safeText(input.trim()), current);
    }
  }

  for (const e of cols.exercises) {
    const input = entry.exercises[e.def.key];
    if (input == null) continue;
    if (input.trim() === '') {
      const had = existing?.ex[e.def.key]?.actual ?? null;
      if (entry.clear?.includes(e.def.key) && had != null) push(e.actual, e.def.label, '', had);
      continue;
    }
    const n = parseNumber(input);
    if (n == null) skipped.push({ label: e.def.label, reason: 'not a number' });
    else push(e.actual, e.def.label, n, existing?.ex[e.def.key]?.actual ?? null);
    const t = entry.targets?.[e.def.key];
    if (t != null && e.target) push(e.target, `${e.def.label} target`, t, existing?.ex[e.def.key]?.target ?? null);
    const kg = entry.kg?.[e.def.key];
    if (kg != null && e.weight) push(e.weight, `${e.def.label} weight`, kg, existing?.ex[e.def.key]?.kg ?? null);
  }

  for (const c of cols.supplements) {
    if (!(c.name in entry.supps)) continue;
    const want = entry.supps[c.name];
    const had = existing?.supps[c.name] ?? false;
    if (want === had) continue;
    push(c, c.name, want ? 'x' : '', had ? 'x' : null);
  }

  return { cells, skipped };
}
