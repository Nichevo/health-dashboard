import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { formatWithDay, isIsoDate, todayIso, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { StatusBar } from '../ui/StatusBar';
import { DataDay } from './DataDay';
import { DataGrid, type Pasted } from './DataGrid';
import { ChangeBar, ChangesPanel, FlagNote, MovePanel, PastePanel, ToLookAt } from './DataPanels';
import { isGap, useDaily } from './useDaily';

// The numbers you type yourself, a day at a time or many days at once, so a
// day that was missed or mixed up is as easy to put right here as in the sheet.

const VIEW_KEY = 'hd.dataView';
type View = 'day' | 'days';
const savedView = (): View | undefined => { try { const v = localStorage.getItem(VIEW_KEY); return v === 'day' || v === 'days' ? v : undefined; } catch { return undefined; } };

/** Days shown at first, and added by "Show earlier days". */
const PAGE = 60;

export function DataPage({ date }: { date?: string }) {
  const { model, onDataPage } = useApp();
  useEffect(() => { onDataPage(true); return () => onDataPage(false); }, [onDataPage]);
  return (
    <div class="page data-page">
      {model ? <DailyNumbers model={model} date={date} /> : <><h1>Data</h1><StatusBar /><div class="card muted">Your sheet hasn't loaded yet.</div></>}
    </div>
  );
}

function DailyNumbers({ model, date }: { model: Model; date?: string }) {
  const d = useDaily(model);
  const today = todayIso();
  const asked = date && isIsoDate(date) && date <= today ? date : undefined;
  const [view, setView] = useState<View>(() => savedView() ?? (window.innerWidth < 700 ? 'day' : 'days'));
  const [day, setDay] = useState<IsoDate>(asked ?? today);
  const [ticked, setTicked] = useState<IsoDate[]>([]);
  const [panel, setPanel] = useState<'move' | 'swap' | 'changes'>();
  const [pasted, setPasted] = useState<Pasted>();
  const opened = useRef(Date.now()).current;

  // The days on show in the table: a stretch of the list, newest first.
  const [from, setFrom] = useState(0);
  const [most, setMost] = useState(PAGE);
  const shown = useMemo(() => d.days.slice(from, from + most), [d.days, from, most]);
  const [target, setTarget] = useState<{ day: IsoDate; key?: string; n: number }>();

  const go = (to: IsoDate, key?: string) => {
    setDay(to);
    setPanel(undefined);
    if (view === 'day') return;
    // The nearest listed day, a few newer ones above it.
    const at = d.days.findIndex((x) => (isGap(x) ? x.from : x) <= to);
    const i = at < 0 ? d.days.length - 1 : at;
    if (i < from || i >= from + most) { setFrom(Math.max(0, i - 5)); setMost(PAGE); }
    const x = d.days[i];
    if (x) setTarget((t) => ({ day: isGap(x) ? to : x, key, n: (t?.n ?? 0) + 1 }));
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
  const opens = panel === 'changes' ? <ChangesPanel d={d} days={view === 'day' ? [day] : ticked} close={() => setPanel(undefined)} />
    : panel && one ? <MovePanel key={`${panel}${one}`} d={d} kind={panel} day={one} close={(to) => { setPanel(undefined); if (to) { setTicked([]); if (view === 'day') setDay(to); } }} /> : null;

  return (
    <>
      <div class="data-head">
        <h1>Data</h1>
        <div class="seg"><button aria-pressed={view === 'day' ? 'true' : 'false'} onClick={() => show('day')}>One day</button><button aria-pressed={view === 'days' ? 'true' : 'false'} onClick={() => show('days')}>Many days</button></div>
        <span class="grow" />
        <label class="btn small-btn go-date">Go to date<input type="date" max={today} value={day} onChange={(e) => { const v = e.currentTarget.value; if (isIsoDate(v) && v <= today) go(v); }} /></label>
        <button class="btn small-btn undo" disabled={!d.lastDone} title={d.lastDone?.what} onClick={() => d.lastDone && d.undo(d.lastDone)}>↶ Undo</button>
      </div>
      <StatusBar />
      {d.missing.length > 0 && <div class="banner">Not found in your sheet: {d.missing.join(', ')}. Point the app at the right column with a row like “column.water” in the Settings tab.</div>}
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

      {view === 'day' ? <><DataDay d={d} day={day} go={go} open={(x) => setPanel(x === panel ? undefined : x)}>{opens}</DataDay><ChangeBar d={d} since={opened} /></> : (
        <div class="card data-card">
          <DataGrid
            d={d} days={shown} ticked={ticked} onTick={tick} onDay={setDay} onPasted={setPasted} go={target}
            later={from > 0 ? () => { setFrom(Math.max(0, from - PAGE)); setMost(most + Math.min(from, PAGE)); } : undefined}
            earlier={from + most < d.days.length ? () => setMost(most + PAGE) : undefined}
          />
          {/* Always as tall as it can get, so the numbers above never jump while you type. */}
          <div class="data-foot small">
            {d.flag(day) ? <FlagNote d={d} day={day} /> : <span class="muted"><span><i class="key bare" /> Missed</span> <span><i class="key odd" /> Looks mixed up</span></span>}
            {d.newest && d.newest.at >= opened ? <ChangeBar d={d} since={opened} /> : <span class="muted typing">Type over any cell · Tab or Enter moves on · copy and paste blocks</span>}
          </div>
        </div>
      )}
    </>
  );
}
