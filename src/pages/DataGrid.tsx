import type { DailyColumn } from '../data/dailyNumbers';
import { formatWithDay, formatWithYear, type IsoDate } from '../data/dates';
import { dayWidth, Grid, type GridColumn, type GridSource, type Paste } from './Grid';
import { isGap, type Daily, type Put } from './useDaily';

// Your daily numbers for all days at once, newest first, like the sheet.

/** What was pasted from somewhere else, and where. Shown before it's saved (see PastePanel). */
export interface Pasted { block: string[][]; day: IsoDate; c: DailyColumn }

const wide = (c: DailyColumn) => (c.key === 'comments' ? 280 : c.kind === 'text' ? 240 : Math.max(c.kind === 'tick' ? 64 : 76, Math.round(c.label.length * 7.7 + 24)));
const column = (c: DailyColumn): GridColumn => ({
  key: c.key, label: c.label, band: c.scale ? 'Measurements' : "Day's activity", small: c.auto ? 'auto' : c.unit ?? '', look: c.kind === 'text' || c.kind === 'tick' ? c.kind : 'number', width: wide(c), long: c.key === 'comments', auto: c.auto,
});

export function DataGrid({ d, ticked, onTick, onDay, onPasted, go }: {
  d: Daily; ticked: IsoDate[]; onTick: (day: IsoDate) => void;
  /** The day of the cell you're in. */
  onDay: (day: IsoDate) => void;
  onPasted: (p: Pasted) => void;
  /** A cell to go to: `n` changes each time it's asked for. */
  go?: { day: IsoDate; key?: string; n: number };
}) {
  const { cols, days } = d;
  const at = (r: number) => days[r] as IsoDate;
  const cell = (x: { row: string; col: string }) => ({ day: x.row, c: cols.find((c) => c.key === x.col)! });

  const paste = ({ block, r, c, own }: Paste) => {
    if (isGap(days[r])) return;
    // Days in someone else's order, or columns in the sheet's: shown first, so nothing lands on the wrong day.
    if (!own) { onPasted({ block, day: at(r), c: cols[c] }); return; }
    const cells: Put[] = [];
    block.forEach((line, i) => line.forEach((t, j) => {
      const day = days[r + i];
      const col = cols[c + j];
      if (!day || isGap(day) || !col || col.auto) return;
      const got = d.read(day, col, t);
      if (got.ok) cells.push({ day, c: col, raw: got.raw });
    }));
    const on = [...new Set(cells.map((x) => x.day))];
    const where = on.length === 1 ? formatWithDay(on[0]) : `${on.length} days`;
    if (own.cut) {
      const kept = own.cells.map(cell).filter((x) => !x.c.auto && !cells.some((y) => y.day === x.day && y.c === x.c));
      d.put('moved', `Cells moved to ${where}`, [...kept.map((x) => ({ ...x, raw: null })), ...cells]);
    } else d.put('pasted', `Pasted on ${where}`, cells);
  };

  const s: GridSource = {
    cols: cols.map(column), count: days.length, order: `${days.length} ${days[0]}`, paste,
    key: (r) => { const x = days[r]; return isGap(x) ? x.from : x; },
    name: (r) => formatWithYear(at(r)),
    line: (r) => { const x = days[r]; return isGap(x) ? `No days from ${formatWithYear(x.from)} to ${formatWithYear(x.to)}` : undefined; },
    text: (r, c) => d.text(at(r), cols[c]),
    plain: (r, c) => { const t = d.text(at(r), cols[c]); return t && cols[c].kind === 'percent' ? `${t}%` : t; },
    cls: (r, c) => (d.flag(at(r))?.cells.includes(cols[c].key) ? 'odd' : d.lacks(at(r), cols[c]) ? 'bare' : undefined),
    hint: (r, c) => d.likely(at(r)).get(cols[c].key),
    note: (r) => d.flag(at(r))?.say,
    save: (r, c, text) => d.save(at(r), cols[c], text),
    clear: (cells) => d.clear(cells.map(cell)),
    undo: d.lastDone && (() => d.undo(d.lastDone!)),
  };
  // The nearest day in the list. In a stretch without rows that's the line that says so.
  const near = go ? days.findIndex((x) => (isGap(x) ? x.from : x) <= go.day) : -1;
  const goTo = go && { r: near < 0 ? days.length - 1 : near, c: Math.max(0, cols.findIndex((c) => c.key === go.key)), n: go.n };
  return <Grid s={s} label="Daily numbers" nameLabel="Day" nameWidth={dayWidth()} ticked={new Set(ticked)} onTick={(r) => onTick(at(r))} onRow={(r) => { if (!isGap(days[r])) onDay(at(r)); }} go={goTo} />;
}
