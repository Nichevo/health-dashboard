import type { IsoDate } from './dates';
import { toDate, toNum } from './oura';

// Rewards live in your own Reward Centre tab: a block per year with the title
// "Rewards - 2027" above its headings. The app reads every block and changes
// only the cells of the reward you change.

export const REWARDS_TAB = 'Reward Centre';
export const REWARD_COLUMNS = ['Item', 'ItemCost', 'Required Achievement', 'Check', 'Date', 'Details'] as const;

export interface Reward {
  year: number;
  /** Empty for a line that only says what has to be done. */
  item: string;
  cost: number | null;
  /** What earns it, in words (calc/targetText.ts reads them). */
  achievement: string;
  /** Filled in once it's earned. */
  check: string;
  date: IsoDate | null;
  details: string;
  /** What is in the cell after Details, often a second link. */
  more: string;
  row: number;
}

interface Block {
  year: number;
  /** Column of the title and of Item, from 0. */
  left: number;
  /** Column of each heading, from 0. */
  at: number[];
  /** Sheet rows that can hold a reward: from the one after the headings to the last before the next block. */
  from: number;
  to: number;
}

const text = (v: unknown) => String(v ?? '').trim();
const yearIn = (v: unknown) => Number(text(v).match(/^rewards?\s*[-–]\s*(\d{4})$/i)?.[1] ?? 0);

export function rewardBlocks(rows: unknown[][]): Block[] {
  const titles: { year: number; row: number; left: number }[] = [];
  rows.forEach((r, i) => (r ?? []).forEach((v, c) => { const year = yearIn(v); if (year) titles.push({ year, row: i, left: c }); }));
  return titles.flatMap((t, i) => {
    const next = titles[i + 1]?.row;
    const head = [t.row + 1, t.row + 2].find((r) => (rows[r] ?? []).some((v) => text(v).toLowerCase() === 'required achievement'));
    if (head == null) return [];
    const names = (rows[head] ?? []).map((v) => text(v).toLowerCase());
    return [{ year: t.year, left: t.left, at: REWARD_COLUMNS.map((c) => names.indexOf(c.toLowerCase())), from: head + 2, to: next ?? Infinity }];
  });
}

export function parseRewards(rows: unknown[][]): Reward[] {
  const out: Reward[] = [];
  for (const b of rewardBlocks(rows)) {
    for (let row = b.from; row <= Math.min(b.to, rows.length); row++) {
      const r = rows[row - 1] ?? [];
      const [item, cost, achievement, check, date, details] = b.at.map((c) => (c < 0 ? null : r[c]));
      if (!text(item) && !text(achievement)) continue;
      out.push({
        year: b.year, item: text(item), cost: toNum(typeof cost === 'string' ? cost.replace(/[$\s]/g, '') : cost), achievement: text(achievement),
        check: text(check), date: toDate(date), details: text(details), more: b.at[5] < 0 ? '' : text(r[b.at[5] + 1]), row,
      });
    }
  }
  return out;
}

export const isEarned = (r: Reward) => !!r.check;

/** A change to a reward: `was` is how the app last saw it (none for a new one), `now` what it becomes (none removes it). */
export interface RewardChange {
  was?: Reward;
  now?: Omit<Reward, 'row'>;
}

export interface RewardWrite { row: number; column: number; values: (string | number)[] }

/**
 * The cells to write, worked out from the tab as it is now. A reward is found
 * by its words, because rows may have moved. A new year gets its block below
 * everything else.
 */
export function planRewards(rows: unknown[][], changes: RewardChange[]): RewardWrite[] {
  const out: RewardWrite[] = [];
  const blocks = rewardBlocks(rows);
  const now = parseRewards(rows);
  const taken = new Set(now.map((r) => r.row));
  let end = rows.length;
  while (end && !(rows[end - 1] ?? []).some((v) => text(v))) end--;
  const cells = (r: Omit<Reward, 'row'>): (string | number)[] => [r.item, r.cost ?? '', r.achievement, r.check, r.date ?? '', r.details];
  const put = (b: Block, row: number, values: (string | number)[]) => {
    b.at.forEach((column, i) => { if (column >= 0) out.push({ row, column, values: [values[i]] }); });
  };
  for (const { was, now: next } of changes) {
    let row = 0;
    if (was) {
      const same = now.filter((r) => r.year === was.year && r.item === was.item && r.achievement === was.achievement);
      const found = same.find((r) => r.row === was.row) ?? same[0];
      if (!found) throw new Error(`"${was.item || was.achievement}" isn't where it was in your ${REWARDS_TAB} tab. Refresh, then try again.`);
      row = found.row;
    }
    let b = blocks.find((x) => x.year === (next ?? was!).year);
    if (!next) {
      put(b!, row, ['', '', '', '', '', '']);
      if (was!.more) out.push({ row, column: b!.at[5] + 1, values: [''] });
      taken.delete(row);
      continue;
    }
    if (!b) {
      const left = blocks[0]?.left ?? 1;
      const title = end ? end + 2 : 2;
      out.push({ row: title, column: left, values: [`Rewards - ${next.year}`] }, { row: title + 1, column: left, values: [...REWARD_COLUMNS] });
      b = { year: next.year, left, at: REWARD_COLUMNS.map((_, i) => left + i), from: title + 2, to: Infinity };
      blocks.push(b);
      end = title + 1;
    }
    if (!row) {
      row = b.from;
      while (taken.has(row)) row++;
      // One empty row stays between a block and the next title.
      if (row >= b.to) throw new Error(`The ${b.year} block in your ${REWARDS_TAB} tab is full. Insert a few rows there, then add it again.`);
    }
    taken.add(row);
    if (b.to === Infinity) end = Math.max(end, row);
    put(b, row, cells(next));
    if (next.more !== (was?.more ?? '') && b.at[5] >= 0) out.push({ row, column: b.at[5] + 1, values: [next.more] });
  }
  return out;
}
