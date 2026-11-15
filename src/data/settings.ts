import { isIsoDate, serialToIso, type IsoDate } from './dates';

// Personal settings live in a "Settings" tab in the user's own sheet, never in
// this code. Each row is: key | value | note.

export const SETTINGS_TAB = 'Settings';

export interface Settings {
  heightM?: number;
  goalKg?: number;
  goalPaceKgPerWeek: number;
  journeyStart?: IsoDate;
  ketoRestart?: IsoDate;
  walkTargetMin: number;
  stepsTarget: number;
  supplementGroup: string;
  /** Overrides for TRACKING_FIELDS: field key -> "Header" or "Group › Header". */
  columns: Record<string, string>;
  /** Everything else, kept so unknown keys survive a round trip. */
  raw: Record<string, string>;
}

export interface SettingSpec {
  key: string;
  label: string;
  note: string;
  kind: 'number' | 'date' | 'text';
  default?: string;
}

/** Rows the app creates in a new Settings tab. Personal values start empty. */
export const SETTING_SPECS: SettingSpec[] = [
  { key: 'height_m', label: 'Height (m)', note: 'Used for BMI', kind: 'number' },
  { key: 'goal_kg', label: 'Goal weight (kg)', note: 'Goal line and "to go" tile', kind: 'number' },
  { key: 'goal_pace_kg_week', label: 'Goal pace (kg/week)', note: 'Projected goal date', kind: 'number', default: '0.5' },
  { key: 'journey_start', label: 'Journey start', note: 'First day of the current journey', kind: 'date' },
  { key: 'keto_restart', label: 'Latest restart', note: 'Restart comparisons and tests count from here', kind: 'date' },
  { key: 'walk_target_min', label: 'Walking target (min/day)', note: 'Activity targets', kind: 'number', default: '45' },
  { key: 'steps_target', label: 'Steps target (per day)', note: 'Activity targets', kind: 'number', default: '8000' },
  { key: 'supplement_group', label: 'Supplement group label', note: 'Row-1 label over the supplement columns in Tracking', kind: 'text', default: 'Vits' },
];

function num(v: string | undefined): number | undefined {
  if (v == null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function date(v: string | undefined): IsoDate | undefined {
  if (!v) return undefined;
  const t = v.trim();
  if (isIsoDate(t)) return t;
  if (/^\d+(\.\d+)?$/.test(t)) return serialToIso(Number(t)); // a date cell read unformatted
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // d/m/yyyy
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

export function parseSettings(rows: unknown[][]): Settings {
  const raw: Record<string, string> = {};
  for (const r of rows) {
    const key = String(r?.[0] ?? '').trim();
    if (!key || key.toLowerCase() === 'key') continue;
    raw[key] = String(r?.[1] ?? '').trim();
  }
  const columns: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (k.startsWith('column.') && v) columns[k.slice(7)] = v;
  return {
    heightM: num(raw.height_m),
    goalKg: num(raw.goal_kg),
    goalPaceKgPerWeek: num(raw.goal_pace_kg_week) ?? 0.5,
    journeyStart: date(raw.journey_start),
    ketoRestart: date(raw.keto_restart),
    walkTargetMin: num(raw.walk_target_min) ?? 45,
    stepsTarget: num(raw.steps_target) ?? 8000,
    supplementGroup: raw.supplement_group || 'Vits',
    columns,
    raw,
  };
}

export function defaultSettingsRows(): string[][] {
  return [['key', 'value', 'note'], ...SETTING_SPECS.map((s) => [s.key, s.default ?? '', s.note])];
}
