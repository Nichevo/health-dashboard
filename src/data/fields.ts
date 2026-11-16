import type { ColumnRef } from './headers';

// The Tracking-tab columns the app knows about, with the header text it looks
// for by default. Any of these can be pointed at a different column from the
// Settings tab (key "column.<field>", value "Header" or "Group › Header"),
// so renaming a column in the sheet never needs a code change.

export type FieldKind = 'number' | 'time' | 'text';

export interface FieldDef {
  key: string;
  label: string;
  ref: ColumnRef;
  kind: FieldKind;
  /** The app may write this field from the Log screen. */
  loggable?: boolean;
  unit?: string;
}

export const TRACKING_FIELDS: FieldDef[] = [
  { key: 'weight', label: 'Weight', ref: { header: 'Weight (Kg)' }, kind: 'number', loggable: true, unit: 'kg' },
  { key: 'bodyFat', label: 'Body fat', ref: { header: 'BF%' }, kind: 'number', unit: '%' },
  { key: 'ketosis', label: 'Ketosis level', ref: { header: 'Ketosis Level' }, kind: 'number', loggable: true },
  { key: 'ketosisPpm', label: 'Ketosis ppm', ref: { header: 'Ketosis ppm' }, kind: 'number', loggable: true, unit: 'ppm' },
  { key: 'calories', label: 'Calories', ref: { header: 'Calories' }, kind: 'number', unit: 'kcal' },
  { key: 'carbs', label: 'Carbs', ref: { header: 'Carbs' }, kind: 'number', unit: 'g' },
  { key: 'fat', label: 'Fat', ref: { group: 'Food (Cal)', header: 'Fat' }, kind: 'number', unit: 'g' },
  { key: 'protein', label: 'Protein', ref: { group: 'Food (Cal)', header: 'Protein' }, kind: 'number', unit: 'g' },
  { key: 'mealNote', label: 'Meal note', ref: { header: 'Meal' }, kind: 'text', loggable: true },
  { key: 'fastStart', label: 'Last meal', ref: { header: 'Fast start' }, kind: 'time', loggable: true },
  { key: 'fastEnd', label: 'Broke fast', ref: { header: 'Fast end' }, kind: 'time', loggable: true },
  { key: 'fastHours', label: 'Fast hours', ref: { header: 'Fast hours' }, kind: 'number', unit: 'h' },
  { key: 'histamine', label: 'Histamine points', ref: { header: 'Histamine' }, kind: 'number' },
  { key: 'histLow', label: 'Histamine low', ref: { header: 'Histamine low' }, kind: 'number' },
  { key: 'histHigh', label: 'Histamine high', ref: { header: 'Histamine high' }, kind: 'number' },
  { key: 'fodmap', label: 'FODMAP points', ref: { header: 'FODMAP' }, kind: 'number' },
  { key: 'fodmapLow', label: 'FODMAP low', ref: { header: 'FODMAP low' }, kind: 'number' },
  { key: 'fodmapHigh', label: 'FODMAP high', ref: { header: 'FODMAP high' }, kind: 'number' },
  { key: 'lactose', label: 'Lactose points', ref: { header: 'Lactose' }, kind: 'number' },
  { key: 'scoreSource', label: 'Food score source', ref: { header: 'Score source' }, kind: 'text' },
  { key: 'bpAmSys', label: 'Morning systolic', ref: { header: 'BP AM Sys' }, kind: 'number', loggable: true },
  { key: 'bpAmDia', label: 'Morning diastolic', ref: { header: 'BP AM Dia' }, kind: 'number', loggable: true },
  { key: 'bpAmPulse', label: 'Morning pulse', ref: { header: 'BP AM Pulse' }, kind: 'number', loggable: true },
  { key: 'bpPmSys', label: 'Evening systolic', ref: { header: 'BP PM Sys' }, kind: 'number', loggable: true },
  { key: 'bpPmDia', label: 'Evening diastolic', ref: { header: 'BP PM Dia' }, kind: 'number', loggable: true },
  { key: 'bpPmPulse', label: 'Evening pulse', ref: { header: 'BP PM Pulse' }, kind: 'number', loggable: true },
];

/** Strength exercises: each has a Target and an Actual column under a group label. */
export interface ExerciseDef {
  key: string;
  label: string;
  group: string;
  unit: string;
}

export const DEFAULT_EXERCISES: ExerciseDef[] = [
  { key: 'pushups', label: 'Pushups', group: 'Pushups', unit: 'reps' },
  { key: 'situps', label: 'Situps', group: 'Situps', unit: 'reps' },
  { key: 'squats', label: 'Squats', group: 'Squats', unit: 'reps' },
  { key: 'dumbbells', label: 'Dumbbells', group: 'Dumbell', unit: 'reps' },
  { key: 'plank', label: 'Plank', group: 'Plank (min)', unit: 'min' },
];

/** The group label over the supplement columns (each supplement is marked "x" when taken). */
export const DEFAULT_SUPPLEMENT_GROUP = 'Vits';
