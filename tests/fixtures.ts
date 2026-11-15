// Made-up sample data only. Never put real values here.
import { isoToSerial } from '../src/data/dates';

export const HEADER_ROWS: unknown[][] = [
  ['', '', 'Pushups', '', 'Plank (min)', '', 'Food (Cal)', '', '', '', 'Measures', '', '', 'Vits', '', '', 'Fasting', '', ''],
  ['', '', '', '', '', '', '', '', '', '', '', '', '', 'Daily_AM', 'Every 3_AM', '', '', '', ''],
  ['Date', 'Meal', 'Target', 'Actual', 'Target', 'Actual', 'Calories', 'Carbs', 'Protein', 'Ketosis Level', 'Weight (Kg)', 'Protein', 'BF%', 'Alpha', 'Beta', 'Gamma', 'Fast start', 'Fast end', 'Fast hours'],
];

export function dataRow(iso: string, o: { kg?: number; meal?: string; push?: number; alpha?: boolean; start?: number } = {}): unknown[] {
  return [
    isoToSerial(iso), o.meal ?? '', 40, o.push ?? '', 1.5, '', 1800, 40, 120, 3,
    o.kg ?? '', 99, 25, o.alpha ? 'x' : '', '', '', o.start ?? '', '', '',
  ];
}
