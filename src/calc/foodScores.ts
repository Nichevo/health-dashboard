import type { Cell, Rows } from '../data/database';
import { isoToSerial } from '../data/dates';
import { mean, stdev } from './stats';
import { dayIn, known, number, rounded, text, total, type Sum } from './sum';

// Histamine, FODMAP and lactose points per day, as the Food scores tab works
// them out: FatSecret's when it has the day, otherwise a rough score from the
// words in the meal note, scaled by the days that have both. The foods, their
// points and the settings are read from that tab, by their headings and labels.

/** Histamine, FODMAP and lactose: always in this order. */
const KINDS = [0, 1, 2];
/** Where FatSecret's score, its low end and its high end are, by kind, in the seven columns after the date. Lactose has no range. */
const SCORE = [0, 3, 6];
const LOW = [1, 4];
const HIGH = [2, 5];

const SCALE = /^meal-notes scale/i;
const BAND = /^meal-notes error band/i;
const LEAST = /low as share of score/i;
const MOST = /high as share of score/i;

/** What is tidied in a meal note before foods are looked for in it, in this order. */
export type NoteWords = [find: RegExp, put: string][];

function pattern(source: string, flags?: string): RegExp | null {
  try { return new RegExp(source, flags); } catch { return null; }
}

/** The words that the sheet's formula tidies: REGEXREPLACE(REGEXREPLACE(LOWER(n),"a","b"),"c","d") puts b for a, then d for c. */
export function noteWords(formula: string): NoteWords {
  const quoted = '"((?:[^"]|"")*)"';
  const from = formula.indexOf('REGEXREPLACE(');
  if (from < 0) return [];
  return [...formula.slice(from).matchAll(new RegExp(`,\\s*${quoted}\\s*,\\s*${quoted}\\s*\\)`, 'g'))].flatMap(([, find, put]): NoteWords => {
    const re = pattern(find.replace(/""/g, '"'), 'g');
    return re ? [[re, put.replace(/""/g, '"')]] : [];
  });
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The day after "from" or "to" in a label such as "Coffee per day, to 3 Mar 2020". */
function dayAfter(word: 'from' | 'to', label: string): number | null {
  const m = label.match(new RegExp(`\\b${word} (\\d{1,2}) ([a-z]{3})[a-z]* (\\d{4})`, 'i'));
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
  return m && month ? isoToSerial(`${m[3]}-${month}-${m[1]}`) : null;
}

/** How well two lists go together: the correlation, -1 to 1. */
function together(pairs: [number, number][]): number | null {
  const [ma, mb] = [mean(pairs.map((p) => p[0])), mean(pairs.map((p) => p[1]))];
  if (ma == null || mb == null) return null;
  const of = (f: (a: number, b: number) => number) => total(pairs.map(([a, b]) => f(a - ma, b - mb)));
  const both = Math.sqrt(of((a) => a * a) * of((_, b) => b * b));
  return both ? of((a, b) => a * b) / both : null;
}

export interface FoodScores {
  /** Whether a day's score comes from FatSecret, from its meal note, or isn't there. */
  source: (day: number) => 'FatSecret' | 'Meal notes' | '';
  /** A day's score, or the low or high end of where it probably is. */
  score: (day: number, kind: number, end?: 'low' | 'high') => Cell;
  /** What the tab itself works out. `note` gives a day's meal note. */
  sums: (note: (day: number) => Cell, words: NoteWords | undefined) => Sum[];
  /** The cell with the formula that tidies the notes. */
  tidiedAt: { row: number; column: number };
}

/** Reads the Food scores tab. Null when it isn't laid out as expected. `days` are the ones in Tracking, oldest first. */
export function readFoodScores(tab: string, rows: Rows, days: number[] = []): FoodScores | null {
  const order = [...rows.keys()].sort((a, b) => a - b);
  const find = (label: RegExp) => order.find((n) => label.test(text(rows.get(n)![0])));
  const at = (n: number | undefined, column: number): Cell => (n == null || column < 0 ? '' : rows.get(n)?.[column] ?? '');
  const top = find(/^setting$/i);
  const list = find(/^keyword/i);
  if (top == null || list == null) return null;

  // One row of headings for three blocks side by side: the settings, FatSecret's days, and every day with its note.
  const heads = rows.get(top)!;
  const col = (heading: RegExp, from = 0) => heads.findIndex((h, i) => i >= from && heading.test(text(h)));
  const threeOf = (of: Cell[], before: string, from = 0) => ['hist', 'fodmap', 'lact'].map((k) => of.findIndex((h, i) => i >= from && new RegExp(`^${before}${k}`, 'i').test(text(h))));
  const settings = threeOf(heads, '');
  const logDate = col(/^date$/i);
  const noteDate = col(/^date \(tracking\)$/i);
  const tidied = col(/^meal note/i, noteDate);
  if (logDate < 0 || noteDate < 0 || tidied < 0) return null;
  const beside = threeOf(heads, 'notes raw ', logDate);
  const fromNote = threeOf(heads, 'notes raw ', noteDate);

  const logDay = (n: number) => dayIn(at(n, logDate));
  const below = order.filter((n) => n > top);
  const logRows = below.filter((n) => logDay(n) != null);
  // The notes' days are Tracking's own, from the first one here on. So a new day there is one here too.
  const first = top + 1;
  const start = days.indexOf(dayIn(at(first, noteDate)) ?? NaN);
  const listed = start < 0 ? [] : days.slice(start);
  const noteDay = (n: number) => listed[n - first] ?? null;
  const noteRows = listed.map((_, i) => first + i);
  const logOn = new Map([...logRows].reverse().map((n) => [logDay(n)!, n]));
  const noteOn = new Map([...noteRows].reverse().map((n) => [noteDay(n)!, n]));

  const worth = threeOf(rows.get(list)!, '');
  const foods = below.filter((n) => n > list && at(n, 0) !== '').flatMap((n) => {
    const re = pattern(String(at(n, 0)));
    return re ? [{ re, points: worth.map((c) => number(at(n, c)) ?? 0) }] : [];
  });
  // Coffee isn't in the notes, so each day gets a usual day's worth of that time.
  const coffee = below.filter((n) => /^coffee per day/i.test(text(at(n, 0)))).map((n) => {
    const label = text(at(n, 0));
    return { from: dayAfter('from', label) ?? -Infinity, to: dayAfter('to', label) ?? Infinity, points: settings.map((c) => number(at(n, c)) ?? 0) };
  });
  const found = new Map<string, typeof foods>();
  const foodsIn = (note: string) => {
    if (!found.has(note)) found.set(note, foods.filter((f) => f.re.test(note)));
    return found.get(note)!;
  };
  const points = (note: string, day: number, kind: number) =>
    rounded(total(foodsIn(note).map((f) => f.points[kind])) + (coffee.find((c) => c.from <= day && day <= c.to)?.points[kind] ?? 0), 2);

  const setting = (label: RegExp, kind: number) => number(at(find(label), settings[kind])) ?? 0;
  const noted = (day: number, kind: number) => number(at(noteOn.get(day), fromNote[kind]));
  const logged = (day: number) => {
    const n = logOn.get(day);
    return number(at(n, logDate + 1)) == null ? undefined : (i: number) => at(n, logDate + 1 + i);
  };

  const score: FoodScores['score'] = (day, kind, end) => {
    const log = logged(day);
    if (log) return log((end === 'low' ? LOW : end === 'high' ? HIGH : SCORE)[kind]);
    const raw = noted(day, kind);
    if (raw == null) return '';
    const v = raw * setting(SCALE, kind);
    // How far off it can be: what foods are rated at least and at most, and how far notes and FatSecret are apart.
    const off = (rated: number) => Math.hypot(v * rated, setting(BAND, kind));
    return rounded(Math.max(0, end === 'low' ? v - off(1 - setting(LEAST, kind)) : end === 'high' ? v + off(setting(MOST, kind) - 1) : v), 1);
  };

  /** Days with both, as FatSecret's score and the note's. */
  const pairs = (kind: number) => logRows.flatMap((n): [number, number][] => {
    const [a, b] = [number(at(n, logDate + 1 + SCORE[kind])), number(at(n, beside[kind]))];
    return a == null || b == null ? [] : [[a, b]];
  });
  const sumOf = (i: number) => total(known(logRows.map((n) => number(at(n, logDate + 1 + i)))));
  const ratio = (a: number, b: number): Cell => (b ? a / b : '');

  const sums: FoodScores['sums'] = (note, words) => {
    const under = (column: number, of: number[], dayOf: (n: number) => number | null, work: (day: number, n: number) => Cell): Sum[] =>
      (column < 0 ? [] : [{ tab, name: text(heads[column]), column, rows: of, dayOf, work: (n) => work(dayOf(n)!, n) }]);
    const after = (label: RegExp, kinds: number[], work: (kind: number) => Cell): Sum[] => {
      const n = find(label);
      return n == null ? [] : kinds.map((kind) => ({ tab, name: text(at(n, 0)), column: settings[kind], rows: [n], work: () => work(kind) }));
    };
    return [
      ...under(noteDate, noteRows.slice(1), noteDay, (day) => day),
      ...(words ? under(tidied, noteRows, noteDay, (day) => words.reduce((t, [re, put]) => t.replace(re, put), String(note(day)).toLowerCase())) : []),
      ...KINDS.flatMap((kind) => under(fromNote[kind], noteRows, noteDay, (day, n) => (note(day) === '' ? '' : points(String(at(n, tidied)), day, kind)))),
      ...KINDS.flatMap((kind) => under(beside[kind], logRows, logDay, (day) => noted(day, kind) ?? '')),
      ...after(SCALE, KINDS, (kind) => ratio(total(pairs(kind).map((p) => p[0])), total(pairs(kind).map((p) => p[1])))),
      ...after(BAND, KINDS, (kind) => { const s = stdev(pairs(kind).map(([a, b]) => a - setting(SCALE, kind) * b)); return s == null ? '' : 1.28 * s; }),
      ...after(LEAST, [0, 1], (kind) => ratio(sumOf(LOW[kind]), sumOf(SCORE[kind]))),
      ...after(MOST, [0, 1], (kind) => ratio(sumOf(HIGH[kind]), sumOf(SCORE[kind]))),
      ...after(/^days with both/i, [0], () => pairs(0).length),
      ...after(/correlation/i, KINDS, (kind) => together(pairs(kind)) ?? ''),
    ];
  };

  return {
    source: (day) => (logged(day) ? 'FatSecret' : noted(day, 0) != null ? 'Meal notes' : ''),
    score,
    sums,
    tidiedAt: { row: first, column: noteDate },
  };
}
