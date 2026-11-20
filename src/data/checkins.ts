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
  /** When the morning part was first saved. */
  time: string;
  /** When the midday and evening parts were saved. */
  midTime?: string;
  eveTime?: string;
  /** Answer key -> answer. Morning answers use the item key; midday and evening ones add _midday / _evening. */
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
    const mid = String(get(MID_TIME) ?? '').trim();
    const eve = String(get(EVE_TIME) ?? '').trim();
    out.push({ date, time: String(get('Time') ?? '').trim(), ...(mid ? { midTime: mid } : {}), ...(eve ? { eveTime: eve } : {}), values, tags, note: String(get('Note') ?? '').trim(), row: i + 2 });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const MID_TIME = 'Midday time';
const EVE_TIME = 'Evening time';
const FIXED = ['Date', 'Time', MID_TIME, EVE_TIME, 'Tags', 'Note'];

/** The header the tab needs: what it has (in its order), plus anything missing added at the end. */
export function checkHeader(existing: string[], items: CheckItem[], when?: CheckWhen): string[] {
  const base = existing.filter(Boolean);
  const heads = when ? items.flatMap((it) => partsOf(when, it.key).map((p) => partHeader(it, p))) : items.map(headerOf);
  const usesMid = when ? items.some((it) => partsOf(when, it.key).includes('midday')) : false;
  const usesEve = when ? items.some((it) => partsOf(when, it.key).includes('evening')) || when.tags !== 'morning' : false;
  const want = ['Date', 'Time', ...heads, ...(usesMid ? [MID_TIME] : []), ...(usesEve ? [EVE_TIME] : []), 'Tags', 'Note'];
  for (const h of want) if (!base.includes(h)) base.push(h);
  return base;
}

// ---------- morning, midday and evening ----------

export type Part = 'morning' | 'midday' | 'evening';
export const PARTS: Part[] = ['morning', 'midday', 'evening'];
export const PART_LABEL: Record<Part, string> = { morning: 'Morning', midday: 'Midday', evening: 'Evening' };
/** From what hour each part is asked on Today. */
export const PART_FROM: Record<Part, number> = { morning: 0, midday: 11, evening: 17 };

/** Which part(s) of the day each question is asked in; anything not named uses `rest`. */
export interface CheckWhen {
  items: Record<string, Part[]>;
  rest: Part[];
  /** Day tags and the note. */
  tags: Part;
}

export const DEFAULT_WHEN = 'Sleep felt: morning; Mood: morning + evening; Stool: midday; Headache: morning; Day tags: evening; Everything else: evening';

const partWord = (w: string): Part | null => {
  const t = w.trim().toLowerCase();
  if (/^(morning|am|wake|waking)/.test(t)) return 'morning';
  if (/^(midday|mid-day|noon|lunch|middle|day)/.test(t)) return 'midday';
  if (/^(evening|pm|night|bed|end)/.test(t)) return 'evening';
  return null;
};

/** Reads the "when to ask" setting, e.g. "Mood: morning + evening; Stool: midday; Everything else: evening". */
export function parseWhen(setting: string | undefined): CheckWhen {
  const out: CheckWhen = { items: {}, rest: ['evening'], tags: 'evening' };
  for (const part of (setting || DEFAULT_WHEN).split(/[;\n]/)) {
    const [name, list] = part.split(':');
    if (!name || list == null) continue;
    const parts = [...new Set(list.split(/\+|,|&|\band\b/).map(partWord).filter((p): p is Part => !!p))].sort((a, b) => PARTS.indexOf(a) - PARTS.indexOf(b));
    if (!parts.length) continue;
    const n = name.trim().toLowerCase();
    if (/^(everything else|everything|the rest|rest|others|other)$/.test(n)) out.rest = parts;
    else if (/^(day tags|tags|note|tags and note)$/.test(n)) out.tags = parts[parts.length - 1];
    else out.items[slug(n)] = parts;
  }
  return out;
}

/** The parts a question is asked in. */
export const partsOf = (w: CheckWhen, key: string): Part[] => w.items[key] ?? w.rest;

/** Answer key for an item in one part: the item key in the morning, key_midday / key_evening later. */
export const partKey = (key: string, p: Part) => (p === 'morning' ? key : `${key}_${p}`);
/** Sheet column for an item in one part: its label in the morning, "Mood evening" later. */
export const partHeader = (it: Pick<CheckItem, 'label'>, p: Part) => (p === 'morning' ? headerOf(it) : `${it.label.replace(/\s*\(.*?\)/g, '')} ${p}`);

/** Items asked in one part of the day. */
export const itemsFor = (items: CheckItem[], w: CheckWhen, p: Part) => items.filter((it) => partsOf(w, it.key).includes(p));

/** The parts that ask anything, in day order. */
export const partsInUse = (items: CheckItem[], w: CheckWhen): Part[] => PARTS.filter((p) => itemsFor(items, w, p).length > 0 || w.tags === p);

/** One answer for an item that day, whichever part it came from (morning first). */
export function answerOf(c: Pick<CheckIn, 'values'>, key: string): number | undefined {
  for (const p of PARTS) {
    const v = c.values[partKey(key, p)];
    if (v != null) return v;
  }
  return undefined;
}

/** Splits an answer key into its item and part. */
export function splitKey(k: string): { key: string; part: Part } {
  const m = k.match(/^(.*)_(midday|evening)$/);
  return m ? { key: m[1], part: m[2] as Part } : { key: k, part: 'morning' };
}

export function checkInToRow(c: Omit<CheckIn, 'row'>, header: string[]): string[] {
  return header.map((h) => {
    if (h === 'Date') return c.date;
    if (h === 'Time') return c.time;
    if (h === 'Note') return c.note;
    if (h === MID_TIME) return c.midTime ?? '';
    if (h === EVE_TIME) return c.eveTime ?? '';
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

/** The part of the day to ask now: the latest one in use that has started. */
export function partNow(items: CheckItem[], w: CheckWhen, hour: number): Part {
  const used = partsInUse(items, w);
  const started = used.filter((p) => PART_FROM[p] <= hour);
  return started[started.length - 1] ?? used[0] ?? 'morning';
}
