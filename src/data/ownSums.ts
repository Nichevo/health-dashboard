// The columns that your sheet worked out itself, once your own database leads:
// the app fills them in then (calc/sheetSums.ts has the rules). Whichever
// device sees a change first, works out what follows from it and saves that.
// Two devices doing it at the same moment get the same answers.

import type { Edit } from '../../server/edit';
import { SUMS_VERSION, agree, sheetSums, sumTabs, type Tabs } from '../calc/sheetSums';
import { APP_TAB, parseAppTab } from './appTab';
import { byNumber, type Cell } from './database';
import { SETTINGS_TAB, parseSettings } from './settings';

export interface WorkedOut {
  /** Cells that should hold something else by now. */
  edits: Extract<Edit, { do: 'set' }>[];
  /** The rows with those in them, of the tabs that have any. */
  rows: Map<string, unknown[][]>;
  /** Whether the app works out what's in this cell. */
  has: (tab: string, row: number, column: number) => boolean;
}

/** The last answer, and the rows it came from. Those are a new list whenever something in the tab has changed. */
let last: { from: (unknown[][] | undefined)[]; found: WorkedOut } | undefined;

/** Works out everything again from these rows, by tab name. */
export function workOut(all: ReadonlyMap<string, unknown[][]>): WorkedOut {
  const settings = parseSettings(all.get(SETTINGS_TAB) ?? []);
  const names = sumTabs(settings.tabs);
  const from = [SETTINGS_TAB, APP_TAB, ...names].map((n) => all.get(n));
  if (last && from.length === last.from.length && from.every((r, i) => r === last!.from[i])) return last.found;

  const facts = parseAppTab(all.get(APP_TAB) ?? []);
  const tabs: Tabs = new Map(names.flatMap((n) => { const rows = all.get(n); return rows ? [[n, byNumber(rows)]] : []; }));
  // Rows by tab and place, but for the cells you changed by hand: those stay as you put them.
  const mine = new Map<string, Map<number, Set<number>>>();
  const cells = new Map<string, Map<number, Map<number, Cell>>>();
  for (const { tab, column, rows, work } of sheetSums(tabs, settings, facts.words)) {
    const keep = facts.byHand.get(tab)?.get(column);
    const list = keep ? rows.filter((n) => !keep.has(n)) : rows;
    const of = mine.get(tab) ?? new Map<number, Set<number>>();
    mine.set(tab, of.set(column, new Set(list)));
    for (const n of list) {
      const now = work(n);
      const row = tabs.get(tab)!.get(n) ?? [];
      if (agree(row[column] ?? '', now)) continue;
      tabs.get(tab)!.set(n, row);
      while (row.length <= column) row.push('');
      // The ones after this may go by it.
      row[column] = now;
      const changed = cells.get(tab) ?? new Map<number, Map<number, Cell>>();
      cells.set(tab, changed.set(n, (changed.get(n) ?? new Map<number, Cell>()).set(column, now)));
    }
  }

  const has: WorkedOut['has'] = (tab, row, column) => !!mine.get(tab)?.get(column)?.has(row);
  const found: WorkedOut = { edits: [], rows: new Map(), has };
  // Another device has newer rules, so its answers stand.
  if ((facts.sums?.version ?? SUMS_VERSION) <= SUMS_VERSION) {
    for (const [tab, changed] of cells) {
      const rows = [...all.get(tab)!];
      for (const [n, of] of changed) {
        while (rows.length < n) rows.push([]);
        rows[n - 1] = tabs.get(tab)!.get(n)!;
        const first = Math.min(...of.keys());
        found.edits.push({ do: 'set', tab, row: n, first, cells: Array.from({ length: Math.max(...of.keys()) - first + 1 }, (_, i) => of.get(first + i) ?? null) });
      }
      found.rows.set(tab, rows);
    }
    if (facts.sums && facts.sums.version < SUMS_VERSION) found.edits.push({ do: 'set', tab: APP_TAB, row: facts.sums.row, first: 1, cells: [SUMS_VERSION] });
  }
  last = { from, found };
  return found;
}
