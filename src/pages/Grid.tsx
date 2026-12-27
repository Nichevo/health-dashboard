import { flushSync, memo } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, TargetedClipboardEvent, TargetedKeyboardEvent, TargetedPointerEvent } from 'preact';
import { parseBlock } from '../data/pasted';
import { CellInput, type Saved } from './DataCell';

// A table to look through and type in, however long or wide: only what's in
// view is drawn. Type over any cell, Tab or Enter moves on, arrows move between
// cells, and blocks of cells can be selected (drag, or Shift with a click or an
// arrow), copied, cut, pasted and cleared.

export interface GridColumn {
  key: string;
  label: string;
  /** A second line: the unit. */
  small?: string;
  /** Written once over all columns next to each other that share it. */
  band?: string;
  look: 'number' | 'text' | 'tick';
  width: number;
  /** Takes the room that's left on a wide screen. */
  long?: boolean;
  /** Never typed in. */
  auto?: boolean;
  sorted?: 'up' | 'down';
  filtered?: boolean;
}

/** A cell by row and column key, which stays the same when the rows are put in another order. */
export interface Spot { row: string; col: string }
/** Cells by their place on the page, both ends included. */
export interface Block { r0: number; r1: number; c0: number; c1: number }
/** What was pasted: its cells, where it goes, and the cells it came from when that was here. */
export interface Paste { block: string[][]; r: number; c: number; own?: { cells: Spot[]; cut: boolean } }

export interface GridSource {
  cols: GridColumn[];
  count: number;
  /** Changes when the rows are others, or in another order. */
  order: unknown;
  key: (r: number) => string;
  /** The heading of a row. */
  name: (r: number) => string;
  text: (r: number, c: number) => string;
  /** A line across the table instead of a row with cells. */
  line?: (r: number) => string | undefined;
  auto?: (r: number, c: number) => boolean;
  cls?: (r: number, c: number) => string | undefined;
  /** Shown in grey in an empty cell: what probably goes there. */
  hint?: (r: number, c: number) => string | undefined;
  /** More about a row, for its heading. */
  note?: (r: number) => string | undefined;
  save: (r: number, c: number, text: string) => Saved;
  /** As another spreadsheet reads it best. */
  plain?: (r: number, c: number) => string;
  clear: (cells: Spot[]) => void;
  paste: (p: Paste) => void;
  undo?: () => void;
}

const ROW = 38;
const HEAD = 56;
/** Drawn above and below what's in view, so that scrolling a bit shows no blanks and the next cell is always there. */
const MORE = 8;
const WIDER = 240;

const inOrder = (a: number, b: number) => (a < b ? [a, b] : [b, a]) as [number, number];

interface RowProps {
  s: GridSource; r: number; vis: number[]; xs: number[]; fixed: number; name: string; named: boolean; ticked: boolean; sel?: [number, number];
  /** Changes when anything it shows does. */
  sig: string;
  onTick?: (r: number, shift: boolean) => void; save: (r: number, c: number, text: string) => Saved;
}

const Row = memo(function Row({ s, r, vis, xs, fixed, name, named, ticked, sel, onTick, save }: RowProps) {
  const top = { top: `${HEAD + r * ROW}px`, width: `${xs[xs.length - 1]}px` };
  const line = s.line?.(r);
  if (line != null) return <div class="g-row g-line" role="row" aria-rowindex={r + 2} data-line={r} style={top}><span role="gridcell">{line}</span></div>;
  return (
    <div class={`g-row${ticked ? ' ticked' : ''}`} role="row" aria-rowindex={r + 2} style={top}>
      <div class="g-name" role="rowheader" style={{ width: `${xs[0]}px` }} title={s.note?.(r)}>
        <label>{onTick && <input type="checkbox" checked={ticked} data-row={r} onClick={(e) => { onTick(r, e.shiftKey); e.currentTarget.checked = ticked; }} aria-label={`Select ${name}`} />}{named && <span>{name}</span>}</label>
      </div>
      {vis.map((c) => {
        const col = s.cols[c];
        const text = s.text(r, c);
        const auto = col.auto || s.auto?.(r, c);
        const cls = ['g-cell', col.look, auto && 'auto', c < fixed && 'fixed', s.cls?.(r, c), sel && c >= sel[0] && c <= sel[1] && 'sel'].filter(Boolean).join(' ');
        const label = `${col.label}, ${name}`;
        return (
          <div key={col.key} class={cls} role="gridcell" aria-colindex={c + 2} data-r={r} data-c={c} style={{ left: `${xs[c]}px`, width: `${xs[c + 1] - xs[c]}px` }}>
            {auto ? <span title={text.length > 12 ? text : undefined}>{text}</span>
              : col.look === 'tick' && /^x?$/i.test(text) ? <input type="checkbox" checked={text !== ''} aria-label={label} onChange={(e) => save(r, c, e.currentTarget.checked ? 'x' : '')} />
              : <CellInput text={text} number={col.look === 'number'} label={label} placeholder={s.hint?.(r, c)} save={(t) => save(r, c, t)} />}
          </div>
        );
      })}
    </div>
  );
}, (a, b) => a.sig === b.sig && a.vis === b.vis && a.xs === b.xs && a.r === b.r);

/** For the names of rows that are days: "Wed 30 Nov 2026" and the box in front of it. */
export const dayWidth = () => (window.innerWidth < 700 ? 150 : 176);

export function Grid({ s, nameLabel, nameWidth, fixed = 0, ticked, onTick, onTickAll, onHead, onRow, onBlock, go, label, empty }: {
  s: GridSource;
  label: string;
  /** The heading over the names of the rows. Without one there's only the box to select a row. */
  nameLabel?: string; nameWidth: number;
  /** Columns that stay in view, from the first. */
  fixed?: number;
  /** Keys of the selected rows. Without `onTick` rows can't be selected. */
  ticked?: Set<string>; onTick?: (r: number, shift: boolean) => void; onTickAll?: () => void;
  /** A heading was tapped. */
  onHead?: (c: number, at: DOMRect) => void;
  /** The row of the cell you're in. */
  onRow?: (r: number) => void;
  onBlock?: (b: Block | undefined) => void;
  /** A place to go to: `n` changes each time it's asked for. */
  go?: { r: number; c?: number; n: number };
  /** Shown when there are no rows. */
  empty?: ComponentChildren;
}) {
  const { cols, count } = s;
  const box = useRef<HTMLDivElement>(null);
  const live = useRef(s);
  live.current = s;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [win, setWin] = useState({ r0: 0, r1: 24, c0: 0, c1: 12 });
  /** The cell you're in. Its row and column stay drawn wherever you scroll to. */
  const [active, setActive] = useState<{ key: string; c: number }>();
  const places = useMemo(() => new Map(Array.from({ length: count }, (_, r) => [s.key(r), r])), [s.order, count]);
  const here = active && places.get(active.key);
  const [sel, setSel] = useState<{ r0: number; c0: number; r1: number; c1: number }>();
  const copied = useRef<{ text: string; cells: Spot[]; cut: boolean }>();
  /** Left and right move inside the text instead of between cells: after F2 or a second click. */
  const inside = useRef(false);
  const dragging = useRef<{ r: number; c: number }>();

  // Where each column starts, with the room that's left given to the long ones.
  const widths = cols.map((c) => `${c.width}${c.long ? '+' : ''}`).join(' ');
  const xs = useMemo(() => {
    const spare = Math.max(0, size.w - 2 - nameWidth - cols.reduce((sum, c) => sum + c.width, 0));
    const long = cols.filter((c) => c.long).length;
    const out = [nameWidth];
    // Without a long one, none gets much wider than it needs: numbers far apart are hard to read across.
    for (const c of cols) out.push(out[out.length - 1] + c.width + (long ? (c.long ? spare / long : 0) : Math.min(spare / cols.length, c.width * 0.6)));
    return out;
  }, [widths, nameWidth, size.w]);
  const wide = xs[xs.length - 1];
  const tall = HEAD + count * ROW;
  const bands = cols.reduce<{ name: string; from: number; to: number }[]>((all, c, i) => {
    const last = all[all.length - 1];
    if (last && last.name === (c.band ?? '')) last.to = i;
    else all.push({ name: c.band ?? '', from: i, to: i });
    return all;
  }, []).filter((b) => b.name);

  const measure = () => {
    const el = box.current;
    if (!el) return;
    const at = xs[fixed];
    // In steps, so that not every pixel of scrolling draws again.
    const r0 = Math.max(0, Math.floor(el.scrollTop / ROW / 4) * 4 - MORE);
    const r1 = Math.min(live.current.count, Math.ceil((el.scrollTop + el.clientHeight) / ROW / 4) * 4 + MORE);
    let c0 = fixed;
    while (c0 < cols.length - 1 && xs[c0 + 1] < el.scrollLeft + at - WIDER) c0++;
    let c1 = c0;
    while (c1 < cols.length && xs[c1] < el.scrollLeft + el.clientWidth + WIDER) c1++;
    setWin((w) => (w.r0 === r0 && w.r1 === r1 && w.c0 === c0 && w.c1 === c1 ? w : { r0, r1, c0, c1 }));
    setSize((z) => (z.w === el.clientWidth && z.h === el.clientHeight ? z : { w: el.clientWidth, h: el.clientHeight }));
  };
  useLayoutEffect(measure, [xs, count, size.h]);
  useEffect(() => {
    const seen = new ResizeObserver(measure);
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, [xs]);

  const visCols = [...new Set([...Array.from({ length: Math.min(fixed, cols.length) }, (_, i) => i), ...Array.from({ length: Math.max(0, Math.min(win.c1, cols.length) - win.c0) }, (_, i) => win.c0 + i), ...(active && active.c < cols.length ? [active.c] : [])])].sort((a, b) => a - b);
  const visKey = visCols.map((c) => `${c}${cols[c].key}`).join(' ');
  const vis = useMemo(() => visCols, [visKey]);
  const shown: number[] = [];
  for (let r = win.r0; r < Math.min(win.r1, count); r++) shown.push(r);
  if (here != null && (here < win.r0 || here >= win.r1)) shown.push(here);

  const block: Block | undefined = sel && (() => { const [r0, r1] = inOrder(sel.r0, sel.r1); const [c0, c1] = inOrder(sel.c0, sel.c1); return { r0, r1, c0, c1 }; })();
  const told = useRef(onBlock);
  told.current = onBlock;
  useEffect(() => told.current?.(block), [sel]);
  // Other rows on show: what was selected is gone.
  useEffect(() => setSel(undefined), [s.order]);

  const save = useRef((r: number, c: number, text: string) => live.current.save(r, c, text)).current;
  const tick = useRef(onTick);
  tick.current = onTick;
  const onTickRow = useRef((r: number, shift: boolean) => tick.current!(r, shift)).current;

  const isLine = (r: number) => s.line?.(r) != null;
  const canType = (r: number, c: number) => r >= 0 && r < count && c >= 0 && c < cols.length && !cols[c].auto && !isLine(r) && !s.auto?.(r, c);
  const cellOf = (r: number, c: number) => box.current?.querySelector<HTMLInputElement>(`[data-r="${r}"][data-c="${c}"] > input`);
  const tickOf = (r: number) => box.current?.querySelector<HTMLInputElement>(`.g-name input[data-row="${r}"]`);
  const spot = (x: EventTarget | null) => {
    const el = (x as Element | null)?.closest?.<HTMLElement>('[data-c]');
    return el ? { el, r: Number(el.dataset.r), c: Number(el.dataset.c) } : undefined;
  };
  /** Scrolls just so far that a cell is in view. */
  const reveal = (r: number, c: number) => {
    const el = box.current!;
    const y = HEAD + r * ROW;
    if (y < el.scrollTop + HEAD) el.scrollTop = y - HEAD;
    else if (y + ROW > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW - el.clientHeight + 6;
    if (c < fixed) return;
    if (xs[c] < el.scrollLeft + xs[fixed]) el.scrollLeft = xs[c] - xs[fixed];
    else if (xs[c + 1] > el.scrollLeft + el.clientWidth) el.scrollLeft = xs[c + 1] - el.clientWidth + 6;
  };
  const enter = (r: number, c: number) => {
    if (!canType(r, c)) return false;
    reveal(r, c);
    if (!cellOf(r, c)) flushSync(() => { setActive({ key: s.key(r), c }); measure(); });
    const el = cellOf(r, c);
    el?.focus({ preventScroll: matchMedia('(pointer: fine)').matches });
    return !!el;
  };
  /** The next cell to type in: along the row, then the first or last of the next one. */
  const step = (r: number, c: number, by: 1 | -1) => {
    for (let n = r * cols.length + c + by, i = 0; n >= 0 && n < count * cols.length && i < cols.length * 60; n += by, i++) {
      if (enter(Math.floor(n / cols.length), n % cols.length)) return true;
    }
    return false;
  };
  /** Up or down to the next row, left or right to the next column, over cells you can't type in. Left of the first one is the box that selects the row. */
  const nextTo = (r: number, c: number, dr: number, dc: number) => {
    for (let i = 1; i <= (dr ? 60 : cols.length); i++) {
      if (dc < 0 && c - i === -1) return tickOf(r)?.focus();
      if (c < 0 && dr) { const to = r + dr * i; if (to >= 0 && to < count && !isLine(to)) { reveal(to, 0); if (!tickOf(to)) flushSync(measure); return tickOf(to)?.focus(); } continue; }
      if (enter(r + dr * i, c + dc * i)) return;
    }
  };

  useEffect(() => {
    if (!go || go.r < 0) return;
    const el = box.current!;
    el.scrollTop = Math.max(0, go.r * ROW - (el.clientHeight - HEAD) / 2 + ROW / 2);
    if (go.c != null) reveal(go.r, go.c);
    measure();
    // On a touch screen the keyboard would jump up. Not before this drawing is done: `enter` may have to draw the cell first.
    if (!matchMedia('(pointer: fine)').matches) return;
    const soon = setTimeout(() => enter(go.r, Math.max(0, go.c ?? 0)));
    return () => clearTimeout(soon);
  }, [go?.n]);

  useEffect(() => {
    const up = () => { dragging.current = undefined; box.current?.classList.remove('dragging'); };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  const cellsIn = (b: Block): Spot[] => {
    const out: Spot[] = [];
    for (let r = b.r0; r <= Math.min(b.r1, count - 1); r++) if (!isLine(r)) for (let c = b.c0; c <= b.c1; c++) out.push({ row: s.key(r), col: cols[c].key });
    return out;
  };

  const onKeyDown = (e: TargetedKeyboardEvent<HTMLDivElement>) => {
    const at = spot(e.target);
    const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    const row = (e.target as HTMLElement).dataset.row;
    if (row && arrow && arrow[1] >= 0) { e.preventDefault(); nextTo(Number(row), -1, arrow[0], arrow[1]); return; }
    if (!at || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    const { r, c } = at;
    const el = e.target;
    if (arrow) {
      const [dr, dc] = arrow;
      if (dc && inside.current) return;
      e.preventDefault();
      if (e.shiftKey) {
        const from = sel ?? { r0: r, c0: c, r1: r, c1: c };
        const to = { r: from.r1 + dr, c: from.c1 + dc };
        if (to.r >= 0 && to.r < count && !isLine(to.r) && cols[to.c]) { setSel({ ...from, r1: to.r, c1: to.c }); reveal(to.r, to.c); }
      } else { setSel(undefined); nextTo(r, c, dr, dc); }
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      setSel(undefined);
      const went = step(r, c, e.shiftKey ? -1 : 1);
      // At the very end Tab goes on to the rest of the page, and Enter saves what you typed all the same.
      if (went || e.key === 'Enter') e.preventDefault();
      if (!went && e.key === 'Enter') { el.blur(); if (matchMedia('(pointer: fine)').matches) el.focus({ preventScroll: true }); }
    } else if (e.key === 'Escape') setSel(undefined);
    else if (e.key === 'F2') { inside.current = true; el.setSelectionRange(el.value.length, el.value.length); }
    else if (block && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); s.clear(cellsIn(block)); }
    else if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey && el.value === (el.dataset.was ?? el.value)) {
      if (s.undo) { e.preventDefault(); s.undo(); }
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) setSel(undefined);
  };

  const onCopy = (e: TargetedClipboardEvent<HTMLDivElement>, cut: boolean) => {
    if (!block) return;
    e.preventDefault();
    const lines: string[] = [];
    const say = s.plain ?? s.text;
    for (let r = block.r0; r <= Math.min(block.r1, count - 1); r++) {
      if (!isLine(r)) lines.push(Array.from({ length: block.c1 - block.c0 + 1 }, (_, i) => { const t = say(r, block.c0 + i); return /[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join('\t'));
    }
    const text = lines.join('\n');
    e.clipboardData?.setData('text/plain', text);
    copied.current = { text, cells: cellsIn(block), cut };
  };

  const onPaste = (e: TargetedClipboardEvent<HTMLDivElement>) => {
    const at = spot(e.target);
    const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '') ?? '';
    if (!at || !text) return;
    const own = copied.current?.text === text ? copied.current : undefined;
    const parts = parseBlock(text);
    if (parts.length === 1 && parts[0].length === 1 && !own) return;
    e.preventDefault();
    const [r, c] = block ? [block.r0, block.c0] : [at.r, at.c];
    s.paste({ block: parts, r, c, own });
    if (own?.cut) copied.current = undefined;
    if (own) setSel({ r0: r, c0: c, r1: Math.min(count, r + parts.length) - 1, c1: Math.min(cols.length, c + parts[0].length) - 1 });
  };

  const onDown = (e: TargetedPointerEvent<HTMLDivElement>) => {
    const at = spot(e.target);
    if (!at || e.pointerType !== 'mouse' || e.button !== 0) return;
    const here = spot(document.activeElement);
    if (e.shiftKey && here) { e.preventDefault(); setSel({ r0: here.r, c0: here.c, r1: at.r, c1: at.c }); return; }
    if (here?.el === at.el) inside.current = true;
    setSel(undefined);
    dragging.current = { r: at.r, c: at.c };
  };
  const onOver = (e: TargetedPointerEvent<HTMLDivElement>) => {
    const from = dragging.current;
    const at = from && e.buttons & 1 ? spot(e.target) : undefined;
    if (!from || !at || (!sel && at.r === from.r && at.c === from.c)) return;
    box.current?.classList.add('dragging');
    getSelection()?.removeAllRanges();
    setSel({ r0: from.r, c0: from.c, r1: at.r, c1: at.c });
  };

  const heading = (c: number) => {
    const col = cols[c];
    const inner = <><b>{col.label}{col.sorted && <i>{col.sorted === 'up' ? ' ↑' : ' ↓'}</i>}{col.filtered && <i> ●</i>}</b>{col.small && <small>{col.small}</small>}</>;
    const at = { class: ['g-head-cell', col.look, col.auto && 'auto', c < fixed && 'fixed'].filter(Boolean).join(' '), style: { left: `${xs[c]}px`, width: `${xs[c + 1] - xs[c]}px` }, title: col.label };
    const sorted = col.sorted === 'up' ? 'ascending' as const : col.sorted ? 'descending' as const : undefined;
    return <div key={col.key} role="columnheader" aria-colindex={c + 2} aria-sort={sorted} {...at}>{onHead ? <button onClick={(e) => onHead(c, e.currentTarget.getBoundingClientRect())}>{inner}</button> : <span>{inner}</span>}</div>;
  };

  return (
    <div
      class="dgrid" ref={box} role="grid" aria-label={label} aria-rowcount={count + 1} aria-colcount={cols.length + 1} style={{ '--fixed': `${xs[fixed]}px` }}
      onScroll={measure} onKeyDown={onKeyDown} onCopy={(e) => onCopy(e, false)} onCut={(e) => onCopy(e, true)} onPaste={onPaste} onPointerDown={onDown} onPointerOver={onOver}
      onFocusIn={(e) => { const at = spot(e.target); inside.current = false; if (at) { const key = s.key(at.r); setActive((a) => (a?.key === key && a.c === at.c ? a : { key, c: at.c })); onRow?.(at.r); } }}
    >
      <div class="g-all" style={{ width: `${wide}px`, height: `${tall}px` }}>
        <div class={`g-head${bands.length ? ' banded' : ''}`} role="row" aria-rowindex={1} style={{ width: `${wide}px`, height: `${HEAD}px` }}>
          <div class="g-corner" role="columnheader" style={{ width: `${xs[0]}px` }}>{nameLabel ?? (onTickAll && count > 0 && <input type="checkbox" aria-label="Select all rows on show" checked={!!ticked?.size} onClick={(e) => { onTickAll(); e.currentTarget.checked = !!ticked?.size; }} />)}</div>
          {vis.map(heading)}
          {bands.filter((b) => b.to >= win.c0 && b.from < win.c1).map((b) => <div key={b.from} class="g-band" aria-hidden="true" style={{ left: `${xs[b.from]}px`, width: `${xs[b.to + 1] - xs[b.from]}px` }}><span>{b.name}</span></div>)}
        </div>
        {shown.map((r) => {
          const line = isLine(r);
          const name = line ? '' : s.name(r);
          const on = !line && !!ticked?.has(s.key(r));
          const marks: [number, number] | undefined = block && r >= block.r0 && r <= block.r1 ? [block.c0, block.c1] : undefined;
          const sig = line ? `line ${s.line!(r)}` : JSON.stringify([name, on, marks, s.note?.(r), vis.map((c) => [s.text(r, c), cols[c].look, cols[c].auto || s.auto?.(r, c), s.cls?.(r, c), s.hint?.(r, c)])]);
          return <Row key={s.key(r)} s={s} r={r} vis={vis} xs={xs} fixed={fixed} name={name} named={nameLabel != null} ticked={on} sel={marks} sig={sig} onTick={onTick ? onTickRow : undefined} save={save} />;
        })}
      </div>
      {!count && <div class="g-none muted">{empty}</div>}
    </div>
  );
}
