import { get, update } from 'idb-keyval';
import { SheetsError, tab, type OwnCell } from '../google/sheets';
import { batchGet, ownCells } from './source';
import { isBlank } from './dailyNumbers';
import { rowDate, todayIso } from './dates';
import { columnLetter } from './headers';
import type { Format } from './tables';

// Tabs that the app doesn't read with every refresh, such as each food you ever
// logged: read when you open them on the Data page. And what a tab itself says
// about its columns: which ones it works out, and how it shows them.

/** All rows of a tab, and when that read started (ms). */
export interface TabRead { at: number; rows: unknown[][] }

/** Kept while the app is open, because a long tab takes seconds to read. */
const kept = new Map<string, TabRead>();
const keyFor = (sheet: string, name: string) => `${sheet} ${name}`;
export const keptTab = (sheet: string, name: string): TabRead | undefined => kept.get(keyFor(sheet, name));

export async function readTab(sheet: string, name: string): Promise<TabRead> {
  const at = Date.now();
  const [got] = await batchGet(sheet, [`${tab(name)}!A1:ZZ`]);
  const read = { at, rows: got?.values ?? [] };
  kept.set(keyFor(sheet, name), read);
  return read;
}

// ---------- what the sheet says about the columns ----------

export interface ColumnFacts {
  format?: Format;
  /** One formula at the top fills in the whole column. */
  filled?: boolean;
  /** Every row from this one on has a formula of its own. */
  from?: number;
  /** Also the ones that show nothing. */
  blanks?: boolean;
}
export type TabFacts = Record<number, ColumnFacts>;

export const TABLES_KEY = 'hd.tables';
/** How long they're used before the sheet is asked again. */
const FRESH_MS = 24 * 3600_000;
type Kept = Record<string, { at: number; headings: string; facts: TabFacts }>;

/** Rows looked at, spread over the tab. */
const LOOK = 12;

/** What a few rows say about the columns: `cells` are those rows, by number. */
export function factsOf(cells: Map<number, OwnCell[]>): TabFacts {
  const rows = [...cells].sort(([a], [b]) => a - b);
  const out: TabFacts = {};
  for (let i = 0; i < Math.max(0, ...rows.map(([, r]) => r.length)); i++) {
    const own = rows.map(([row, r]) => ({ row, cell: r[i] })).filter((x): x is { row: number; cell: OwnCell } => !!x.cell);
    const full = own.filter((x) => !isBlank(x.cell.v));
    // A column that's still empty can have its format already.
    const told = full.length ? full : own;
    const formats = told.map((x) => x.cell.format).filter(Boolean);
    const format = formats.find((f) => formats.filter((x) => x === f).length > told.length / 2) as Format | undefined;
    const filled = own.some((x) => x.cell.auto === 'filled');
    // Older rows can hold plain values where newer ones have a formula.
    const lastTyped = full.map((x) => !x.cell.auto).lastIndexOf(true);
    const from = full[lastTyped + 1]?.row;
    const blanks = own.some((x) => x.row >= from && isBlank(x.cell.v) && x.cell.auto === 'formula');
    if (format || filled || from) out[i] = { ...(format ? { format } : {}), ...(filled ? { filled } : from ? { from, ...(blanks ? { blanks } : {}) } : {}) };
  }
  return out;
}

/** Whether the sheet works a cell out itself, as far as the rows looked at tell. Saving always checks the cell itself. */
export const worksOut = (f: ColumnFacts | undefined, row: number, blank: boolean): boolean => !!f && (!!f.filled || (f.from != null && row >= f.from && (!blank || !!f.blanks)));

/** Rows to look at: the first ones, the last ones with something in them, those in between, and `also`. */
export function rowsToLookAt(head: number, rows: unknown[][], also: number[] = []): number[] {
  let last = rows.length;
  while (last > head && !(rows[last - 1] ?? []).some((v) => !isBlank(v))) last--;
  const first = head + 1;
  const spread = Array.from({ length: LOOK - 4 }, (_, i) => first + Math.round(((i + 1) * (last - first)) / (LOOK - 3)));
  return [...new Set([first, first + 1, ...spread, last - 1, last, ...also])].filter((n) => n >= first && n <= Math.max(first, last)).sort((a, b) => a - b);
}

/** Also worth a look: a few of the last month's rows up to today. Days after that are often filled in ahead. */
export function lately(rows: unknown[][]): number[] {
  const today = todayIso();
  const past = rows.flatMap((r, i) => { const day = rowDate(r); return day && day <= today ? [i + 1] : []; }).slice(-31);
  return [0, 6, past.length - 2, past.length - 1].flatMap((i) => (past[i] ? [past[i]] : []));
}

/** The facts kept on this device, when the headings are still the same. `old` when it's time to look again. */
export async function keptFacts(sheet: string, name: string, headings: string): Promise<{ facts: TabFacts; old: boolean } | undefined> {
  const k = (await get<Kept>(TABLES_KEY).catch(() => undefined))?.[keyFor(sheet, name)];
  return k?.headings === headings ? { facts: k.facts, old: Date.now() - k.at > FRESH_MS } : undefined;
}

/** Looks at some rows of a tab in the sheet itself. */
export async function readFacts(sheet: string, name: string, headings: string, rows: number[], width: number): Promise<TabFacts> {
  const last = columnLetter(Math.max(0, width - 1));
  let got: OwnCell[][][] = [];
  try {
    got = await ownCells(sheet, rows.map((n) => `${tab(name)}!A${n}:${last}${n}`));
  } catch (e) {
    // A tab without room below its headings, or one that was made smaller: nothing to tell.
    if (!(e instanceof SheetsError && e.status === 400)) throw e;
  }
  const facts = factsOf(new Map(rows.map((n, i) => [n, got[i]?.[0] ?? []])));
  await update<Kept>(TABLES_KEY, (k) => ({ ...k, [keyFor(sheet, name)]: { at: Date.now(), headings, facts } })).catch(() => {});
  return facts;
}

/** Forgets the tabs read so far, for signing out. */
export const forgetTabs = () => kept.clear();
