import type { As, SeenTable } from './cells';
import { isBlank, isFraction, toNumber, type Raw, type Typed } from './dailyNumbers';
import { formatShort, formatWithDay, isoToSerial, serialToIso, todayIso, type IsoDate } from './dates';
import { columnLetter, type HeaderMap } from './headers';
import { pastedDate } from './pasted';
import { FINDINGS_TAB } from './findings';
import { SETTINGS_TAB, type Settings } from './settings';
import { TESTS_TAB } from './tests';
import { TRACKING_TAB } from './tracking';

// Any tab of the sheet as a table: where its headings are, what each column
// holds, how a cell is shown, and how what you type in it is read. The Data
// page uses this for everything besides your daily numbers.

export type Kind = 'number' | 'percent' | 'date' | 'datetime' | 'time' | 'tick' | 'text';

/** How Google says a cell is formatted. */
export type Format = 'DATE' | 'TIME' | 'DATE_TIME' | 'PERCENT' | 'NUMBER' | 'CURRENCY' | 'SCIENTIFIC' | 'TEXT';

export interface TableColumn {
  /** Its place in the sheet, from 0. */
  index: number;
  letter: string;
  /** The heading as it is, '' when it has none. */
  name: string;
  /** What to call it: the heading, or "Column H". */
  label: string;
  /** The band over several columns of Tracking, such as "Measures". */
  group: string;
  kind: Kind;
  /** Decimals shown at most. */
  places: number;
  /** Always shown with that many: 57.0 between 56.8 and 57.2. */
  even?: boolean;
  /** Nothing in it yet. */
  empty: boolean;
  /** Its dates or times are held as text, such as 2026-12-17. */
  asText?: boolean;
  /** Holds only numbers, so anything else typed there is a slip. */
  strict?: boolean;
}

export interface Table {
  /** The tab's name, with ~2 for a second table beside the first. */
  id: string;
  tab: string;
  title: string;
  /** Rows above the first one with data. */
  head: number;
  columns: TableColumn[];
  /** Another table stands beside it on the same tab. */
  beside?: boolean;
}

// ---------- which tables there are ----------

/** Your tabs in groups, the ones you add to yourself first. Tabs starting with _ are the sheet's own. */
export function tableGroups(tabs: string[], names: Settings['tabs']): { name: string; list: { tab: string; label: string }[] }[] {
  const left = new Set(tabs.filter((t) => !t.startsWith('_')));
  const take = (list: string[]) => list.filter((t) => left.delete(t)).map((tab) => ({ tab, label: tab }));
  const groups = [
    { name: 'What you keep yourself', list: take([TRACKING_TAB, names.drinks, names.fasts, names.sleepTimes, names.checkins, names.suppLog, names.exerciseLog, names.lifeEvents, names.labs, names.reviews]) },
    { name: 'From your devices and apps', list: take([names.ouraDaily, names.ouraWorkouts, ...tabs.filter((t) => /^oura\b/i.test(t)), names.foodDaily, names.foodEntries, ...tabs.filter((t) => /^fatsecret\b/i.test(t)), names.glucose, names.glucoseReadings]) },
    { name: 'Lists and settings', list: take([names.suppList, names.suppBottles, names.exerciseLevels, TESTS_TAB, FINDINGS_TAB, names.experiments, names.plan, names.roadmap, SETTINGS_TAB]) },
    { name: 'Other tabs', list: take([...left]) },
  ].filter((g) => g.list.length);
  for (const g of groups) for (const x of g.list) if (x.tab === TRACKING_TAB) x.label = 'Tracking, every column'; else if (x.tab === names.drinks && !/drink/i.test(x.tab)) x.label = `Drinks (${x.tab})`;
  return groups;
}

/** Tabs that the app or a device feed writes whole rows of, in an order of their own: no place for a column you make up. */
export function writtenWhole(tab: string, names: Settings['tabs']): boolean {
  return [names.checkins, names.suppLog, names.suppList, names.suppBottles, names.exerciseLog, names.exerciseLevels, names.reviews, names.experiments, names.plan, names.roadmap, TESTS_TAB, FINDINGS_TAB, SETTINGS_TAB,
    names.ouraDaily, names.ouraWorkouts, names.foodDaily, names.foodEntries, names.foodFeed, names.portions, names.glucoseReadings].includes(tab) || /^(oura|fatsecret|food score)\b/i.test(tab);
}

const text = (v: unknown) => String(v ?? '').trim();
const isWord = (v: unknown) => typeof v === 'string' && v.trim() !== '';

// ---------- where the headings are ----------

/** Rows looked at to find the headings. */
const TOP = 10;

/** The row with headings (from 0): the first with only words in it that is about as wide as the rows below it. */
export function headingRow(rows: unknown[][]): number {
  const filled = (r: unknown[] | undefined) => (r ?? []).filter((v) => !isBlank(v)).length;
  const wide = Math.max(0, ...rows.slice(0, TOP * 3).map(filled));
  for (let i = 0; i < Math.min(TOP, rows.length); i++) {
    const words = (rows[i] ?? []).filter(isWord).length;
    if (words && words === filled(rows[i]) && words >= wide * 0.6) return i;
  }
  return -1;
}

/** The columns that belong together: a column without a heading or anything in it stands between two tables. */
function blocks(rows: unknown[][], head: number): [first: number, last: number][] {
  const used: boolean[] = [];
  for (const r of rows.slice(Math.max(0, head))) (r ?? []).forEach((v, i) => { if (!isBlank(v)) used[i] = true; });
  const out: [number, number][] = [];
  for (let i = 0; i < used.length; i++) {
    if (!used[i]) continue;
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else out.push([i, i]);
  }
  // A note in a column of its own belongs to the table before it.
  return out.reduce<[number, number][]>((all, [a, b]) => {
    if (a === b && all.length) all[all.length - 1][1] = b;
    else all.push([a, b]);
    return all;
  }, []);
}

/** The tables on a tab, one or a few side by side. `formats` are what Google says about each column, by its place. */
export function findTables(tab: string, rows: unknown[][], formats: Map<number, Format> = new Map()): Table[] {
  const head = headingRow(rows);
  const found = blocks(rows, head);
  return found.map(([a, b], n) => {
    const columns: TableColumn[] = [];
    for (let i = a; i <= b; i++) {
      const name = text(head < 0 ? '' : rows[head]?.[i]);
      // Settings hold a bit of everything: numbers, dates and words.
      columns.push(describe(i, name, '', rows, head + 1, formats.get(i), tab === SETTINGS_TAB && name === 'value' ? 'text' : undefined));
    }
    // An unnamed column between two tables that has nothing in it was only bridged to reach a note.
    const kept = columns.filter((c) => c.name || !c.empty);
    return { id: n ? `${tab}~${n + 1}` : tab, tab, title: n && kept[0] ? `${tab}: ${kept[0].label}` : tab, head: head + 1, columns: kept, ...(found.length > 1 ? { beside: true } : {}) };
  });
}

/** Tracking, with the headings the rest of the app uses. `known` are the columns the app knows, by their place. */
export function trackingTable(map: HeaderMap, rows: unknown[][], formats: Map<number, Format> = new Map(), known: Map<number, Kind> = new Map()): Table {
  const columns = map.columns.map((c) => describe(c.index, c.name, c.group, rows, map.headerRowCount, formats.get(c.index), known.get(c.index)));
  return { id: TRACKING_TAB, tab: TRACKING_TAB, title: TRACKING_TAB, head: map.headerRowCount, columns: columns.filter((c) => c.name || !c.empty) };
}

/** Values looked at to tell what a long column holds: enough to be sure, few enough to be quick on a phone. */
const SAMPLE = 2000;
/** That many of a list at most, spread evenly over it. */
const some = <T>(list: T[], most = SAMPLE): T[] => (list.length <= most ? list : Array.from({ length: most }, (_, i) => list[Math.floor((i * list.length) / most)]));

/** `known` is what the column holds when that's sure already. */
function describe(index: number, name: string, group: string, rows: unknown[][], from: number, format?: Format, known?: Kind): TableColumn {
  const values: unknown[] = [];
  let numbers = 0;
  for (let i = from; i < rows.length; i++) {
    const v = rows[i]?.[index];
    if (isBlank(v)) continue;
    values.push(v);
    if (typeof v === 'number') numbers++;
  }
  const letter = columnLetter(index);
  const few = some(values);
  const kind = known ?? kindOf(few, name || group, format);
  const seen = few.filter((v): v is number => typeof v === 'number');
  const places = placesOf(seen, kind);
  // Per cent with one decimal, and anything else that mostly has one.
  const even = kind === 'percent' ? places > 2 : kind === 'number' && places === 1 && mostly(seen, (n) => !Number.isInteger(n), 0.4);
  return {
    index, letter, name, label: name || `Column ${letter}`, group, kind, places, ...(even ? { even } : {}), empty: !values.length,
    ...((kind === 'date' || kind === 'datetime' || kind === 'time') && values.length > numbers * 2 ? { asText: true } : {}),
    ...((kind === 'number' || kind === 'percent') && values.length && numbers === values.length ? { strict: true } : {}),
  };
}

export const asOf = (k: Kind): As => (k === 'tick' ? 'text' : k);

/** What to remember of a table with a change to its rows, to be sure later that it's still the same one. */
export function seenTable(t: Table): SeenTable {
  const first = t.columns[0].index;
  const all = Array.from({ length: t.columns[t.columns.length - 1].index - first + 1 }, (_, i) => t.columns.find((c) => c.index === first + i));
  return { head: t.head, first, names: all.map((c) => c?.name ?? ''), as: all.map((c) => asOf(c?.kind ?? 'text')), ...(t.beside ? { beside: true } : {}) };
}

// ---------- what a column holds ----------

const DAY_WORDS = /\b(date|day|week|weekstarting\w*|weekday|opened|finished|expires|since|changed|start(ed)?|end(ed)?|from|to|until|bed|bedtime|up|lights|saved|on|night)\b|_on$/i;
const TIME_WORDS = /\b(start(ed)?|end(ed)?|bed|wake|up|lights|from|until|at)\b|time/i;
/** Sheet day numbers of 1954 to 2064. */
const isDay = (n: number) => n >= 20000 && n < 60000;
const inMinutes = (n: number) => Math.abs(n * 1440 - Math.round(n * 1440)) < 1e-4;
const EPS = 1e-9;

/** "2026-12-17", "2026-12-17 21:30", "17/12/2026" or "21:30" held as text, as the sheet would count it. */
export function textSerial(v: string): { kind: 'date' | 'datetime' | 'time'; n: number } | null {
  const m = v.trim().match(/^(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))?(?:(?:^|[ T]+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m || (!m[1] && !m[4] && !m[7])) return null;
  const at = m[7] ? (Number(m[7]) * 3600 + Number(m[8]) * 60 + Number(m[9] ?? 0)) / 86400 : 0;
  if (!m[1] && !m[4]) return { kind: 'time', n: at };
  const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5], m[4]];
  const n = isoToSerial(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`);
  return Number.isFinite(n) ? { kind: m[7] ? 'datetime' : 'date', n: n + at } : null;
}

/** Nearly all of them: one slip of the finger doesn't make a column something else. */
const mostly = <T>(list: T[], test: (x: T) => boolean, share = 0.95) => list.filter(test).length >= list.length * share;

/** What a column holds, from what's in it, its heading and Google's own format when that is known. */
export function kindOf(values: unknown[], heading: string, format?: Format): Kind {
  const known = format === 'DATE' ? 'date' : format === 'DATE_TIME' ? 'datetime' : format === 'TIME' ? 'time' : format === 'PERCENT' ? 'percent' : undefined;
  if (!values.length) return known ?? (/\bdate\b/i.test(heading) ? 'date' : /^time$/i.test(heading) ? 'time' : 'text');
  if (mostly(values, (v) => typeof v === 'string' && /^x$/i.test(v.trim()), 0.9)) return 'tick';
  const numbers = values.filter((v): v is number => typeof v === 'number');
  if (numbers.length >= values.length * 0.8) {
    if (known) return known;
    if (format && format !== 'TEXT') return 'number';
    const whole = mostly(numbers, Number.isInteger);
    if (mostly(numbers, isDay) && (DAY_WORDS.test(heading) || (!whole && mostly(numbers, inMinutes)))) return whole ? 'date' : 'datetime';
    const parts = numbers.filter((n) => n > 0 && n < 1);
    if (parts.length && mostly(parts, inMinutes) && (/time/i.test(heading) || (mostly(numbers, (n) => n >= 0 && n <= 1) && (TIME_WORDS.test(heading) || new Set(parts).size > 4)))) return 'time';
    return /%|percent/i.test(heading) && mostly(numbers, isFraction) ? 'percent' : 'number';
  }
  const dated = values.map((v) => (typeof v === 'number' ? (isDay(v) && known ? known : null) : textSerial(String(v))?.kind ?? null));
  return (['date', 'datetime', 'time'] as const).find((k) => mostly(dated, (x) => x === k, 0.9)) ?? 'text';
}

/** Decimals worth showing: as many as the numbers have, but no more than two (three when all are below one). */
function placesOf(numbers: number[], kind: Kind): number {
  const most = kind === 'percent' ? 4 : numbers.every((n) => Math.abs(n) < 1) ? 3 : 2;
  let p = 0;
  for (const n of numbers) while (p < most && Math.abs(n - Number(n.toFixed(p))) > EPS) p++;
  return p;
}

// ---------- showing and reading a cell ----------

const two = (n: number) => String(n).padStart(2, '0');

/** The number behind a cell, to sort, filter and add up by: days and times as the sheet counts them, percentages as 21.4. */
export function valueIn(c: Pick<TableColumn, 'kind'>, v: Raw | undefined): number | null {
  if (isBlank(v)) return null;
  if (c.kind === 'date' || c.kind === 'datetime' || c.kind === 'time') return typeof v === 'number' ? v : textSerial(v)?.n ?? null;
  if (typeof v !== 'number') return null;
  return c.kind === 'percent' && isFraction(v) ? Number((v * 100).toFixed(6)) : v;
}

/** "Thu 17 Dec", with the year when it's another one. */
const day = (n: number, today: IsoDate) => { const iso = serialToIso(n); return `${formatWithDay(iso)}${iso.slice(0, 4) === today.slice(0, 4) ? '' : ` ${iso.slice(0, 4)}`}`; };
/** "21:30". Durations of a day and longer keep counting: 26:30. */
const clock = (n: number) => { const m = Math.round(n * 1440); return `${two(Math.floor(m / 60))}:${two(m % 60)}`; };
const trimmed = (n: number, places: number) => {
  const s = Number(n.toFixed(places));
  return String(s === 0 && n !== 0 ? Number(n.toPrecision(2)) : s);
};

/** What decides how a cell of a column shows. */
type Look = Pick<TableColumn, 'kind' | 'places' | 'even'>;

/** What a cell shows. */
export function show(c: Look, v: Raw | undefined, today: IsoDate = todayIso()): string {
  if (isBlank(v)) return '';
  const n = valueIn(c, v);
  if (n == null) {
    // A column with a bit of everything, such as the values in Settings, can hold a day too.
    if (c.kind === 'text' && typeof v === 'number') return Number.isInteger(v) && v >= 40000 && v < 60000 ? serialToIso(v) : trimmed(v, 4);
    return String(v);
  }
  if (c.kind === 'date') return isDay(n) ? day(n, today) : String(v);
  if (c.kind === 'datetime') return isDay(n) ? `${day(Math.floor(n + 1e-6), today)} ${clock((n + 1e-6) % 1)}` : String(v);
  if (c.kind === 'time') return n < 0 || n > 100 || (n >= 1 && Number.isInteger(n)) ? String(v) : clock(n);
  const places = c.kind === 'percent' ? Math.max(1, Math.min(2, c.places - 2)) : c.places;
  const s = c.even && Math.abs(n) >= 0.05 ? n.toFixed(places) : trimmed(n, places);
  return c.kind === 'percent' ? `${s}%` : s;
}

/** The same, as other spreadsheets read it best when it's pasted there. */
export function plain(c: Look, v: Raw | undefined): string {
  const n = valueIn(c, v);
  if (n == null || (c.kind !== 'text' && c.kind !== 'number' && c.kind !== 'percent' && c.kind !== 'time' && !isDay(n))) return show(c, v);
  if (c.kind === 'date') return serialToIso(n);
  if (c.kind === 'datetime') return `${serialToIso(n + 1e-6)} ${clock((n + 1e-6) % 1)}`;
  if (c.kind === 'percent') return `${Number(n.toPrecision(12))}%`;
  return c.kind === 'number' ? String(Number(n.toPrecision(12))) : show(c, v);
}

/** "9:05", "9.05", "905", "9 pm": a time of day as a part of the day. */
export function typedTime(s: string): number | null {
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?:[:.h]?(\d{2}))?(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let [h, min] = [Number(m[1]), Number(m[2] ?? 0)];
  if (m[4]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[4] === 'pm' ? 12 : 0); }
  return h > 23 || min > 59 || Number(m[3] ?? 0) > 59 ? null : (h * 3600 + min * 60 + Number(m[3] ?? 0)) / 86400;
}

const typedDay = (s: string, today: IsoDate): IsoDate | null => {
  const t = s.trim().toLowerCase();
  if (t === 'today') return today;
  if (t === 'yesterday') return serialToIso(isoToSerial(today) - 1);
  // 17/12: the last time that was.
  const short = t.match(/^(\d{1,2})[/.-](\d{1,2})$/);
  if (short) {
    const y = Number(today.slice(0, 4));
    const of = (year: number) => pastedDate(`${short[1]}/${short[2]}/${year}`, today);
    const iso = of(y);
    return iso && iso > today ? of(y - 1) : iso;
  }
  return pastedDate(s, today);
};

/** What you typed or pasted in a cell, as the sheet should hold it. */
export function read(c: Pick<TableColumn, 'kind' | 'label' | 'strict' | 'asText'>, typed: string, today: IsoDate = todayIso()): Typed {
  const t = typed.trim();
  if (t === '') return { ok: true, raw: null };
  const as = (n: number, words: string): Typed => ({ ok: true, raw: c.asText ? words : n });
  switch (c.kind) {
    case 'tick': return { ok: true, raw: /^(x|yes|y|true|✓)$/i.test(t) ? 'x' : t };
    case 'date': {
      const iso = typedDay(t, today);
      return iso ? as(isoToSerial(iso), iso) : { ok: false, why: `${c.label} takes a date, such as 17/12 or 17 Dec 2026.` };
    }
    case 'time': {
      const at = typedTime(t);
      return at == null ? { ok: false, why: `${c.label} takes a time, such as 21:30.` } : as(at, clock(at));
    }
    case 'datetime': {
      const m = t.match(/^(.*?\S)(?:[\s,]+|T)(\d{1,2}(?:[:.h]\d{2}(?::\d{2})?\s*(?:[ap]m)?|\s*[ap]m))$/i);
      const iso = m && typedDay(m[1].replace(/,$/, ''), today);
      const at = m && typedTime(m[2]);
      return iso && at != null ? as(isoToSerial(iso) + at, `${iso} ${clock(at)}`) : { ok: false, why: `${c.label} takes a date and a time, such as 17/12 21:30.` };
    }
    case 'number':
    case 'percent': {
      const n = toNumber(t);
      if (!Number.isNaN(n)) return { ok: true, raw: c.kind === 'percent' ? Number((n / 100).toFixed(8)) : n };
      return c.strict ? { ok: false, why: `${c.label} takes a number.` } : { ok: true, raw: t };
    }
    default: return { ok: true, raw: /^-?\d+(\.\d+)?$/.test(t) && !/^-?0\d/.test(t) && t.length < 16 ? Number(t) : t };
  }
}

// ---------- sorting and filtering ----------

interface SortKey { blank: boolean; n: number | null; s: string }
const sortKey = (c: Pick<TableColumn, 'kind'>, v: Raw | undefined): SortKey => { const n = valueIn(c, v); return { blank: isBlank(v), n, s: n == null ? text(v) : '' }; };
const inWords = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byKey = (a: SortKey, b: SortKey, down: boolean): number => {
  if (a.blank || b.blank) return a.blank ? (b.blank ? 0 : 1) : -1;
  const by = a.n != null && b.n != null ? a.n - b.n : a.n != null ? -1 : b.n != null ? 1 : inWords.compare(a.s, b.s);
  return down ? -by : by;
};

/** Lower before higher, numbers before words. Empty cells always come last, whichever way it's sorted. */
export const compareIn = (c: Pick<TableColumn, 'kind'>, a: Raw | undefined, b: Raw | undefined, down = false): number => byKey(sortKey(c, a), sortKey(c, b), down);

export interface Filter {
  /** Words that must be in it. */
  has?: string;
  /** Only cells that show one of these. */
  in?: string[];
  /** Lowest and highest, as `valueIn` counts. */
  from?: number;
  to?: number;
  /** Only filled cells, or only empty ones. */
  filled?: boolean;
}

export const isFiltering = (f: Filter | undefined): f is Filter => !!f && (!!f.has?.trim() || !!f.in?.length || f.from != null || f.to != null || f.filled != null);

/** Whether every word is somewhere in a text. A number has to be there by itself: "3 mar" isn't 2 March with 300 ml. */
export function finder(words: string): (s: string) => boolean {
  const tests = words.toLowerCase().split(/\s+/).filter(Boolean).map((w) => {
    const alone = /^\d+$/.test(w) && new RegExp(`(^|\\D)${w}(\\D|$)`);
    return (t: string) => (alone ? alone.test(t) : t.includes(w));
  });
  return (s) => { const t = s.toLowerCase(); return tests.every((has) => has(t)); };
}

export function passes(c: Look, v: Raw | undefined, f: Filter, today: IsoDate = todayIso(), has = finder(f.has ?? '')): boolean {
  if (f.filled != null && isBlank(v) === f.filled) return false;
  if (f.in?.length && !f.in.includes(show(c, v, today))) return false;
  if (f.has?.trim() && !has(show(c, v, today))) return false;
  if (f.from == null && f.to == null) return true;
  const n = valueIn(c, v);
  if (n == null) return false;
  // A date and time counts for its whole day.
  const at = c.kind === 'datetime' ? Math.floor(n + 1e-6) : n;
  return (f.from == null || at >= f.from - EPS) && (f.to == null || at <= f.to + EPS);
}

/** What a filter lets through, for the line above the table: "Drink: Coffee or Tea". */
export function sayFilter(c: Pick<TableColumn, 'kind' | 'places' | 'label'>, f: Filter, today: IsoDate = todayIso()): string {
  const say = (n: number) => (c.kind === 'date' || c.kind === 'datetime' ? `${formatShort(serialToIso(n))}${serialToIso(n).slice(0, 4) === today.slice(0, 4) ? '' : ` ${serialToIso(n).slice(0, 4)}`}` : c.kind === 'time' ? clock(n) : `${Number(n.toPrecision(12))}${c.kind === 'percent' ? '%' : ''}`);
  const dated = c.kind === 'date' || c.kind === 'datetime';
  const parts = [
    f.in?.length ? f.in.slice(0, 3).map((x) => x || 'empty').join(f.in.length > 3 ? ', ' : ' or ') + (f.in.length > 3 ? ` or ${f.in.length - 3} more` : '') : '',
    f.has?.trim() ? `has “${f.has.trim()}”` : '',
    f.from != null && f.to != null ? (f.from === f.to ? say(f.from) : `${say(f.from)} to ${say(f.to)}`) : f.from != null ? `${dated ? 'from' : 'at least'} ${say(f.from)}` : f.to != null ? `${dated ? 'up to' : 'at most'} ${say(f.to)}` : '',
    f.filled == null ? '' : f.filled ? 'filled in' : 'empty',
  ].filter(Boolean);
  return `${c.label}: ${parts.join(', ')}`;
}

/** What's in a column and how often, the most used first. */
export function valuesIn(c: Look, values: (Raw | undefined)[], today: IsoDate = todayIso()): { text: string; n: number }[] {
  const n = new Map<string, number>();
  for (const v of values) { const s = show(c, v, today); n.set(s, (n.get(s) ?? 0) + 1); }
  return [...n].map(([s, k]) => ({ text: s, n: k })).sort((a, b) => b.n - a.n || a.text.localeCompare(b.text, undefined, { numeric: true }));
}

export interface Sums { filled: number; total: number; average: number; low: number; high: number }

/** The numbers of some cells taken together. Undefined when there are none. */
export function sumUp(numbers: (number | null)[]): Sums | undefined {
  const has = numbers.filter((n): n is number => n != null);
  if (!has.length) return undefined;
  const total = has.reduce((a, b) => a + b, 0);
  return { filled: has.length, total, average: total / has.length, low: has.reduce((a, b) => Math.min(a, b)), high: has.reduce((a, b) => Math.max(a, b)) };
}

// ---------- the rows on show ----------

export interface Sort { index: number; down: boolean }

const isWhen = (c: TableColumn) => c.kind === 'date' || c.kind === 'datetime';

/** The column that says which day a row is about: the first or second one. */
export const dateColumn = (t: Pick<Table, 'columns'>): TableColumn | undefined => t.columns.slice(0, 2).find(isWhen);

/** Newest first for anything with a date, else as the sheet has it. */
export function usualSort(t: Pick<Table, 'columns'>): Sort | undefined {
  const c = dateColumn(t);
  return c && { index: c.index, down: true };
}

/** What to look for, by column and in all of them (or only in those of `within`). */
export interface View { sort?: Sort; filters: Map<number, Filter>; search: string; within?: TableColumn[] }

/** The rows that pass, in order. `at` gives a cell of a row; the rows come in the sheet's order. */
export function arrange<L>(lines: L[], at: (line: L, index: number) => Raw, columns: TableColumn[], view: View, today: IsoDate = todayIso()): L[] {
  const filters = columns.flatMap((c) => { const f = view.filters.get(c.index); return isFiltering(f) ? [[c, f, finder(f.has ?? '')] as const] : []; });
  const found = view.search.trim() ? finder(view.search) : undefined;
  const kept = lines.filter((l) => filters.every(([c, f, has]) => passes(c, at(l, c.index), f, today, has))
    && (!found || found((view.within ?? columns).map((c) => show(c, at(l, c.index), today)).join(' '))));
  const by = view.sort && columns.find((c) => c.index === view.sort!.index);
  if (!by) return kept;
  const down = view.sort!.down;
  // Drinks of one day: by their time.
  const then = isWhen(by) ? columns.find((c) => c.kind === 'time') : undefined;
  return kept.map((l, i) => ({ l, i, a: sortKey(by, at(l, by.index)), b: then && sortKey(then, at(l, then.index)) }))
    .sort((x, y) => byKey(x.a, y.a, down) || (then ? byKey(x.b!, y.b!, down) : 0) || (down ? y.i - x.i : x.i - y.i)).map((x) => x.l);
}

/** What to call a row in a sentence: "Thu 17 Dec 09:30 Coffee". */
export function rowName(columns: TableColumn[], at: (index: number) => Raw, today: IsoDate = todayIso()): string {
  const first = (kinds: Kind[]) => columns.find((c) => kinds.includes(c.kind) && !isBlank(at(c.index)));
  const when = first(['date', 'datetime']);
  const time = when?.kind === 'datetime' ? undefined : first(['time']);
  const what = first(['text']);
  const parts = [when && columns.indexOf(when) < 3 ? when : undefined, time && columns.indexOf(time) < 3 ? time : undefined, what && columns.indexOf(what) < 4 ? what : undefined];
  const said = parts.filter((c): c is TableColumn => !!c).map((c) => show(c, at(c.index), today)).join(' ');
  const name = said || columns.map((c) => show(c, at(c.index), today)).find((x) => x) || 'Empty row';
  return name.length > 48 ? `${name.slice(0, 46).trimEnd()}…` : name;
}
