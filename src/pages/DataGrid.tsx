import { memo } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { TargetedClipboardEvent, TargetedKeyboardEvent, TargetedPointerEvent } from 'preact';
import type { DailyColumn, Typed } from '../data/dailyNumbers';
import { formatWithDay, type IsoDate } from '../data/dates';
import { parseBlock } from '../data/pasted';
import { CellInput } from './DataCell';
import { dayName, isGap, type Daily, type Gap, type Put } from './useDaily';

// Many days at once, newest first, like the sheet: type over any cell, Tab or
// Enter moves on, arrows move between days, and blocks of cells can be
// selected (drag, or Shift with a click or an arrow), copied, cut, pasted and cleared.

/** What was pasted from somewhere else, and where. Shown before it's saved (see PastePanel). */
export interface Pasted { block: string[][]; day: IsoDate; c: DailyColumn }

/** A block of cells by row and column number: from the cell you're in, to where the selection ends. */
interface Block { r0: number; c0: number; r1: number; c1: number }
const inOrder = (a: number, b: number) => (a < b ? [a, b] : [b, a]) as [number, number];

interface RowProps {
  r: number; day: IsoDate; name: string; cols: DailyColumn[]; texts: string[]; bare: boolean[]; bad: string[]; sel?: [number, number]; ticked: boolean; note?: string;
  /** Changes when anything above does. */
  sig: string;
  onTick: (day: IsoDate) => void; save: (day: IsoDate, c: number, text: string) => Typed;
}

const Row = memo(function Row({ r, day, name, cols, texts, bare, bad, sel, ticked, note, onTick, save }: RowProps) {
  return (
    <tr class={ticked ? 'ticked' : undefined}>
      <th scope="row"><label title={note}><input type="checkbox" checked={ticked} data-row={r} onChange={() => onTick(day)} aria-label={`Select ${name}`} /><span>{name}</span></label></th>
      {cols.map((c, i) => {
        const cls = [c.kind === 'text' || c.kind === 'tick' ? c.kind : 'n', c.auto && 'auto', bare[i] && 'bare', bad.includes(c.key) && 'odd', sel && i >= sel[0] && i <= sel[1] && 'sel', c.key === 'comments' && 'long'].filter(Boolean).join(' ');
        if (c.auto) return <td key={c.key} class={cls}>{texts[i]}</td>;
        const label = `${c.label}, ${name}`;
        if (c.kind === 'tick') return <td key={c.key} class={cls}><input type="checkbox" data-r={r} data-c={i} checked={texts[i] !== ''} aria-label={label} onChange={(e) => save(day, i, e.currentTarget.checked ? 'x' : '')} /></td>;
        return <td key={c.key} class={cls}><CellInput c={c} text={texts[i]} label={label} data-r={r} data-c={i} save={(t) => save(day, i, t)} /></td>;
      })}
    </tr>
  );
}, (a, b) => a.sig === b.sig && a.cols === b.cols);

export function DataGrid({ d, days, ticked, onTick, onDay, onPasted, go, later, earlier }: {
  d: Daily; days: (IsoDate | Gap)[]; ticked: IsoDate[]; onTick: (day: IsoDate) => void;
  /** The day of the cell you're in. */
  onDay: (day: IsoDate) => void;
  onPasted: (p: Pasted) => void;
  /** A cell to go to: `n` changes each time it's asked for. */
  go?: { day: IsoDate; key?: string; n: number };
  /** Show more days, above or below. */
  later?: () => void; earlier?: () => void;
}) {
  const { cols } = d;
  const box = useRef<HTMLDivElement>(null);
  const live = useRef(d);
  live.current = d;
  const [block, setBlock] = useState<Block>();
  const copied = useRef<{ text: string; cells: { day: IsoDate; c: DailyColumn }[]; cut: boolean }>();
  /** Left and right move inside the text instead of between cells: after F2 or a second click. */
  const inside = useRef(false);
  const dragging = useRef<{ r: number; c: number }>();

  const [r0, r1] = block ? inOrder(block.r0, block.r1) : [-1, -1];
  const [c0, c1] = block ? inOrder(block.c0, block.c1) : [-1, -1];
  const save = useRef((day: IsoDate, c: number, text: string) => live.current.type(day, live.current.cols[c], text)).current;
  const tick = useRef(onTick);
  tick.current = onTick;
  const onTickRow = useRef((day: IsoDate) => tick.current(day)).current;

  const cell = (r: number, c: number) => box.current?.querySelector<HTMLInputElement>(`input[data-r="${r}"][data-c="${c}"]`);
  const spot = (x: EventTarget | null) => {
    const el = (x as Element | null)?.closest?.<HTMLInputElement>('input[data-r]');
    return el ? { el, r: Number(el.dataset.r), c: Number(el.dataset.c) } : undefined;
  };
  const tickOf = (r: number) => box.current?.querySelector<HTMLInputElement>(`th input[data-row="${r}"]`);
  const enter = (r: number, c: number) => {
    const el = cell(r, c);
    if (!el) return false;
    el.focus();
    return true;
  };
  /** The next cell to type in: along the day, then the first or last of the next one. */
  const step = (r: number, c: number, by: 1 | -1) => {
    for (let n = r * cols.length + c + by; n >= 0 && n < days.length * cols.length; n += by) {
      if (enter(Math.floor(n / cols.length), n % cols.length)) return true;
    }
    return false;
  };
  /** Up or down to the next day, left or right to the next column, over cells you can't type in. Left of the first one is the box that selects the day. */
  const nextTo = (r: number, c: number, dr: number, dc: number) => {
    for (let i = 1; i <= Math.max(days.length, cols.length); i++) {
      if (dc < 0 && c - i === -1) return tickOf(r)?.focus();
      if (c < 0 && tickOf(r + dr * i) && dr) return tickOf(r + dr * i)!.focus();
      if (enter(r + dr * i, c + dc * i)) return;
    }
  };

  useEffect(() => {
    if (!go) return;
    const r = days.indexOf(go.day);
    // A day in a stretch without rows: the line that says so.
    if (r < 0) { box.current?.querySelector(`[data-gap="${days.filter(isGap).find((x) => x.from <= go.day && x.to >= go.day)?.from}"]`)?.scrollIntoView({ block: 'center' }); return; }
    const c = Math.max(0, go.key ? cols.findIndex((x) => x.key === go.key) : 0);
    cell(r, c)?.closest('tr')?.scrollIntoView({ block: 'center' });
    // On a touch screen the keyboard would jump up.
    if (matchMedia('(pointer: fine)').matches) enter(r, c);
  }, [go?.n, days.indexOf(go?.day ?? '') < 0]);

  // Other days on show: what was selected is gone.
  const top = days[0] && (isGap(days[0]) ? days[0].to : days[0]);
  useEffect(() => setBlock(undefined), [top]);

  useEffect(() => {
    const up = () => { dragging.current = undefined; box.current?.classList.remove('dragging'); };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  /** The selected cells that hold something you can change. */
  const chosen = () => {
    const out: { day: IsoDate; c: DailyColumn }[] = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const day = days[r]; if (day && !isGap(day)) out.push({ day, c: cols[c] }); }
    return out;
  };

  const onKeyDown = (e: TargetedKeyboardEvent<HTMLDivElement>) => {
    const at = spot(e.target);
    const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    const row = (e.target as HTMLElement).dataset.row;
    if (row && arrow && arrow[1] >= 0) { e.preventDefault(); nextTo(Number(row), -1, arrow[0], arrow[1]); return; }
    if (!at || e.isComposing) return;
    const { el, r, c } = at;
    if (arrow) {
      const [dr, dc] = arrow;
      if (dc && inside.current) return;
      e.preventDefault();
      if (e.shiftKey) {
        const from = block ?? { r0: r, c0: c, r1: r, c1: c };
        const to = { r: from.r1 + dr, c: from.c1 + dc };
        if (days[to.r] && !isGap(days[to.r]) && cols[to.c]) setBlock({ ...from, r1: to.r, c1: to.c });
      } else { setBlock(undefined); nextTo(r, c, dr, dc); }
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      setBlock(undefined);
      // At the very end Tab goes on to the rest of the page.
      if (step(r, c, e.shiftKey ? -1 : 1) || e.key === 'Enter') e.preventDefault();
    } else if (e.key === 'Escape') setBlock(undefined);
    else if (e.key === 'F2') { inside.current = true; el.setSelectionRange(el.value.length, el.value.length); }
    else if (block && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); live.current.clear(chosen()); }
    else if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey && el.value === (el.dataset.was ?? el.value)) {
      const last = live.current.lastDone;
      if (last) { e.preventDefault(); live.current.undo(last); }
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) setBlock(undefined);
  };

  const onCopy = (e: TargetedClipboardEvent<HTMLDivElement>, cut: boolean) => {
    if (!block) return;
    e.preventDefault();
    const lines: string[] = [];
    for (let r = r0; r <= r1; r++) {
      const day = days[r];
      if (!day || isGap(day)) continue;
      lines.push(cols.slice(c0, c1 + 1).map((c) => { const t = d.text(day, c); return t && c.kind === 'percent' ? `${t}%` : t; }).join('\t'));
    }
    const text = lines.join('\n');
    e.clipboardData?.setData('text/plain', text);
    copied.current = { text, cells: chosen(), cut };
  };

  const onPaste = (e: TargetedClipboardEvent<HTMLDivElement>) => {
    const at = spot(e.target);
    const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '') ?? '';
    if (!at || !text) return;
    const own = copied.current?.text === text ? copied.current : undefined;
    const parts = parseBlock(text);
    if (parts.length === 1 && parts[0].length === 1 && !own) return;
    e.preventDefault();
    const [r, c] = block ? [r0, c0] : [at.r, at.c];
    const first = days[r];
    if (isGap(first)) return;
    // Days in someone else's order, or columns in the sheet's: shown first, so nothing lands on the wrong day.
    if (!own) { onPasted({ block: parts, day: first, c: cols[c] }); return; }
    const cells: Put[] = [];
    parts.forEach((line, i) => line.forEach((t, j) => {
      const day = days[r + i];
      const col = cols[c + j];
      if (!day || isGap(day) || !col || col.auto) return;
      const got = d.read(day, col, t);
      if (got.ok) cells.push({ day, c: col, raw: got.raw });
    }));
    const on = [...new Set(cells.map((x) => x.day))];
    const where = on.length === 1 ? formatWithDay(on[0]) : `${on.length} days`;
    if (own.cut) {
      const kept = own.cells.filter((x) => !x.c.auto && !cells.some((y) => y.day === x.day && y.c === x.c));
      d.put('moved', `Cells moved to ${where}`, [...kept.map((x) => ({ ...x, raw: null })), ...cells]);
      copied.current = undefined;
    } else d.put('pasted', `Pasted on ${where}`, cells);
    setBlock({ r0: r, c0: c, r1: Math.min(days.length, r + parts.length) - 1, c1: Math.min(cols.length, c + parts[0].length) - 1 });
  };

  const onDown = (e: TargetedPointerEvent<HTMLDivElement>) => {
    const at = spot(e.target);
    if (!at || e.pointerType !== 'mouse' || e.button !== 0) return;
    const here = spot(document.activeElement);
    if (e.shiftKey && here) { e.preventDefault(); setBlock({ r0: here.r, c0: here.c, r1: at.r, c1: at.c }); return; }
    if (here?.el === at.el) inside.current = true;
    setBlock(undefined);
    dragging.current = { r: at.r, c: at.c };
  };
  const onOver = (e: TargetedPointerEvent<HTMLDivElement>) => {
    const from = dragging.current;
    if (!from || !(e.buttons & 1)) return;
    const td = (e.target as Element).closest('td');
    const tr = td?.parentElement;
    const r = tr ? Number(tr.querySelector<HTMLInputElement>('input[data-r]')?.dataset.r) : NaN;
    const c = td ? (td as HTMLTableCellElement).cellIndex - 1 : -1;
    if (Number.isNaN(r) || c < 0 || (!block && r === from.r && c === from.c)) return;
    box.current?.classList.add('dragging');
    getSelection()?.removeAllRanges();
    setBlock({ r0: from.r, c0: from.c, r1: r, c1: c });
  };

  return (
    <div
      class="dgrid" ref={box} onKeyDown={onKeyDown} onCopy={(e) => onCopy(e, false)} onCut={(e) => onCopy(e, true)} onPaste={onPaste} onPointerDown={onDown} onPointerOver={onOver}
      onFocusIn={(e) => { const at = spot(e.target); inside.current = false; const day = at && days[at.r]; if (day && !isGap(day)) onDay(day); }}
    >
      <table>
        <thead><tr><th scope="col">Day</th>{cols.map((c) => <th key={c.key} scope="col" class={[c.kind === 'text' || c.kind === 'tick' ? c.kind : 'n', c.auto && 'auto'].filter(Boolean).join(' ')}>{c.label}<small>{c.auto ? 'auto' : c.unit ?? ''}</small></th>)}</tr></thead>
        <tbody>
          {later && <tr key="later" class="gap"><td colSpan={cols.length + 1}><button class="link" onClick={later}>Show later days</button></td></tr>}
          {days.map((day, r) => {
            if (isGap(day)) return <tr key={day.from} class="gap" data-gap={day.from}><td colSpan={cols.length + 1}><span>No days in the sheet from {dayName(day.from, d.today)} to {dayName(day.to, d.today)}</span></td></tr>;
            const texts = cols.map((c) => d.text(day, c));
            const bare = cols.map((c) => d.lacks(day, c));
            const f = d.flag(day);
            const sel = r >= r0 && r <= r1 ? ([c0, c1] as [number, number]) : undefined;
            const on = ticked.includes(day);
            return (
              <Row
                key={day} r={r} day={day} name={dayName(day, d.today)} cols={cols} texts={texts} bare={bare} bad={f?.cells ?? []} sel={sel} ticked={on} note={f?.say}
                sig={JSON.stringify([r, texts, bare, f?.cells, f?.say, sel, on])} onTick={onTickRow} save={save}
              />
            );
          })}
          {earlier && <tr key="earlier" class="gap"><td colSpan={cols.length + 1}><button class="link" onClick={earlier}>Show earlier days</button></td></tr>}
        </tbody>
      </table>
    </div>
  );
}
