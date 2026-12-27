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
  /** A word for each answer from min up, shown on the buttons instead of numbers. */
  words?: string[];
}

/** Items the app knows how to ask and read. Others named in the setting are asked 1-5 and saved, not read. */
export const CHECK_ITEMS: CheckItem[] = [
  { key: 'mood', label: 'Mood', min: 1, max: 5, low: 'Low', high: 'Great', better: 'higher' },
  { key: 'energy', label: 'Energy', min: 1, max: 5, low: 'Drained', high: 'Full of it', better: 'higher' },
  { key: 'hunger', label: 'Hunger', min: 1, max: 5, low: 'None', high: 'Starving', better: 'lower' },
  { key: 'digestion', label: 'Digestion', min: 1, max: 5, low: 'Bloated, sore', high: 'Comfortable', better: 'higher' },
  { key: 'sleep_felt', label: 'Sleep felt', min: 1, max: 5, low: 'Awful', high: 'Great', better: 'higher' },
  // Water drunk during the night just gone, a sign of how thirsty you were. Not added to the day's drinks.
  { key: 'night_water', label: 'Night water', min: 0, max: 3, low: 'None', high: '2+ glasses', better: 'lower', words: ['None', 'Sips', 'A glass', '2+ glasses'] },
  // 0 to 4; half steps typed in the sheet are kept.
  { key: 'eczema', label: 'Eczema', min: 0, max: 4, low: 'Clear', high: 'Bad flare', better: 'lower' },
  // Bristol type; 0 means none that day (kept, but not read as a type).
  { key: 'stool', label: 'Stool (Bristol)', min: 1, max: 7, low: 'Hard', high: 'Watery', better: 'middle', ideal: 4, skip: 'None' },
  { key: 'focus', label: 'Focus', min: 1, max: 5, low: 'Foggy', high: 'Sharp', better: 'higher' },
  { key: 'cravings', label: 'Cravings', min: 1, max: 5, low: 'None', high: 'Strong', better: 'lower' },
  { key: 'aches', label: 'Aches', min: 1, max: 5, low: 'None', high: 'Sore', better: 'lower' },
  { key: 'libido', label: 'Libido', min: 1, max: 5, low: 'Low', high: 'High', better: 'higher' },
  { key: 'headache', label: 'Headache', min: 1, max: 5, low: 'None', high: 'Bad', better: 'lower' },
  // Sneezing, runny nose, itchy eyes… 0 to 3. Symptoms go in their own text column.
  { key: 'allergy', label: 'Allergy', min: 0, max: 3, low: 'None', high: 'Bad', better: 'lower', words: ['None', 'Mild', 'Moderate', 'Bad'] },
];

/** Items asked even when the items setting was saved before they existed; "Allergy: off" in the when setting stops one. */
const ALWAYS_ASK = ['allergy', 'night_water'];

/** Allergy symptoms offered once allergy is Mild or worse. */
export const ALLERGY_SYMPTOMS = ['Sneezing', 'Runny nose', 'Blocked nose', 'Itchy eyes', 'Itchy throat', 'Cough or wheeze'];
export const ALLERGY_SYMPTOMS_COL = 'Allergy symptoms';

/** An answer as a word where the item has words ("Mild"), else the number. */
export function answerText(it: CheckItem, v: number): string {
  if (v === 0 && it.skip) return it.skip.toLowerCase();
  const w = it.words?.[v - it.min];
  return w ? w.toLowerCase() : String(v);
}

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
  for (const k of ALWAYS_ASK) if (!out.some((x) => x.key === k)) out.push(CHECK_ITEMS.find((x) => x.key === k)!);
  return out;
}

/** A sheet column header for an item: its label. */
export const headerOf = (it: Pick<CheckItem, 'label'>) => it.label;

export interface CheckIn {
  date: IsoDate;
  /** When the morning part was first saved. */
  time: string;
  /** When the mid-morning, midday and evening parts were saved. */
  mmTime?: string;
  midTime?: string;
  eveTime?: string;
  /** Answer key -> answer. Wake-up answers use the item key; later ones add _mid_morning / _midday / _evening. */
  values: Record<string, number>;
  /** Day tags, e.g. Office day, Travel. */
  tags: string[];
  /** Allergy symptoms ticked that day, e.g. Sneezing, Itchy eyes. */
  symptoms?: string[];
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
    const mm = String(get(MM_TIME) ?? '').trim();
    const mid = String(get(MID_TIME) ?? '').trim();
    const eve = String(get(EVE_TIME) ?? '').trim();
    const symptoms = String(get(ALLERGY_SYMPTOMS_COL) ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    out.push({ date, time: String(get('Time') ?? '').trim(), ...(mm ? { mmTime: mm } : {}), ...(mid ? { midTime: mid } : {}), ...(eve ? { eveTime: eve } : {}), values, tags, ...(symptoms.length ? { symptoms } : {}), note: String(get('Note') ?? '').trim(), row: i + 2 });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const MM_TIME = 'Mid-morning time';
const MID_TIME = 'Midday time';
const EVE_TIME = 'Evening time';
const FIXED = ['Date', 'Time', MM_TIME, MID_TIME, EVE_TIME, 'Tags', 'Note', ALLERGY_SYMPTOMS_COL];

/** The header the tab needs: what it has (in its order), plus anything missing added at the end. */
export function checkHeader(existing: string[], items: CheckItem[], when?: CheckWhen): string[] {
  const base = existing.filter(Boolean);
  const heads = when ? items.flatMap((it) => partsOf(when, it.key).map((p) => partHeader(it, p))) : items.map(headerOf);
  const usesMm = when ? items.some((it) => partsOf(when, it.key).includes('mid_morning')) || when.tags === 'mid_morning' : false;
  const usesMid = when ? items.some((it) => partsOf(when, it.key).includes('midday')) : false;
  const usesEve = when ? items.some((it) => partsOf(when, it.key).includes('evening')) || when.tags !== 'morning' : false;
  const allergy = items.some((it) => it.key === 'allergy') && (!when || partsOf(when, 'allergy').length > 0);
  const want = ['Date', 'Time', ...heads, ...(allergy ? [ALLERGY_SYMPTOMS_COL] : []), ...(usesMm ? [MM_TIME] : []), ...(usesMid ? [MID_TIME] : []), ...(usesEve ? [EVE_TIME] : []), 'Tags', 'Note'];
  for (const h of want) if (!base.includes(h)) base.push(h);
  return base;
}

// ---------- wake up, mid-morning, midday and evening ----------

// 'morning' is the wake-up check-in (shown as "Wake up"); the key stays so its columns don't change.
export type Part = 'morning' | 'mid_morning' | 'midday' | 'evening';
export const PARTS: Part[] = ['morning', 'mid_morning', 'midday', 'evening'];
export const PART_LABEL: Record<Part, string> = { morning: 'Wake up', mid_morning: 'Mid-morning', midday: 'Midday', evening: 'Evening' };
/** From what hour each part is asked on Today. */
export const PART_FROM: Record<Part, number> = { morning: 0, mid_morning: 9, midday: 11, evening: 17 };
/** The word a part adds to its column names, e.g. "Headache mid-morning". */
const PART_COL: Record<Part, string> = { morning: '', mid_morning: 'mid-morning', midday: 'midday', evening: 'evening' };

/** Which part(s) of the day each question is asked in; anything not named uses `rest`. */
export interface CheckWhen {
  items: Record<string, Part[]>;
  rest: Part[];
  /** Day tags and the note. */
  tags: Part;
}

export const DEFAULT_WHEN = 'Sleep felt: wake up; Night water: wake up; Mood: wake up + evening; Headache: mid-morning; Allergy: mid-morning + evening; Stool: midday; Day tags: evening; Everything else: evening';

/** Where an item goes when the when setting doesn't name it (one saved before the item existed). */
const OWN_DEFAULT: Record<string, Part[]> = { allergy: ['mid_morning', 'evening'], night_water: ['morning'] };

const partWord = (w: string): Part | null => {
  const t = w.trim().toLowerCase();
  if (/^(mid[- ]?morning|late morning|morning tea)/.test(t)) return 'mid_morning';
  if (/^(morning|am|wake|waking|up\b|early)/.test(t)) return 'morning';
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
    // "Allergy: off" stops asking it.
    if (/^\s*(off|never|no|none)\s*$/i.test(list) && !/^(everything else|everything|the rest|rest|others|other|day tags|tags|note|tags and note)$/.test(name.trim().toLowerCase())) {
      out.items[slug(name)] = [];
      continue;
    }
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
export const partsOf = (w: CheckWhen, key: string): Part[] => w.items[key] ?? OWN_DEFAULT[key] ?? w.rest;

/** Answer key for an item in one part: the item key at wake up, key_mid_morning / key_midday / key_evening later. */
export const partKey = (key: string, p: Part) => (p === 'morning' ? key : `${key}_${p}`);
/** Sheet column for an item in one part: its label at wake up, "Headache mid-morning" or "Mood evening" later. */
export const partHeader = (it: Pick<CheckItem, 'label'>, p: Part) => (p === 'morning' ? headerOf(it) : `${it.label.replace(/\s*\(.*?\)/g, '')} ${PART_COL[p]}`);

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
  const m = k.match(/^(.*)_(mid_morning|midday|evening)$/);
  return m ? { key: m[1], part: m[2] as Part } : { key: k, part: 'morning' };
}

export function checkInToRow(c: Omit<CheckIn, 'row'>, header: string[]): string[] {
  return header.map((h) => {
    if (h === 'Date') return c.date;
    if (h === 'Time') return c.time;
    if (h === 'Note') return c.note;
    if (h === MM_TIME) return c.mmTime ?? '';
    if (h === MID_TIME) return c.midTime ?? '';
    if (h === EVE_TIME) return c.eveTime ?? '';
    if (h === 'Tags') return c.tags.join(', ');
    if (h === ALLERGY_SYMPTOMS_COL) return (c.symptoms ?? []).join(', ');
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
