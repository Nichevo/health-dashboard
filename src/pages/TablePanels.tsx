import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { HABITS, isBlank, toNumber, type Raw } from '../data/dailyNumbers';
import { addDays, isoToSerial, serialToIso, type IsoDate } from '../data/dates';
import { finder, isFiltering, plain, read, show, typedTime, valuesIn, type Filter, type TableColumn } from '../data/tables';
import { Panel } from './DataPanels';
import { DAILY_KINDS, type Line, type Put, type TableNow } from './useTable';

// What a table on the Data page opens: the menu of a heading (order and
// filter), which columns to show, and one row as a form.

/** Runs the last of a few quick calls, once they stop. */
function useSoon(ms: number) {
  const due = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void }>();
  useEffect(() => () => { if (due.current) { clearTimeout(due.current.timer); due.current.run(); } }, []);
  return (run: () => void) => {
    if (due.current) clearTimeout(due.current.timer);
    due.current = { run, timer: setTimeout(() => { due.current = undefined; run(); }, ms) };
  };
}

const say = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
/** "124 rows", "1 row". */
export const rowsOf = (n: number) => `${say(n)} ${n === 1 ? 'row' : 'rows'}`;

const ORDER: Partial<Record<TableColumn['kind'], [up: string, down: string]>> = { number: ['Lowest first', 'Highest first'], percent: ['Lowest first', 'Highest first'], date: ['Oldest first', 'Newest first'], datetime: ['Oldest first', 'Newest first'], time: ['Earliest first', 'Latest first'] };

/** Days to pick from in one tap. */
const spans = (today: IsoDate): [name: string, from: IsoDate, to: IsoDate][] => {
  const year = Number(today.slice(0, 4));
  return [['Today', today, today], ['Last 7 days', addDays(today, -6), today], ['Last 30 days', addDays(today, -29), today], ['This month', `${today.slice(0, 7)}-01`, today], [`${year}`, `${year}-01-01`, `${year}-12-31`], [`${year - 1}`, `${year - 1}-01-01`, `${year - 1}-12-31`]];
};

/** Below what a heading shows: put the rows in its order, or keep only some of them. */
export function HeadMenu({ t, c, at, close }: { t: TableNow; c: TableColumn; at: DOMRect; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current!.focus({ preventScroll: true }), []);
  const f = t.filters.get(c.index) ?? {};
  const latest = useRef(f);
  latest.current = f;
  const set = (x: Partial<Filter>) => t.setFilter(c, { ...latest.current, ...x });
  const soon = useSoon(250);
  const [find, setFind] = useState(f.has ?? '');
  // As it was when this opened, so the list doesn't change under your finger.
  const options = useMemo(() => t.optionsOf(c).filter((x) => x.text !== ''), []);
  const listed = c.kind === 'text' || c.kind === 'tick' || options.length <= 12;
  const has = finder(find);
  const some = options.filter((x) => has(x.text));
  const dated = c.kind === 'date' || c.kind === 'datetime';
  const sums = t.sumsOf(c);
  const sorted = t.sort?.index === c.index ? (t.sort.down ? 'down' : 'up') : undefined;
  const order = (down: boolean) => t.setSort(sorted === (down ? 'down' : 'up') ? undefined : { index: c.index, down });
  const [up, down] = ORDER[c.kind] ?? ['A to Z', 'Z to A'];
  const pick = (text: string, on: boolean) => { setFind(''); set({ has: undefined, in: [...(f.in ?? []).filter((x) => x !== text), ...(on ? [text] : [])] }); };
  const bound = (key: 'from' | 'to', label: string) => {
    const n = f[key];
    if (dated) return <label>{label}<input type="date" value={n == null ? '' : serialToIso(n)} onChange={(e) => set({ [key]: e.currentTarget.value ? isoToSerial(e.currentTarget.value) : undefined })} /></label>;
    if (c.kind === 'time') return <label>{label}<input type="time" defaultValue={n == null ? '' : show(c, n)} onChange={(e) => set({ [key]: typedTime(e.currentTarget.value) ?? undefined })} /></label>;
    return <label>{label}<input type="text" inputMode="decimal" autocomplete="off" defaultValue={n == null ? '' : String(n)} onInput={(e) => { const v = toNumber(e.currentTarget.value); soon(() => set({ [key]: Number.isNaN(v) ? undefined : v })); }} /></label>;
  };
  const daily = t.onDaily(c);
  const phone = window.innerWidth < 700;
  const left = Math.max(8, Math.min(at.left, window.innerWidth - 328));
  return (
    <div class={`head-back${phone ? ' low' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) close(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <div class="head-menu" role="dialog" aria-label={t.called(c)} tabIndex={-1} ref={box} style={phone ? undefined : { left: `${left}px`, top: `${at.bottom + 4}px`, maxHeight: `calc(100dvh - ${at.bottom + 16}px)` }}>
        <div class="between"><b>{t.called(c)}</b><button class="btn small-btn" onClick={close}>Done</button></div>
        <div class="seg wide"><button aria-pressed={sorted === 'up' ? 'true' : 'false'} onClick={() => order(false)}>{up}</button><button aria-pressed={sorted === 'down' ? 'true' : 'false'} onClick={() => order(true)}>{down}</button></div>
        {dated && <div class="chips">{spans(t.today).map(([name, a, b]) => { const [from, to] = [isoToSerial(a), isoToSerial(b)]; const on = f.from === from && f.to === to; return <button key={name} class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => set(on ? { from: undefined, to: undefined } : { from, to })}>{name}</button>; })}</div>}
        {(dated || c.kind === 'time' || c.kind === 'number' || c.kind === 'percent') && <div class="head-range">{bound('from', dated || c.kind === 'time' ? 'From' : 'At least')}{bound('to', dated || c.kind === 'time' ? 'To' : 'At most')}</div>}
        {listed && options.length > 12 && <input type="search" placeholder="Search" aria-label={`Search in ${c.label}`} value={find} onInput={(e) => { const v = e.currentTarget.value; setFind(v); soon(() => set({ has: v.trim() || undefined, in: undefined })); }} />}
        {listed && options.length > 0 && (
          <div class="head-values">
            {some.slice(0, 200).map((x) => <label key={x.text}><input type="checkbox" checked={!!f.in?.includes(x.text)} onChange={(e) => pick(x.text, e.currentTarget.checked)} /><span class="grow">{x.text}</span><small class="muted">{say(x.n)}</small></label>)}
            {some.length > 200 && <small class="muted">and {some.length - 200} more: search to find them</small>}
            {!some.length && <small class="muted">None.</small>}
          </div>
        )}
        <div class="chips"><button class="chip" aria-pressed={f.filled === true ? 'true' : 'false'} onClick={() => set({ filled: f.filled === true ? undefined : true })}>Filled in</button><button class="chip" aria-pressed={f.filled === false ? 'true' : 'false'} onClick={() => set({ filled: f.filled === false ? undefined : false })}>Empty</button></div>
        {sums && <div class="small muted">In {rowsOf(sums.filled)}: average {say(sums.average)}, lowest {say(sums.low)}, highest {say(sums.high)}{c.kind === 'number' && `, total ${say(sums.total)}`}</div>}
        <div class="row wrap">
          <button class="link" onClick={() => { t.setColumns([c], false); close(); }}>Hide this column</button>
          {daily && <button class="link" onClick={() => { t.setDaily(c, daily === 'off'); close(); }}>{daily === 'off' ? 'Show with my daily numbers' : 'Not with my daily numbers'}</button>}
          {isFiltering(f) && <button class="link" onClick={() => { setFind(''); t.setFilter(c, undefined); }}>Clear this filter</button>}
        </div>
      </div>
    </div>
  );
}

/** Which columns the table shows. */
export function ColumnsPanel({ t, close }: { t: TableNow; close: () => void }) {
  const bands = [...new Set(t.columns.map((c) => c.group))];
  // The one that says which row it is always shows.
  const own = t.columns.slice(1);
  const [adding, setAdding] = useState(false);
  if (adding) return <FieldForm t={t} close={() => setAdding(false)} />;
  return (
    <Panel name="Columns">
      <div class="between"><b>Columns</b><span class="row">{t.canAdd && <button class="btn small-btn" onClick={() => setAdding(true)}>Add a column</button>}{own.some((c) => !c.empty && t.isHidden(c)) && <button class="btn small-btn" onClick={() => t.setColumns(own.filter((c) => !c.empty), true)}>Show all</button>}<button class="btn small-btn" onClick={close}>Close</button></span></div>
      <div class="column-list">
        {bands.map((band) => {
          const list = own.filter((c) => c.group === band);
          if (!list.length) return null;
          const on = list.filter((c) => !t.isHidden(c)).length;
          return (
            <div key={band} class="column-band">
              {bands.length > 1 && <label class="column-name"><input type="checkbox" checked={on > 0} onChange={(e) => t.setColumns(e.currentTarget.checked ? list.filter((c) => !c.empty) : list, e.currentTarget.checked)} /><b>{band || 'Others'}</b></label>}
              <div class="column-ticks">{list.map((c) => <label key={c.index}><input type="checkbox" checked={!t.isHidden(c)} onChange={(e) => t.setColumns([c], e.currentTarget.checked)} /><span>{c.label}{c.empty && <span class="muted"> · never used</span>}</span></label>)}</div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

const FIELD_KINDS: [kind: TableColumn['kind'], name: string][] = [['number', 'Number'], ['tick', 'Tick'], ['text', 'Text'], ['percent', 'Percentage'], ['date', 'Date'], ['time', 'Time']];

/** A new column for something you want to keep from now on. */
function FieldForm({ t, close }: { t: TableNow; close: () => void }) {
  const bands = [...new Set([HABITS, ...t.columns.map((c) => c.group).filter(Boolean)])];
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TableColumn['kind']>('number');
  const [band, setBand] = useState(t.band || HABITS);
  const [daily, setDaily] = useState(true);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState('');
  const canDaily = t.tracking && DAILY_KINDS.includes(kind);
  // These have a meaning where the app keeps the names of columns.
  const clean = name.replace(/[;:›>]/g, ' ').replace(/\s+/g, ' ').trim();
  const add = async () => {
    if (!clean) { setWhy('Give it a name.'); return; }
    setBusy(true);
    setWhy('');
    try { await t.addField({ name: clean, kind, band, daily: canDaily && daily }); close(); } catch (e) { setWhy(e instanceof TypeError ? 'This needs a connection.' : e instanceof Error ? e.message : String(e)); setBusy(false); }
  };
  return (
    <Panel name="Add a column">
      <form class="row-form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div class="between"><b>Add a column to {t.table!.title}</b><button type="button" class="btn small-btn" onClick={close}>Close</button></div>
        <label class="field"><span>Name, with its unit if it has one</span><input type="text" value={name} maxLength={60} autocomplete="off" placeholder="Waist (cm)" ref={(el) => { if (el && !name && matchMedia('(pointer: fine)').matches) el.focus(); }} onInput={(e) => { setName(e.currentTarget.value); setWhy(''); }} /></label>
        <div class="kind-field" role="group" aria-label="What goes in it"><span>What goes in it</span><div class="chips">{FIELD_KINDS.map(([k, label]) => <button key={k} type="button" class="chip" aria-pressed={kind === k ? 'true' : 'false'} onClick={() => setKind(k)}>{label}</button>)}</div></div>
        {t.tracking && <label class="field"><span>Under</span><select value={band} onChange={(e) => setBand(e.currentTarget.value)}>{bands.map((b) => <option key={b} value={b}>{b}</option>)}</select></label>}
        {canDaily && <label class="row small tick-line"><input type="checkbox" checked={daily} onChange={(e) => setDaily(e.currentTarget.checked)} /><span>Show it with my daily numbers</span></label>}
        <div class="small muted">It goes to the far right of “{t.name}” in your sheet, so nothing else moves.</div>
        {why && <div class="small bad" role="alert">{why}</div>}
        <div class="row wrap"><button type="submit" class="btn primary small-btn" disabled={busy}>{busy ? 'Adding…' : 'Add this column'}</button><button type="button" class="btn small-btn" onClick={close}>Cancel</button></div>
      </form>
    </Panel>
  );
}

// ---------- one row as a form ----------

const BOX: Partial<Record<TableColumn['kind'], string>> = { date: 'date', time: 'time', datetime: 'datetime-local' };
const FITS: Record<string, RegExp> = { date: /^\d{4}-\d{2}-\d{2}$/, time: /^([01]\d|2[0-3]):[0-5]\d$/, 'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/ };

/** The kind of box a cell gets, and what it holds then. A date that isn't one (a slip) stays as it is, in a plain box. */
function boxFor(c: TableColumn, v: Raw): { type: string; text: string } {
  const type = BOX[c.kind];
  const text = isBlank(v) ? '' : type ? plain(c, v).replace(' ', 'T') : show(c, v);
  return type && (text === '' || FITS[type].test(text)) ? { type, text } : { type: 'text', text: isBlank(v) ? '' : show(c, v) };
}

/** Texts used before are offered while you type, unless there are too many different ones to be of use. */
const MOST_OFFERED = 150;

/** A row to look at and change, or one to put in: `from` is the row it starts as a copy of. */
export function RowForm({ t, line, from, close }: { t: TableNow; line?: Line; from?: Line; close: () => void }) {
  // The columns the table shows, so what you hid isn't in the way here either.
  const cols = t.visible.filter((c) => !(t.tracking && c.index === 0));
  const now = new Date();
  const start = (c: TableColumn): Raw => {
    const src = line ?? from;
    if (src) return t.at(src, c.index);
    // Today, and now, for a table with one row per something that happened.
    const early = t.columns.indexOf(c) < 3;
    const day = isoToSerial(t.today);
    const time = (now.getHours() * 60 + now.getMinutes()) / 1440;
    return !early ? null : c.kind === 'date' ? day : c.kind === 'time' ? time : c.kind === 'datetime' && c === t.columns[0] ? day + time : null;
  };
  const boxes = useMemo(() => new Map(cols.map((c) => [c.index, boxFor(c, start(c))])), [line?.key, from?.key, t.band]);
  const [typed, setTyped] = useState<Map<number, string>>(new Map());
  const [bad, setBad] = useState<Map<number, string>>(new Map());
  const offered = useMemo(() => new Map(cols.filter((c) => c.kind === 'text').map((c) => {
    const used = valuesIn(c, t.lines.map((l) => t.at(l, c.index)), t.today).filter((x) => x.text);
    return [c.index, used.length <= MOST_OFFERED ? used.map((x) => x.text) : []];
  })), [t.lines]);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) form.current?.querySelector<HTMLElement>('input:not([disabled])')?.focus(); }, []);

  const valueOf = (c: TableColumn) => typed.get(c.index) ?? boxes.get(c.index)!.text;
  const type = (c: TableColumn, v: string) => { setTyped((had) => new Map(had).set(c.index, v)); if (bad.has(c.index)) setBad((had) => { const next = new Map(had); next.delete(c.index); return next; }); };
  const done = (another: boolean) => {
    const wrong = new Map<number, string>();
    const puts: Put[] = [];
    // A copy also gets what's in the columns that don't show.
    const cells = new Map<number, Raw>(from ? t.columns.filter((c) => !cols.includes(c)).map((c) => [c.index, t.at(from, c.index)]) : []);
    for (const c of cols) {
      const text = valueOf(c);
      // What wasn't touched keeps every decimal it has.
      if (line && text === boxes.get(c.index)!.text) continue;
      if (!line && from && text === boxes.get(c.index)!.text) { cells.set(c.index, t.at(from, c.index)); continue; }
      const got = line ? t.readCell(line, c, text) : read(c, text, t.today);
      if (!got.ok) wrong.set(c.index, got.why);
      else if (line) puts.push({ line, c, raw: got.raw });
      else cells.set(c.index, got.raw);
    }
    if (!line && ![...cells.values()].some((v) => !isBlank(v))) wrong.set(cols[0].index, 'Fill in at least one box.');
    setBad(wrong);
    if (wrong.size) return;
    if (line) { if (puts.length) t.put('typed', `${t.nameOf(line)}: ${puts.length === 1 ? t.called(puts[0].c) : `${puts.length} cells`} changed`, puts); } else if (!t.add([cells])) return;
    if (!another) { close(); return; }
    // The next one is often of the same day.
    setTyped(new Map([...typed].filter(([i]) => t.columns.find((c) => c.index === i)?.kind === 'date')));
    form.current?.querySelector<HTMLElement>('input:not([type=date]):not([disabled])')?.focus();
  };
  const field = (c: TableColumn): ComponentChildren => {
    const own = boxes.get(c.index)!;
    const worked = line ? t.auto(line, c) : !!t.facts[c.index]?.filled;
    if (worked) return <div key={c.index} class="field daily-field"><span>{c.label}</span><output>{line ? t.text(line, c) : ''}</output><small>Worked out by your sheet</small></div>;
    const why = bad.get(c.index);
    const text = valueOf(c);
    const list = offered.get(c.index);
    return (
      <label key={c.index} class={`field daily-field${why ? ' odd' : ''}`}>
        <span>{t.called(c)}</span>
        {c.kind === 'tick' && /^x?$/i.test(own.text)
          ? <button type="button" class="chip" aria-pressed={text ? 'true' : 'false'} aria-label={t.called(c)} onClick={() => type(c, text ? '' : 'x')}>{text ? '✓ Yes' : 'No'}</button>
          : <input type={own.type} value={text} list={list?.length ? `offer-${c.index}` : undefined} inputMode={c.kind === 'number' || c.kind === 'percent' ? 'decimal' : undefined} autocomplete="off" onInput={(e) => type(c, e.currentTarget.value)} />}
        {!!list?.length && <datalist id={`offer-${c.index}`}>{list.map((x) => <option key={x} value={x} />)}</datalist>}
        {why && <small class="bad">{why}</small>}
      </label>
    );
  };
  return (
    <Panel name={line ? t.nameOf(line) : 'A new row'}>
      <form ref={form} class="row-form" onSubmit={(e) => { e.preventDefault(); done(false); }}>
        <div class="between"><b>{line ? t.nameOf(line) : from ? 'A new row, copied' : 'A new row'}{t.band && <span class="muted"> · {t.band}</span>}</b><button type="button" class="btn small-btn" onClick={close}>Close</button></div>
        <div class="form-grid three daily-form">{cols.map(field)}</div>
        <div class="row wrap">
          <button type="submit" class="btn primary small-btn">{line ? 'Save' : 'Add this row'}</button>
          {!line && <button type="button" class="btn small-btn" onClick={() => done(true)}>Add it, then another</button>}
          <button type="button" class="btn small-btn" onClick={close}>Cancel</button>
        </div>
      </form>
    </Panel>
  );
}
