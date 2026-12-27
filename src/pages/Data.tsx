import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { useApp } from '../state';
import { formatWithDay, formatWithYear, isIsoDate, todayIso, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { tableGroups } from '../data/tables';
import { StatusBar } from '../ui/StatusBar';
import { DataDay, LikelyBar } from './DataDay';
import { DataGrid, type Pasted } from './DataGrid';
import { ChangeBar, ChangesPanel, FlagNote, MovePanel, PastePanel, ToLookAt } from './DataPanels';
import { DataTable } from './DataTable';
import { useDaily } from './useDaily';

// The numbers you type yourself, a day at a time or many days at once, so a
// day that was missed or mixed up is as easy to put right here as in the sheet.
// And every other table of the sheet, by its name.

const VIEW_KEY = 'hd.dataView';
type View = 'day' | 'days';
const savedView = (): View | undefined => { try { const v = localStorage.getItem(VIEW_KEY); return v === 'day' || v === 'days' ? v : undefined; } catch { return undefined; } };

/** `sub` is a date, or "t" with a table's name after it. */
export function DataPage({ sub, arg }: { sub?: string; arg?: string }) {
  const { model, onDataPage } = useApp();
  useEffect(() => { onDataPage(true); return () => onDataPage(false); }, [onDataPage]);
  const table = sub === 't' && arg ? decodeURIComponent(arg) : '';
  const pick = model && <TablePick model={model} table={table} />;
  return (
    <div class="page data-page">
      {!model ? <><h1>Data</h1><StatusBar /><div class="card muted">Your data hasn't loaded yet.</div></>
        : table ? <DataTable key={table} model={model} id={table} pick={pick} /> : <DailyNumbers model={model} date={sub} pick={pick} />}
    </div>
  );
}

/** What's on the page: your daily numbers, or any tab of the sheet. */
function TablePick({ model, table }: { model: Model; table: string }) {
  const groups = useMemo(() => tableGroups(model.snapshot.tabs, model.settings.tabs), [model.snapshot.tabs, model.settings]);
  const name = groups.some((g) => g.list.some((x) => x.tab === table)) ? table : table.replace(/~\d+$/, '');
  return (
    <select class="table-pick" aria-label="Table" value={name} onChange={(e) => { const v = e.currentTarget.value; location.hash = v ? `#/data/t/${encodeURIComponent(v)}` : '#/data'; }}>
      <option value="">Daily numbers</option>
      {groups.map((g) => <optgroup key={g.name} label={g.name}>{g.list.map((x) => <option key={x.tab} value={x.tab}>{x.label}</option>)}</optgroup>)}
    </select>
  );
}

function DailyNumbers({ model, date, pick }: { model: Model; date?: string; pick: ComponentChildren }) {
  const d = useDaily(model);
  const today = todayIso();
  const asked = date && isIsoDate(date) && date <= today ? date : undefined;
  const [view, setView] = useState<View>(() => savedView() ?? (window.innerWidth < 700 ? 'day' : 'days'));
  const [day, setDay] = useState<IsoDate>(asked ?? today);
  const [ticked, setTicked] = useState<IsoDate[]>([]);
  const [panel, setPanel] = useState<'move' | 'swap' | 'changes'>();
  const [pasted, setPasted] = useState<Pasted>();
  const opened = useRef(Date.now()).current;

  const [target, setTarget] = useState<{ day: IsoDate; key?: string; n: number }>();

  const go = (to: IsoDate, key?: string) => {
    setDay(to);
    setPanel(undefined);
    if (view === 'days') setTarget((t) => ({ day: to, key, n: (t?.n ?? 0) + 1 }));
  };
  useEffect(() => { if (asked) go(asked); }, [asked]);

  const show = (v: View) => {
    setView(v);
    setPanel(undefined);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ }
  };
  const tick = (x: IsoDate) => { setPanel(undefined); setTicked((t) => (t.includes(x) ? t.filter((y) => y !== x) : [...t, x].slice(-2))); };
  const one = view === 'day' ? day : ticked[0];
  const names = ticked.map((x) => formatWithDay(x)).join(' and ');
  const about = view === 'day' ? [day] : ticked;
  const opens = panel === 'changes' ? <ChangesPanel log={d} about={about.length ? { name: about.map(formatWithYear).join(' and '), has: (c) => c.cells.some((e) => about.includes(e.day)) } : undefined} close={() => setPanel(undefined)} />
    : panel && one ? <MovePanel key={`${panel}${one}`} d={d} kind={panel} day={one} close={(to) => { setPanel(undefined); if (to) { setTicked([]); if (view === 'day') setDay(to); } }} /> : null;

  return (
    <>
      <div class="data-head">
        <h1>Data</h1>
        {pick}
        <div class="seg"><button aria-pressed={view === 'day' ? 'true' : 'false'} onClick={() => show('day')}>One day</button><button aria-pressed={view === 'days' ? 'true' : 'false'} onClick={() => show('days')}>Many days</button></div>
        <span class="grow" />
        <label class="btn small-btn go-date">Go to date<input type="date" max={today} value={day} onChange={(e) => { const v = e.currentTarget.value; if (isIsoDate(v) && v <= today) go(v); }} /></label>
        <button class="btn small-btn undo" disabled={!d.lastDone} title={d.lastDone?.what} onClick={() => d.lastDone && d.undo(d.lastDone)}>↶ Undo</button>
      </div>
      <StatusBar />
      {d.missing.length > 0 && <div class="banner">Not found: {d.missing.join(', ')}. Point the app at the right column with a row like “column.water” in the Settings tab.</div>}
      <ToLookAt d={d} go={go} />

      {view === 'days' && (
        <div class="data-actions">
          <b class="grow">{ticked.length ? `${names} selected` : <span class="muted">Tick a day to move, swap or clear its numbers</span>}</b>
          {ticked.length === 1 && (
            <>
              <button class="btn small-btn" disabled={d.empty(ticked[0])} onClick={() => setPanel('move')}>Move<span class="more"> to another day</span></button>
              <button class="btn small-btn" onClick={() => setPanel('swap')}>Swap<span class="more"> with another day</span></button>
              <button class="btn small-btn" disabled={d.empty(ticked[0])} onClick={() => d.clear(d.scale.map((c) => ({ day: ticked[0], c })))}>Clear<span class="more"> these numbers</span></button>
            </>
          )}
          {ticked.length === 2 && <button class="btn small-btn" onClick={() => { if (d.swap(ticked[0], ticked[1])) setTicked([]); }}>Swap these two days</button>}
          <button class="btn small-btn" onClick={() => setPanel(panel === 'changes' ? undefined : 'changes')}>See changes</button>
        </div>
      )}
      {view === 'days' && opens}
      {pasted && <PastePanel d={d} pasted={pasted} close={() => setPasted(undefined)} />}

      {view === 'day' ? <><DataDay model={model} d={d} day={day} go={go} open={(x) => setPanel(x === panel ? undefined : x)}>{opens}</DataDay><ChangeBar log={d} since={opened} /></> : (
        <div class="card data-card">
          <DataGrid d={d} ticked={ticked} onTick={tick} onDay={setDay} onPasted={setPasted} go={target} />
          {/* Always as tall as it can get, so the numbers above never jump while you type. */}
          <div class="data-foot small">
            {d.flag(day) ? <FlagNote d={d} day={day} /> : d.likely(day).size ? <LikelyBar d={d} day={day} /> : <span class="muted"><span><i class="key bare" /> Missed</span> <span><i class="key odd" /> Looks mixed up</span></span>}
            {d.newest && d.newest.at >= opened ? <ChangeBar log={d} since={opened} /> : <span class="muted typing">Type over any cell · Tab or Enter moves on · copy and paste blocks</span>}
          </div>
        </div>
      )}
    </>
  );
}
