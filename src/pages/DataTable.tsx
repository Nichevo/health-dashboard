import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { useApp } from '../state';
import { isoToSerial, isIsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { plain, sayFilter, sumUp, valueIn, type TableColumn } from '../data/tables';
import { saveFile, toXlsx } from '../data/xlsx';
import { StatusBar } from '../ui/StatusBar';
import { ChangeBar, ChangesPanel } from './DataPanels';
import { Grid, type Block, type GridColumn, type GridSource, type Paste } from './Grid';
import { RowsPanel, type FromElsewhere } from './RowsPanel';
import { ColumnsPanel, HeadMenu, RowForm, rowsOf } from './TablePanels';
import { dayName } from './useDaily';
import { useTable, type Line, type Put, type TableNow } from './useTable';

// Any table of the sheet: to look through, put in order, filter, fix and add
// to, the way you would there.

/** The tabs that a device feed fills by itself. */
export const feedOf = (model: Model, name: string): string | undefined => {
  const n = model.settings.tabs;
  return [n.ouraDaily, n.ouraWorkouts].includes(name) || /^oura\b/i.test(name) ? 'Oura' : [n.foodDaily, n.foodEntries].includes(name) || /^fatsecret\b/i.test(name) ? 'FatSecret' : undefined;
};

let pen: CanvasRenderingContext2D | null | undefined;
/** How wide a text is on the page. */
function textWidth(s: string, bold = false): number {
  pen ??= document.createElement('canvas').getContext('2d');
  if (!pen) return s.length * 7.6;
  pen.font = `${bold ? '600 13px' : '14px'} ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(s).width;
}

/** Wide enough for what's in it, and for its heading on two lines. */
function widthOf(c: TableColumn, texts: string[]): number {
  const words = c.label.split(/\s+/);
  const heading = Math.max(textWidth(c.label, true) / 2 + 8, ...words.map((w) => textWidth(w, true)));
  // Measuring takes longer than counting: only the longest few.
  const most = [...new Set(texts)].sort((a, b) => b.length - a.length).slice(0, 4).reduce((n, t) => Math.max(n, textWidth(t)), 0);
  return Math.ceil(Math.max(c.kind === 'tick' ? 58 : 70, Math.min(heading + 26, 200), Math.min(most + 24, c.kind === 'text' ? 280 : 200)));
}

export function DataTable({ model, id, pick }: { model: Model; id: string; pick: ComponentChildren }) {
  const t = useTable(model, id);
  const { toast } = useApp();
  const opened = useRef(Date.now()).current;
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<'columns' | 'changes' | 'add' | 'copy' | 'open' | 'rows'>();
  const [pasted, setPasted] = useState<FromElsewhere & { n: number }>();
  const [menu, setMenu] = useState<{ c: TableColumn; at: DOMRect }>();
  const [block, setBlock] = useState<Block>();
  const [target, setTarget] = useState<{ r: number; n: number }>();
  const byKey = useMemo(() => new Map(t.lines.map((l) => [l.key, l])), [t.lines]);
  const picked = [...ticked].flatMap((k) => byKey.get(k) ?? []);
  const cols = t.visible.filter((c) => !(t.tracking && c.index === 0));

  // The width of a column goes by the rows at the top and some further down, and stays while you type.
  const looks = cols.map((c) => `${c.index}${c.kind}`).join(' ');
  const widths = useMemo(() => {
    const step = Math.max(1, Math.floor(t.shown.length / 60));
    const some = t.shown.filter((_, i) => i < 40 || i % step === 0);
    return new Map(cols.map((c) => [c.index, widthOf(c, some.map((l) => t.text(l, c)))]));
  }, [looks, t.shown]);
  const phone = window.innerWidth < 700;
  const grid = cols.map((c): GridColumn => ({
    key: c.letter, label: c.label, band: c.group || undefined, look: c.kind === 'number' || c.kind === 'percent' ? 'number' : c.kind === 'tick' ? 'tick' : 'text',
    width: widths.get(c.index)!, long: c.kind === 'text' && widths.get(c.index)! > 200, sorted: t.sort?.index === c.index ? (t.sort.down ? 'down' : 'up') : undefined, filtered: t.filters.has(c.index),
  }));
  // Its first column says which row it is, so that stays in view. Not when it would take up half of a phone.
  const fixed = !t.tracking && grid.length > 1 && cols[0] === t.columns[0] && grid[0].width < window.innerWidth * 0.4 ? 1 : 0;

  const line = (r: number) => t.shown[r];
  const cell = (x: { row: string; col: string }) => { const l = byKey.get(x.row); const c = cols.find((k) => k.letter === x.col); return l && c ? { line: l, c } : undefined; };
  const paste = ({ block: cells, r, c, own }: Paste) => {
    // Rows from elsewhere may run the other way, or belong below the others: shown first.
    if (!own && cells.length > 1) { setPasted((x) => ({ block: cells, line: line(r), c: cols[c], n: (x?.n ?? 0) + 1 })); setPanel('rows'); return; }
    const puts: Put[] = [];
    const bad: string[] = [];
    cells.forEach((texts, i) => texts.forEach((text, j) => {
      const [l, col] = [line(r + i), cols[c + j]];
      if (!l || !col || t.auto(l, col)) return;
      const got = t.readCell(l, col, text);
      if (got.ok) puts.push({ line: l, c: col, raw: got.raw });
      else bad.push(got.why);
    }));
    const on = [...new Set(puts.map((x) => x.line))];
    const where = on.length === 1 ? t.nameOf(on[0]) : `${on.length} rows`;
    if (own?.cut) {
      const left = own.cells.flatMap((x) => cell(x) ?? []).filter((x) => !puts.some((y) => y.line === x.line && y.c === x.c));
      t.put('moved', `Cells moved to ${where}`, [...left.map((x) => ({ ...x, raw: null })), ...puts]);
    } else t.put('pasted', `Pasted in ${where}`, puts);
    if (bad.length) toast(`Left out: ${bad[0]}${bad.length > 1 ? ` And ${bad.length - 1} more.` : ''}`);
  };
  const source: GridSource = {
    cols: grid, count: t.shown.length, order: t.shown, paste,
    key: (r) => line(r).key,
    name: (r) => (t.tracking ? dayName(line(r).day!, t.today) : t.nameOf(line(r))),
    text: (r, c) => t.text(line(r), cols[c]),
    plain: (r, c) => plain(cols[c], t.at(line(r), cols[c].index)),
    auto: (r, c) => t.auto(line(r), cols[c]),
    save: (r, c, text) => t.save(line(r), cols[c], text),
    clear: (cells) => t.clear(cells.flatMap((x) => cell(x) ?? [])),
    undo: t.lastDone && (() => t.undo(t.lastDone!)),
  };

  // Shift selects everything between this row and the last one you ticked.
  const lastTick = useRef<string>();
  const tick = (r: number, shift: boolean) => {
    const key = line(r).key;
    const from = shift && lastTick.current ? t.shown.findIndex((l) => l.key === lastTick.current) : -1;
    const keys = from < 0 ? [key] : t.shown.slice(Math.min(from, r), Math.max(from, r) + 1).map((l) => l.key);
    const on = !ticked.has(key);
    setTicked((had) => { const next = new Set(had); for (const k of keys) if (on) next.add(k); else next.delete(k); return next; });
    lastTick.current = key;
    if (panel === 'open' || panel === 'copy') setPanel(undefined);
  };
  const none = () => { setTicked(new Set()); if (panel === 'open' || panel === 'copy') setPanel(undefined); };

  // A row you've put in is shown where it ended up.
  const added = t.newest?.kind === 'added' && t.newest.at >= opened ? t.newest.id : undefined;
  useEffect(() => { const r = added ? t.shown.findIndex((l) => l.key === added) : -1; if (r >= 0) setTarget((x) => ({ r, n: (x?.n ?? 0) + 1 })); }, [added]);

  const by = t.sort && t.columns.find((c) => c.index === t.sort!.index);
  const dated = by && (by.kind === 'date' || by.kind === 'datetime') ? by : undefined;
  const goTo = (day: string) => {
    const n = isoToSerial(day);
    const r = t.shown.findIndex((l) => { const v = valueIn(dated!, t.at(l, dated!.index)); return v != null && (t.sort!.down ? Math.floor(v) <= n : Math.floor(v) >= n); });
    setTarget((x) => ({ r: r < 0 ? t.shown.length - 1 : r, n: (x?.n ?? 0) + 1 }));
  };

  const [busy, setBusy] = useState(false);
  const saveExcel = async () => {
    setBusy(true);
    try {
      const all = [...(t.tracking ? [t.columns[0]] : []), ...cols];
      const rows = (picked.length ? t.shown.filter((l) => ticked.has(l.key)) : t.shown).map((l) => all.map((c) => t.at(l, c.index)));
      await saveFile(await toXlsx(t.table!.title, all.map((c) => ({ label: t.called(c), kind: c.kind, width: (widths.get(c.index) ?? 100) / 7.6 })), rows), `${t.table!.title.replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${t.today}.xlsx`);
    } catch (e) { toast(`The file couldn't be made: ${e instanceof Error ? e.message : String(e)}`); }
    setBusy(false);
  };

  const open = (what: typeof panel) => { setPasted(undefined); setPanel(panel === what ? undefined : what); };
  const filtering = [...t.filters].flatMap(([i, f]) => { const c = t.columns.find((x) => x.index === i); return c ? [{ c, f }] : []; });
  const narrowed = filtering.length > 0 || !!t.search.trim();
  const feed = feedOf(model, t.name);
  const one = picked.length === 1 ? picked[0] : undefined;
  const excel = <button class="btn small-btn" disabled={busy || !t.shown.length} onClick={() => void saveExcel()}><span class="more">Save as </span>Excel</button>;
  const goDate = dated && t.shown.length > 0 && <label class="btn small-btn go-date">Go to date<input type="date" max={t.tracking ? t.today : undefined} onChange={(e) => { const v = e.currentTarget.value; if (isIsoDate(v)) goTo(v); }} /></label>;

  return (
    <>
      <div class="data-head">
        <h1>Data</h1>
        {pick}
        <span class="grow" />
        {!phone && goDate}
        <button class="btn small-btn undo" disabled={!t.lastDone} title={t.lastDone?.what} onClick={() => t.lastDone && t.undo(t.lastDone)}>↶ Undo</button>
      </div>
      <StatusBar />
      {t.beside.length > 1 && <div class="seg">{t.beside.map((x) => <button key={x.id} aria-pressed={x.id === t.table?.id ? 'true' : 'false'} onClick={() => { location.hash = `#/data/t/${encodeURIComponent(x.id)}`; }}>{x.title}</button>)}</div>}
      {t.failed && <div class="banner between"><span>“{t.name}” couldn't be read from your sheet. {t.failed}</span><button class="btn small-btn" onClick={() => void t.again()}>Try again</button></div>}
      {(t.loading || t.reading) && <div class="banner" role="status">Reading “{t.name}” from your sheet…</div>}

      {t.table && (
        <>
          <div class="data-actions table-actions">
            {picked.length > 0 ? (
              <>
                <button class="btn small-btn" aria-label="Select none" onClick={none}>×</button>
                <b class="grow">{rowsOf(picked.length)} selected</b>
                {one && <button class="btn small-btn" onClick={() => open('open')}>Open</button>}
                {one && !t.tracking && !t.fixed && <button class="btn small-btn" onClick={() => open('copy')}>Copy<span class="more"> to a new row</span></button>}
                {!t.tracking && !t.fixed && <button class="btn small-btn danger" onClick={() => { if (t.remove(picked)) none(); }}>Remove</button>}
              </>
            ) : (
              <>
                <input type="search" class="table-search" placeholder="Search" aria-label={`Search in ${t.table.title}`} value={t.search} onInput={(e) => t.setSearch(e.currentTarget.value)} />
                {t.bands.length > 1 && <select aria-label="Columns to show" value={t.band} onChange={(e) => t.setBand(e.currentTarget.value)}><option value="">All columns</option>{t.bands.map((b) => <option key={b} value={b}>{b}</option>)}</select>}
                <span class="grow" />
                {!t.tracking && !t.fixed && <button class="btn small-btn" onClick={() => open('add')}>Add<span class="more"> a row</span></button>}
                {!phone && !t.fixed && <button class="btn small-btn" onClick={() => open('rows')}><span class="more">Paste or upload</span><span class="less">Upload</span></button>}
                {phone && goDate}
              </>
            )}
            {!(phone && picked.length) && <button class="btn small-btn" onClick={() => open('columns')}>Columns</button>}
            {!phone || t.fixed ? excel : !picked.length && <button class="btn small-btn" onClick={() => open('rows')}>File</button>}
            <button class="btn small-btn" onClick={() => open('changes')}><span class="more">See changes</span><span class="less">Changes</span></button>
          </div>
          {panel === 'columns' && <ColumnsPanel t={t} close={() => setPanel(undefined)} />}
          {panel === 'changes' && <ChangesPanel log={t} about={picked.length ? { name: one ? t.nameOf(one) : `these ${picked.length} rows`, has: (c) => changed(c, picked) } : undefined} close={() => setPanel(undefined)} />}
          {panel === 'rows' && <RowsPanel key={`rows ${pasted?.n ?? ''}`} t={t} pasted={pasted} excel={phone && <div class="row wrap"><button class="btn small-btn" disabled={busy || !t.shown.length} onClick={() => void saveExcel()}>Save as Excel</button><span class="small muted">{rowsOf(t.shown.length)}, as shown here</span></div>} close={() => { setPanel(undefined); setPasted(undefined); }} />}
          {panel === 'add' && <RowForm key="add" t={t} close={() => setPanel(undefined)} />}
          {panel === 'open' && one && <RowForm key={one.key} t={t} line={one} close={() => setPanel(undefined)} />}
          {panel === 'copy' && one && <RowForm key={`copy ${one.key}`} t={t} from={one} close={none} />}
          {narrowed && (
            <div class="chips filter-chips">
              {filtering.map(({ c, f }) => <button key={c.index} class="chip" aria-label={`Take away: ${sayFilter({ ...c, label: t.called(c) }, f, t.today)}`} onClick={() => t.setFilter(c, undefined)}>{sayFilter({ ...c, label: t.called(c) }, f, t.today)} ×</button>)}
              <span class="small muted">{t.shown.length.toLocaleString()} of {rowsOf(t.lines.length)}</span>
              <button class="link" onClick={t.clearFilters}>Show all rows</button>
            </div>
          )}
          <div class="card data-card">
            <Grid
              s={source} label={t.table.title} nameLabel={t.tracking ? 'Day' : undefined} nameWidth={t.tracking ? (phone ? 128 : 152) : 40} fixed={fixed}
              ticked={ticked} onTick={tick} onTickAll={t.tracking ? undefined : () => (ticked.size ? none() : setTicked(new Set(t.shown.map((l) => l.key))))}
              onHead={(c, at) => setMenu({ c: cols[c], at })} onBlock={setBlock} go={target}
              empty={narrowed ? 'Nothing matches.' : 'No rows yet.'}
            />
            <div class="data-foot small">
              <Sums t={t} block={block} line={line} cols={cols} note={t.fixed ? "Your sheet works all of this out itself, so there's nothing to type." : feed && `Comes in from ${feed} by itself. What you change can be replaced the next time it does.`} />
              {t.newest && t.newest.at >= opened ? <ChangeBar log={t} since={opened} /> : !t.fixed && <span class="muted typing">Type over any cell · tap a heading to sort or filter</span>}
            </div>
          </div>
        </>
      )}
      {menu && <HeadMenu key={menu.c.index} t={t} c={menu.c} at={menu.at} close={() => setMenu(undefined)} />}
    </>
  );
}

const changed = (c: TableNow['changes'][number], lines: Line[]) => lines.some((l) => (l.day ? c.cells.some((e) => e.day === l.day) : c.id === l.key || !!c.rows?.some((r) => r.row && r.row === l.row)));

/** How many rows there are, or what the selected cells add up to. */
function Sums({ t, block, line, cols, note }: { t: TableNow; block?: Block; line: (r: number) => Line; cols: TableColumn[]; note?: string }) {
  const sums = useMemo(() => {
    if (!block) return undefined;
    const numbers: (number | null)[] = [];
    for (let r = block.r0; r <= Math.min(block.r1, t.shown.length - 1); r++) for (let c = block.c0; c <= block.c1; c++) if (cols[c] && (cols[c].kind === 'number' || cols[c].kind === 'percent')) numbers.push(valueIn(cols[c], t.at(line(r), cols[c].index)));
    return sumUp(numbers);
  }, [block, t.shown, t.changes]);
  const say = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (sums && sums.filled > 1) return <span><b>{sums.filled} numbers</b> · total {say(sums.total)} · average {say(sums.average)} · {say(sums.low)} to {say(sums.high)}</span>;
  const read = t.readAt && new Date(t.readAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return <span class="muted"><span>{rowsOf(t.shown.length)}{read && <>, read at {read} · <button class="link" disabled={t.reading} onClick={() => void t.again()}>Read again</button></>}</span>{note && <span class="table-note">{note}</span>}</span>;
}
