import { isBlank, toNumber, type Raw, type Typed } from './dailyNumbers';
import { type IsoDate } from './dates';
import { pastedDate } from './pasted';
import { dateColumn, show, typedTime, valueIn, type TableColumn } from './tables';

// Rows from somewhere else, copied or out of a file, on their way into a table:
// which column goes where, what can't be read, and which rows are there already.

/** A column of the table that values can go to, and the names it may have elsewhere. */
export interface Goal { c: TableColumn; names: string[] }

// ---------- which column goes where ----------

/** Without its unit: "Volume (ml)" is "volume". */
const words = (s: string): string[] => s.toLowerCase().normalize('NFKD').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').match(/[a-z0-9%]+/g) ?? [];
/** What a heading of a file is remembered by. */
export const headingKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** 3 for the same name, 2 when only the unit differs, the share of the words they have in common below that. */
function likeness(a: string, b: string): number {
  if (headingKey(a) === headingKey(b)) return 3;
  const [x, y] = [words(a), words(b)];
  if (!x.length || !y.length) return 0;
  return x.join(' ') === y.join(' ') ? 2 : x.filter((w) => y.includes(w)).length / Math.max(x.length, y.length);
}

/**
 * Finds the column for each heading of a file. `picked` is what you chose for a
 * heading before ('' to leave it out). One that could be either of two is left
 * open: no match is better than a wrong one.
 */
export function matchHeadings(heads: string[], goals: Goal[], picked: Record<string, string> = {}, idOf = (g: Goal) => g.c.letter): (Goal | undefined)[] {
  const out: (Goal | undefined)[] = heads.map(() => undefined);
  const left = new Set(heads.flatMap((h, i) => (h.trim() ? [i] : [])));
  const free = new Set(goals);
  const take = (i: number, g: Goal) => { out[i] = g; left.delete(i); free.delete(g); };
  for (const i of [...left]) {
    const was = picked[headingKey(heads[i])];
    if (was == null) continue;
    const g = goals.find((x) => idOf(x) === was && free.has(x));
    if (g) take(i, g);
    else if (was === '') left.delete(i);
  }
  const pairs = [...left].flatMap((i) => goals.map((g) => ({ i, g, n: Math.max(0, ...g.names.map((x) => likeness(heads[i], x))) }))).filter((x) => x.n >= 0.5);
  const open = (test: (n: number) => boolean) => pairs.filter((x) => left.has(x.i) && free.has(x.g) && test(x.n));
  const bestFor = (i: number, list: typeof pairs) => { const mine = list.filter((x) => x.i === i); const most = Math.max(...mine.map((x) => x.n)); return mine.filter((x) => x.n === most); };
  for (const same of [true, false]) {
    for (const i of [...left]) {
      const list = open((n) => (same ? n >= 2 : n < 2));
      const best = bestFor(i, list);
      // Only when no other heading is as much like that column.
      if (best.length === 1 && (same || !list.some((x) => x.g === best[0].g && x.i !== i && x.n >= best[0].n))) take(i, best[0].g);
    }
    // "Protein" is in two bands of Tracking: the one most of the others went to.
    for (const i of same ? [...left] : []) {
      const best = bestFor(i, open((n) => n >= 2)).map(({ g }) => ({ g, n: out.filter((x) => x?.c.group === g.c.group).length })).sort((a, b) => b.n - a.n);
      if (best.length > 1 && best[0].n > best[1].n) take(i, best[0].g);
    }
  }
  return out;
}

/** Gives the table's date and time their column in the file by what's in there, when no heading said so ("Measured at"). `skip` are columns you left out before. */
export function matchDates(to: (Goal | undefined)[], lines: string[][], goals: Goal[], today: IsoDate, skip: (j: number) => boolean = () => false): (Goal | undefined)[] {
  const out = [...to];
  const date = dateColumn({ columns: goals.map((g) => g.c) });
  for (const g of goals.filter((x) => x.c === date || (x.c.kind === 'time' && goals.indexOf(x) < 3))) {
    if (out.includes(g)) continue;
    const j = out.findIndex((x, k) => {
      if (x || skip(k)) return false;
      const full = lines.slice(0, 60).map((l) => (l[k] ?? '').trim()).filter(Boolean);
      const fits = full.filter((t) => { const w = whenIn(t, today) ?? whenIn(t, today, true); return !!w && (g.c.kind === 'time' ? !w.day : !!w.day); });
      return fits.length > full.length / 2;
    });
    if (j >= 0) out[j] = g;
  }
  return out;
}

/** Whether a text is a number, day or time. */
const isValue = (t: string, today: IsoDate) => !Number.isNaN(toNumber(t)) || whenIn(t, today) != null || whenIn(t, today, true) != null;

/** Whether the first row holds headings: names of columns, or words above numbers and dates. */
export function startsWithHeadings(block: string[][], goals: Goal[], today: IsoDate): boolean {
  const first = block[0].filter((t) => t.trim());
  if (!first.length) return false;
  if (matchHeadings(first, goals).filter(Boolean).length >= first.length / 2) return true;
  return !first.some((t) => isValue(t, today)) && block[0].some((_, j) => {
    const below = block.slice(1, 20).map((r) => r[j] ?? '').filter((t) => t.trim());
    return below.length > 0 && below.every((t) => isValue(t, today));
  });
}

// ---------- what each cell says ----------

const two = (n: number) => String(n).padStart(2, '0');

/** The day and time in "2026-12-17T07:30:12Z", "17/12/2026 7:30 am", "Dec 17, 2026" or "07:30". */
export function whenIn(text: string, today: IsoDate, monthFirst = false): { day?: IsoDate; time?: string } | null {
  const t = text.trim();
  // With a time zone: what the clock said here.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s?(Z|[+-]\d{2}:?\d{2})$/i.test(t)) {
    const d = new Date(t.replace(/^(\S{10})[T ]/, '$1T').replace(/\s/g, ''));
    if (!Number.isNaN(d.getTime())) return { day: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
  }
  const m = t.match(/^(?:(.*?)(?:T|[\s,]+))?(\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d+)?(\s*[aApP]\.?[mM]\.?)?$/);
  const time = m ? `${m[2]}${(m[3] ?? '').replace(/[\s.]/g, '')}` : undefined;
  if (time && typedTime(time) == null) return null;
  const rest = m ? m[1] : t;
  if (!rest) return time ? { time } : null;
  const day = pastedDate(rest, today, monthFirst);
  return day ? { day, ...(time ? { time } : {}) } : null;
}

/** 12/17/2026 somewhere in a list of dates means that all of them have the month first. */
export function hasMonthFirst(texts: string[], today: IsoDate): boolean {
  const full = texts.filter((t) => t.trim());
  return full.some((t) => !whenIn(t, today)?.day && !!whenIn(t, today, true)?.day) && !full.some((t) => !!whenIn(t, today)?.day && !whenIn(t, today, true)?.day);
}

/** How other apps write that there's nothing. */
const NOTHING = /^(-+|–|—|n\/?a|null|none|nan)$/i;

export interface Row {
  /** Its line in what was pasted, from 1. */
  line: number;
  cells: Map<number, Raw>;
  /** The time of day beside its date, for a table that only has the date. */
  time?: string;
}
export interface Unread { line: number; c: TableColumn; text: string; why: string }

/**
 * Reads rows for the columns they go to. A cell that can't be read stays out and
 * is in `bad`. `read` is how the table reads what you type (`i` counts the rows from 0).
 */
export function readRows(lines: string[][], to: (Goal | undefined)[], read: (c: TableColumn, text: string, i: number) => Typed, today: IsoDate, from = 1): { rows: Row[]; bad: Unread[] } {
  const bad: Unread[] = [];
  const goes = to.flatMap((g, j) => (g ? [{ j, c: g.c, when: ['date', 'datetime', 'time'].includes(g.c.kind) }] : []));
  const monthFirst = new Set(goes.filter((x) => x.when && hasMonthFirst(lines.map((l) => l[x.j] ?? ''), today)).map((x) => x.j));
  const rows = lines.map((l, i): Row => {
    const row: Row = { line: i + from, cells: new Map() };
    for (const { j, c, when } of goes) {
      const text = (l[j] ?? '').trim();
      if (!text || (c.kind !== 'text' && NOTHING.test(text))) continue;
      const w = when ? whenIn(text, today, monthFirst.has(j)) : null;
      if (c.kind === 'date' && w?.time) row.time = w.time;
      const said = w && (c.kind === 'date' ? w.day : c.kind === 'time' ? w.time : w.day && w.time && `${w.day} ${w.time}`);
      const got = read(c, said || text, i);
      if (!got.ok) bad.push({ line: row.line, c, text, why: got.why });
      else if (!isBlank(got.raw)) row.cells.set(c.index, got.raw);
    }
    return row;
  });
  return { rows, bad };
}

// ---------- which rows go in ----------

/** The rows to put in: those with something in them and with a date when the table has one, the oldest first. */
export function rowsToAdd(rows: Row[], columns: TableColumn[], has: (index: number) => Raw[], today: IsoDate): { rows: Row[]; dateless: Row[]; twins: number } {
  const filled = rows.filter((r) => r.cells.size);
  const by = dateColumn({ columns });
  const dated = by ? filled.filter((r) => r.cells.has(by.index)) : filled;
  // A row that shows the same is there already. When it's in the file twice and in the table once, one more goes in.
  const used = columns.filter((c) => dated.some((r) => r.cells.has(c.index)));
  const there = new Map<string, number>();
  const shown = used.map((c) => has(c.index).map((v) => show(c, v, today)));
  for (let i = 0; i < (shown[0]?.length ?? 0); i++) { const k = shown.map((x) => x[i]).join('\u0001'); there.set(k, (there.get(k) ?? 0) + 1); }
  const fresh = dated.filter((r) => {
    const k = used.map((c) => show(c, r.cells.get(c.index), today)).join('\u0001');
    const n = there.get(k) ?? 0;
    if (n) there.set(k, n - 1);
    return !n;
  });
  const time = by?.kind === 'date' ? columns.find((c) => c.kind === 'time') : undefined;
  const at = (r: Row) => (by ? (valueIn(by, r.cells.get(by.index)) ?? 0) + (time ? valueIn(time, r.cells.get(time.index)) ?? 0 : 0) : 0);
  return { rows: fresh.map((r, i) => ({ r, i, at: at(r) })).sort((a, b) => a.at - b.at || a.i - b.i).map((x) => x.r), dateless: filled.filter((r) => !dated.includes(r)), twins: dated.length - fresh.length };
}

/** One row per day, for Tracking: when a day is there more than once, the earliest one counts. `twice` says for how many days. */
export function rowPerDay(rows: Row[], date: TableColumn): { days: Map<number, Row>; twice: number } {
  const days = new Map<number, Row>();
  const twice = new Set<number>();
  const at = (r: Row) => (r.time && typedTime(r.time)) || 0;
  for (const r of rows) {
    const n = valueIn(date, r.cells.get(date.index));
    if (n == null) continue;
    const had = days.get(n);
    if (had) twice.add(n);
    if (!had || at(r) < at(had)) days.set(n, r);
  }
  return { days, twice: twice.size };
}
