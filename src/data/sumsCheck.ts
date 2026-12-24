import { compareSum, sheetSums, sumTabs, type OtherAnswer, type Tabs } from '../calc/sheetSums';
import { noteWords, readFoodScores, type NoteWords } from '../calc/foodScores';
import type { Sum } from '../calc/sum';
import { batchGet, sheetTitles, tab as quoted } from '../google/sheets';
import { byNumber, call } from './database';
import { daysBetween, todayIso } from './dates';
import { columnLetter } from './headers';
import { SETTINGS_TAB, parseSettings, type Settings } from './settings';
import type { TabCopy } from './snapshot';
import type { SumsCheck, SumsFound } from '../../server/database';

// Holds what the app works out itself (calc/sheetSums.ts) against what the
// sheet's own formulas give, once a day. The database can only take over once
// these are the same. The sheet's answers are the ones used until then.

/** The words the sheet tidies in a meal note, from the formula that does it. */
async function wordsOf(sheet: string, tabs: Tabs, { foodScores }: Settings['tabs']): Promise<NoteWords | undefined> {
  const at = tabs.has(foodScores) ? readFoodScores(foodScores, tabs.get(foodScores)!)?.tidiedAt : undefined;
  if (!at) return undefined;
  const cell = `${columnLetter(at.column)}${at.row}`;
  const [got] = await batchGet(sheet, [`${quoted(foodScores)}!${cell}:${cell}`], 'FORMULA');
  const words = noteWords(String(got?.values?.[0]?.[0] ?? ''));
  return words.length ? words : undefined;
}

/** A cell's formula as seen from its own row, so that the same formula reads the same on every row. */
const formOf = (v: unknown, row: number) =>
  (typeof v === 'string' && v.startsWith('=') ? v.replace(/\b([A-Z]{1,3})(\d+)\b(?!\()/g, (_, column, n) => `${column}[${Number(n) - row}]`) : v == null || v === '' ? 'blank' : 'typed');

/** A sum with the cells where the app gets something else. */
export interface Off { sum: Sum; cells: OtherAnswer[] }

/**
 * Tells the cells you changed by hand from the others: those don't hold the
 * same formula as the rows where the app does get the sheet's answer.
 */
async function sorted(sheet: string, off: Off[]): Promise<{ byHand: Off[]; other: Off[] }> {
  const got = off.length ? await batchGet(sheet, off.map(({ sum: { tab, column } }) => `${quoted(tab)}!${columnLetter(column)}1:${columnLetter(column)}`), 'FORMULA') : [];
  const usual = off.map(({ sum, cells }, i) => {
    const form = (row: number) => formOf(got[i]?.values?.[row - 1]?.[0], row);
    const differ = new Set(cells.map((c) => c.row));
    const forms = new Set(sum.rows.filter((row) => !differ.has(row)).map(form));
    // With no row to go by, it counts as a difference.
    return new Set(cells.filter((c) => !forms.size || forms.has(form(c.row))));
  });
  const those = (other: boolean) => off.map(({ sum, cells }, i) => ({ sum, cells: cells.filter((c) => usual[i].has(c) === other) })).filter((o) => o.cells.length);
  return { byHand: those(false), other: those(true) };
}

/** Differences kept to show, and from one column: the ones nearest to today. */
const EXAMPLES = 8;
const PER_COLUMN = 2;
const short = (v: string | number | boolean) => (typeof v === 'string' ? v.slice(0, 100) : v);
/** How long it keeps going before it lets the page do something else (ms). */
const BREATH = 30;

/** What the app works out, held against the sheet. */
export interface Held {
  sums: Sum[];
  /** The words that the sheet tidies in a meal note. */
  words: NoteWords | undefined;
  /** Where the app gets something else: in cells that you changed by hand, and in others. */
  byHand: Off[];
  other: Off[];
}

/** Compares every cell. `copies` is what this device has of the sheet. Null when that has no columns the app works out too. */
export async function holdSums(sheet: string, copies: Map<string, TabCopy>): Promise<Held | null> {
  const settings = parseSettings(copies.get(SETTINGS_TAB)?.rows ?? []);
  if (!sheetSums(new Map([...copies].map(([name, c]) => [name, byNumber(c.rows)])), settings).length) return null;
  // Read again, all in one go: what this device has may be from different moments.
  const there = await sheetTitles(sheet);
  const names = sumTabs(settings.tabs).filter((n) => there.includes(n));
  const got = await batchGet(sheet, names.map((n) => `${quoted(n)}!A1:ZZ`));
  const tabs: Tabs = new Map(names.map((n, i) => [n, byNumber(got[i]?.values ?? [])]));
  const words = await wordsOf(sheet, tabs, settings.tabs);
  const sums = sheetSums(tabs, settings, words);
  const off: Off[] = [];
  let since = performance.now();
  for (const sum of sums) {
    const cells = compareSum(tabs, sum);
    if (cells.length) off.push({ sum, cells });
    if (performance.now() - since < BREATH) continue;
    await new Promise((r) => setTimeout(r));
    since = performance.now();
  }
  return { sums, words, ...(await sorted(sheet, off)) };
}

/** How many cells these are. */
export const countOff = (off: Off[]) => off.reduce((n, o) => n + o.cells.length, 0);
export const countSums = (sums: Sum[]) => sums.reduce((n, s) => n + s.rows.length, 0);

/** Compares every cell, and notes in the database how that went. Nothing happens when there's nothing to compare. */
export async function checkSums(sheet: string, copies: Map<string, TabCopy>, day = todayIso()): Promise<SumsCheck | null> {
  const held = await holdSums(sheet, copies);
  if (!held) return null;
  const far = (o: OtherAnswer) => (o.day ? Math.abs(daysBetween(day, o.day)) : 0);
  const found: SumsFound = {
    day,
    cells: countSums(held.sums),
    own: countOff(held.byHand),
    other: countOff(held.other),
    examples: held.other.flatMap(({ cells }) => [...cells].sort((a, b) => far(a) - far(b)).slice(0, PER_COLUMN)).slice(0, EXAMPLES)
      .map((o) => ({ tab: o.tab, cell: o.cell, day: o.day, column: o.name.slice(0, 200), sheet: short(o.sheet), app: short(o.app) })),
  };
  return (await call<{ sums: SumsCheck }>('sums', found)).sums;
}
