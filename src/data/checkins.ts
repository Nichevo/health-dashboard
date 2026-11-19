import type { IsoDate } from './dates';
import { readTable, toDate, toNum } from './oura';

// The Check-ins tab: one row per morning check-in. Which items are asked comes
// from the check-in items setting; each item has its own column, added to the
// tab the first time it's saved.

export const CHECKINS_TAB = 'Check-ins';

export interface CheckItem {
  key: string;
  label: string;
  /** Lowest and highest answer, and what each end means. */
  min: number;
  max: number;
  low: string;
  high: string;
  /** Which way is better; 'middle' reads as distance from `ideal` (smaller is better). */
  better: 'higher' | 'lower' | 'middle';
  ideal?: number;
  /** Extra answer stored as 0, e.g. "None" for no stool that day. */
  skip?: string;
}

/** Items the app knows how to ask and read. Others named in the setting are asked 1-5 and saved, not read. */
export const CHECK_ITEMS: CheckItem[] = [
  { key: 'mood', label: 'Mood', min: 1, max: 5, low: 'Low', high: 'Great', better: 'higher' },
  { key: 'energy', label: 'Energy', min: 1, max: 5, low: 'Drained', high: 'Full of it', better: 'higher' },
  { key: 'hunger', label: 'Hunger', min: 1, max: 5, low: 'None', high: 'Starving', better: 'lower' },
  { key: 'digestion', label: 'Digestion', min: 1, max: 5, low: 'Bloated, sore', high: 'Comfortable', better: 'higher' },
  { key: 'sleep_felt', label: 'Sleep felt', min: 1, max: 5, low: 'Awful', high: 'Great', better: 'higher' },
  // 0 to 4; half steps typed in the sheet are kept.
  { key: 'eczema', label: 'Eczema', min: 0, max: 4, low: 'Clear', high: 'Bad flare', better: 'lower' },
  // Bristol type; 0 means none that day (kept, but not read as a type).
  { key: 'stool', label: 'Stool (Bristol)', min: 1, max: 7, low: 'Hard', high: 'Watery', better: 'middle', ideal: 4, skip: 'None' },
  { key: 'focus', label: 'Focus', min: 1, max: 5, low: 'Foggy', high: 'Sharp', better: 'higher' },
  { key: 'cravings', label: 'Cravings', min: 1, max: 5, low: 'None', high: 'Strong', better: 'lower' },
  { key: 'aches', label: 'Aches', min: 1, max: 5, low: 'None', high: 'Sore', better: 'lower' },
  { key: 'libido', label: 'Libido', min: 1, max: 5, low: 'Low', high: 'High', better: 'higher' },
  { key: 'headache', label: 'Headache', min: 1, max: 5, low: 'None', high: 'Bad', better: 'lower' },
];

export const DEFAULT_CHECK_ITEMS = CHECK_ITEMS.map((x) => x.label.replace(' (Bristol)', '')).join(', ');

const slug = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, '').trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** The items to ask, from the setting: known ones keep their scale, others are 1-5. */
export function checkItemsFrom(setting: string | undefined): CheckItem[] {
  const names = (setting || DEFAULT_CHECK_ITEMS).split(',').map((s) => s.trim()).filter(Boolean);
  const out: CheckItem[] = [];
  for (const n of names) {
    const k = slug(n);
    if (!k || out.some((x) => x.key === k)) continue;
    out.push(CHECK_ITEMS.find((x) => x.key === k || slug(x.label) === k) ?? { key: k, label: n, min: 1, max: 5, low: 'Low', high: 'High', better: 'higher' });
  }
  return out;
}

/** A sheet column header for an item: its label. */
export const headerOf = (it: Pick<CheckItem, 'label'>) => it.label;

export interface CheckIn {
  date: IsoDate;
  time: string;
  /** Item key -> answer. */
  values: Record<string, number>;
  /** Day tags, e.g. Office day, Travel. */
  tags: string[];
  note: string;
  row: number;
}

/** Every item column in the tab is read, whether or not it's asked now. */
export function parseCheckIns(rows: unknown[][]): CheckIn[] {
  const t = readTable(rows);
  const head = (rows[0] ?? []).map((c) => String(c ?? '').trim());
  const items = head.filter((h) => h && !FIXED.includes(h));
  const out: CheckIn[] = [];
  t.rows.forEach((get, i) => {
    const date = toDate(get('Date'));
    if (!date) return;
    const values: Record<string, number> = {};
    for (const h of items) {
      const v = toNum(get(h));
      if (v != null) values[slug(CHECK_ITEMS.find((x) => x.label === h)?.key ?? h)] = v;
    }
    const tags = String(get('Tags') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    out.push({ date, time: String(get('Time') ?? '').trim(), values, tags, note: String(get('Note') ?? '').trim(), row: i + 2 });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const FIXED = ['Date', 'Time', 'Tags', 'Note'];

/** The header the tab needs: what it has (in its order), plus anything missing added at the end. */
export function checkHeader(existing: string[], items: CheckItem[]): string[] {
  const base = existing.filter(Boolean);
  const want = ['Date', 'Time', ...items.map(headerOf), 'Tags', 'Note'];
  for (const h of want) if (!base.includes(h)) base.push(h);
  return base;
}

export function checkInToRow(c: Omit<CheckIn, 'row'>, header: string[]): string[] {
  return header.map((h) => {
    if (h === 'Date') return c.date;
    if (h === 'Time') return c.time;
    if (h === 'Note') return c.note;
    if (h === 'Tags') return c.tags.join(', ');
    const key = CHECK_ITEMS.find((x) => x.label === h)?.key ?? slug(h);
    const v = c.values[key];
    return v == null ? '' : String(v);
  });
}

/** Day tags offered in the check-in; more can be typed and are kept. */
export const DEFAULT_TAGS = 'Office day, Home work day, Day off, Travel, Social, Sick, Poor sleep';

export const tagsFrom = (setting: string | undefined) => (setting || DEFAULT_TAGS).split(',').map((s) => s.trim()).filter(Boolean);

/** How good an answer is on a common scale (higher is better), for outcomes. 'middle' items: minus distance from ideal. */
export function scoreOf(it: CheckItem, v: number): number {
  if (it.better === 'middle') return -Math.abs(v - (it.ideal ?? (it.min + it.max) / 2));
  return v;
}
