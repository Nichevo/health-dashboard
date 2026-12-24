import type { ColumnFacts } from './tableRows';
import type { NoteWords } from '../calc/foodScores';

// A tab of the app's own in the database, for what only the sheet knew before:
// how a column shows its numbers, which cells you changed by hand, and the
// words tidied in meal notes. As a tab it's part of every backup, and each
// device hears of changes to it as with any other. The sheet doesn't have it.
//
// A row says what it's about in its first cell:
//   column | tab | place, from 0 | format | what the sheet works out itself: TRUE for the whole column, or the first row that has a formula
//   by hand | tab | place, from 0 | rows, such as "12 15-18"
//   words | what to look for | what to put
//   sums | version of the rules in calc/sheetSums.ts that the cells were worked out with

export const APP_TAB = '_app';

export type KnownColumn = Pick<ColumnFacts, 'format' | 'filled' | 'from'>;
/** By a column's place. */
export type KnownColumns = Map<number, KnownColumn>;

export interface AppFacts {
  /** By tab. */
  columns: Map<string, KnownColumns>;
  /** Rows of a column that keep what you put there, by tab and place. */
  byHand: Map<string, Map<number, Set<number>>>;
  words?: NoteWords;
  sums?: { version: number; row: number };
}

/** Rows as text: 12, 15, 16, 17 and 18 as "12 15-18". */
export function rowsAsText(rows: Iterable<number>): string {
  const out: [number, number][] = [];
  for (const n of [...rows].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && n <= last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(' ');
}

export const rowsFromText = (text: string): Set<number> => new Set(text.split(' ').flatMap((part) => {
  const [a, b = a] = part.split('-').map(Number);
  return a > 0 && b >= a ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [];
}));

export function parseAppTab(rows: unknown[][]): AppFacts {
  const facts: AppFacts = { columns: new Map(), byHand: new Map() };
  const under = <T>(all: Map<string, Map<number, T>>, tab: string, column: number, v: T) => { all.set(tab, (all.get(tab) ?? new Map<number, T>()).set(column, v)); };
  const words: NoteWords = [];
  rows.forEach(([kind, a, b, c, d] = [], i) => {
    if (kind === 'column') under(facts.columns, String(a), Number(b), { ...(c ? { format: c as ColumnFacts['format'] } : {}), ...(d === true ? { filled: true } : typeof d === 'number' ? { from: d } : {}) });
    else if (kind === 'by hand') under(facts.byHand, String(a), Number(b), rowsFromText(String(c ?? '')));
    else if (kind === 'sums') facts.sums = { version: Number(a), row: i + 1 };
    else if (kind === 'words') try { words.push([new RegExp(String(a), 'g'), String(b ?? '')]); } catch { /* not a pattern that works here */ }
  });
  if (words.length) facts.words = words;
  return facts;
}

/** The same facts as rows. */
export const appTabRows = ({ columns, byHand, words, sums }: AppFacts): (string | number | boolean)[][] => [
  ...(sums ? [['sums', sums.version]] : []),
  ...(words ?? []).map(([find, put]) => ['words', find.source, put]),
  ...[...byHand].flatMap(([tab, of]) => [...of].map(([column, rows]) => ['by hand', tab, column, rowsAsText(rows)])),
  ...[...columns].flatMap(([tab, of]) => [...of].map(([column, f]) => ['column', tab, column, f.format ?? '', ...(f.filled ? [true] : f.from ? [f.from] : [])])),
];
