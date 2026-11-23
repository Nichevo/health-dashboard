import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso, weekStart, type IsoDate } from '../data/dates';
import { BREAKERS, counts, dateOf, fastLength, isShortFast, lastCounted, lastEnded, nowSerial, runningFast, serialFrom, timeOf, type Fast } from '../data/fasts';
import { FORGOT_AFTER_H, TARGET_PRESETS, clockHms, fastMarkers, fastStreak, hm, usualEndAfter, usualFast } from '../calc/fasts';
import type { Model } from '../data/store';
import { StatusBar } from '../ui/StatusBar';
import { DayClockCard, DayWeek } from './DayClock';
import { Tile } from '../ui/Tile';
import { fmt } from '../ui/format';

// The Fast tab: start and end a fast with a live timer and a target. The
// running fast is a row in the Fasts tab with no end, so the timer carries on
// when the app is closed and shows on every device.

/** Re-renders every second while mounted. */
function useTick(ms = 1000): number {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return nowSerial();
}

/** "Today 07:50", "Yesterday 19:15" or "Mon 16 Nov 19:15". */
export function when(s: number, today: IsoDate = todayIso()): string {
  const d = dateOf(s);
  const day = d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : d === addDays(today, 1) ? 'Tomorrow' : formatWithDay(d);
  return `${day} ${timeOf(s)}`;
}

const targetOf = (f: Fast | null, goal: number) => f?.target ?? goal;

export function FastPage({ sub, arg }: { sub?: string; arg?: string }) {
  const { model } = useApp();
  if (!model) {
    return (
      <div class="page">
        <h1>Fast</h1>
        <StatusBar />
      </div>
    );
  }
  if (sub === 'history') return <FastHistory model={model} />;
  if (sub === 'days') return <DayWeek model={model} now={nowSerial()} />;
  if (sub === 'edit' || sub === 'add') return <FastEdit model={model} row={sub === 'edit' ? Number(arg) : undefined} />;
  // #/fast/clock and #/fast/timer open one view directly (Track has a link
  // to each); plain #/fast opens the view used last.
  const pick: View | undefined = sub === 'clock' || sub === 'timer' ? sub : undefined;
  return <FastTimer model={model} pick={pick} />;
}

// ---------- timer ----------

const DISMISS_KEY = 'hd.fastLongOk';
const VIEW_KEY = 'hd.fastView';
type View = 'clock' | 'timer';
const savedView = (): View => {
  try { return localStorage.getItem(VIEW_KEY) === 'timer' ? 'timer' : 'clock'; } catch { return 'clock'; }
};
const dismissed = (start: number) => {
  try { return localStorage.getItem(DISMISS_KEY) === String(start); } catch { return false; }
};

function FastTimer({ model, pick }: { model: Model; pick?: View }) {
  const { fastOp, toast } = useApp();
  const now = useTick();
  const today = todayIso();
  const goal = model.settings.fastGoalHours;
  const run = runningFast(model.fasts);
  const last = lastCounted(model.fasts);
  const ended = lastEnded(model.fasts);
  const [nextTarget, setNextTarget] = useState<number>(goal);
  const [ending, setEnding] = useState(false);
  const [breaker, setBreaker] = useState<string>(BREAKERS[0]);
  const [note, setNote] = useState('');
  const [endAt, setEndAt] = useState('');
  const [startAt, setStartAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setLongOk] = useState(0);
  const view: View = pick ?? savedView();
  useEffect(() => {
    if (pick) try { localStorage.setItem(VIEW_KEY, pick); } catch { /* ignore */ }
  }, [pick]);
  // Worked out when the fasts change, not on every tick of the timer.
  const streak = useMemo(() => fastStreak(model.fastDaily, goal, today, model.settings.fastMissesPerWeek), [model.fastDaily, goal, today, model.settings.fastMissesPerWeek]);
  const usual = useMemo(() => usualFast(model.fasts), [model.fasts]);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  /** A clock time typed for today, or yesterday when it's later than now. */
  const pastTime = (t: string): number | null => {
    const s = serialFrom(today, t);
    if (s == null) return null;
    return s > now ? s - 1 : s;
  };

  const start = (at?: number) => act(() => fastOp({ kind: 'start', start: at ?? nowSerial(), target: nextTarget === goal ? null : nextTarget }), 'Fast started.');
  const end = (f: Fast) => {
    const at = endAt ? pastTime(endAt) : nowSerial();
    if (at == null || at <= f.start) {
      toast('The end has to be after the start.');
      return;
    }
    return act(async () => {
      await fastOp({ kind: 'end', start: f.start, end: at, brokeWith: breaker, note: note.trim(), target: f.target });
      setEnding(false);
      setNote('');
      setEndAt('');
    }, isShortFast({ start: f.start, end: at, countAnyway: f.countAnyway }, model.settings.fastShortHours)
      ? `Short fast saved: ${hm(fastLength({ start: f.start, end: at }))}. It's kept, but not counted.`
      : `Fast saved: ${hm(fastLength({ start: f.start, end: at }))}.`);
  };

  const streakPill = (
    <a class="status-pill" href="#/fast/history" style={{ padding: '8px 12px' }}>
      {streak.current}-day streak
    </a>
  );

  const header = (
    <div class="between">
      <div>
        <div class="muted small" style={{ fontWeight: 500 }}>{formatWithDay(today)}</div>
        <h1>{view === 'clock' ? 'Day clock' : 'Fast timer'}</h1>
      </div>
      {streakPill}
    </div>
  );

  const week = <WeekDots model={model} goal={goal} />;
  const clock = view === 'clock';

  if (!run) {
    const since = ended?.end != null ? (now - ended.end) * 24 : null;
    const shortOne = ended?.short ? ended : null;
    const lastH = last ? fastLength(last) : null;
    const lastMet = last && lastH != null && lastH >= targetOf(last, goal);
    return (
      <div class="page fast">
        {header}
        <StatusBar />
        {clock && <DayClockCard model={model} now={now} />}
        <div class="card stack" style={{ gap: '14px' }}>
          {!clock && <div class="fast-center">
            <div class="small muted" style={{ fontWeight: 500 }}>{since != null ? 'Eating window open' : 'No fast running'}</div>
            {since != null && <div class="fast-clock">{clockHms(since)}</div>}
            {ended?.end != null && <div class="small muted">since {when(ended.end, today)}</div>}
          </div>}
          {shortOne && (
            <div class="banner" style={{ padding: '12px' }}>
              <div style={{ fontWeight: 700 }}>Short fast: {hm(fastLength(shortOne))}</div>
              <div class="small muted">It's kept in your fasts, but it doesn't count. {last ? 'Your last counted fast is below.' : ''} Start a new fast whenever you're ready; it starts fresh.</div>
            </div>
          )}
          {last && lastH != null && (
            <div class={lastMet ? 'banner good-bg' : 'alert'} style={{ padding: '12px' }}>
              <div class="small muted">Last fast</div>
              <div style={{ fontWeight: 700, fontSize: '16px' }}>{hm(lastH)} · {lastMet ? 'target met' : `short of ${targetOf(last, goal)} h`}</div>
              {last.brokeWith && <div class="small muted">Broke it with: {last.brokeWith}</div>}
            </div>
          )}
          <div>
            <div class="section-label" style={{ marginBottom: '6px' }}>Next target</div>
            <Presets value={nextTarget} onPick={setNextTarget} />
          </div>
          <button class="btn primary block" disabled={busy} onClick={() => start()}>Start fast now</button>
          <div class="row" style={{ gap: '8px', alignItems: 'end' }}>
            <label class="field" style={{ flex: 1 }}>
              Already stopped eating? Last bite at
              <input type="time" value={startAt} onInput={(e) => setStartAt((e.target as HTMLInputElement).value)} />
            </label>
            <button
              class="btn"
              disabled={busy || !startAt}
              onClick={() => {
                const at = pastTime(startAt);
                if (at == null) return toast('Pick a time.');
                setStartAt('');
                return start(at);
              }}
            >Start from then</button>
          </div>
          <div class="small muted">Black coffee and tea don't end a fast. Anything else does.</div>
        </div>
        {week}
        <Links />
      </div>
    );
  }

  const target = targetOf(run, goal);
  const el = (now - run.start) * 24;
  const met = el >= target;
  const forgot = usual.hours != null && el > usual.hours + FORGOT_AFTER_H && !dismissed(run.start);
  const usualEnd = usualEndAfter(run.start, usual.endMin);

  return (
    <div class="page fast">
      {header}
      <StatusBar />
      {forgot && (
        <div class="alert stack" style={{ gap: '10px' }}>
          <b>Still fasting after {Math.floor(el)} h?</b>
          <p style={{ margin: 0 }}>Your fasts usually last about {fmt(usual.hours, 0)} h.{usualEnd != null ? ` They usually end around ${timeOf(usualEnd)}.` : ''}</p>
          {usualEnd != null && usualEnd < now && (
            <button class="btn primary" disabled={busy} onClick={() => act(() => fastOp({ kind: 'end', start: run.start, end: usualEnd, brokeWith: BREAKERS[0], note: 'Ended later in the app (forgot to end)', target: run.target }), 'Fast saved.')}>
              End it at {when(usualEnd, today)}
            </button>
          )}
          <div class="row" style={{ gap: '8px' }}>
            <a class="btn" href={run.row ? `#/fast/edit/${run.row}` : '#/fast'} style={{ flex: 1 }}>Pick the time</a>
            <button class="btn" style={{ flex: 1 }} onClick={() => { try { localStorage.setItem(DISMISS_KEY, String(run.start)); } catch { /* ignore */ } setLongOk((n) => n + 1); }}>Long fast, keep going</button>
          </div>
        </div>
      )}

      {!ending && clock && <DayClockCard model={model} now={now} onEnd={() => setEnding(true)} />}
      {!ending ? (
        <div class="card stack" style={{ gap: '12px', alignItems: 'center' }}>
          {!clock && <Ring hours={el} target={target} />}
          {!clock && (
            <div class="tiles" style={{ width: '100%' }}>
              <div class="fast-box"><div class="small muted">Started</div><b>{when(run.start, today)}</b></div>
              <div class="fast-box"><div class="small muted">{met ? 'Target reached' : `Target ${target} h at`}</div><b>{when(run.start + target / 24, today)}</b></div>
            </div>
          )}
          <div style={{ width: '100%' }}>
            <div class="section-label" style={{ marginBottom: '6px' }}>Target</div>
            <Presets value={target} onPick={(h) => act(() => fastOp({ kind: 'target', start: run.start, target: h }), `Target set to ${h} h.`)} />
          </div>
          {!clock && <button class="btn primary block" disabled={busy} onClick={() => setEnding(true)}>End fast</button>}
          <div class="row" style={{ gap: '8px', width: '100%' }}>
            <a class="btn" style={{ flex: 1 }} href={run.row ? `#/fast/edit/${run.row}` : '#/fast'} aria-disabled={run.row ? undefined : 'true'}>Edit start</a>
            <a class="btn" style={{ flex: 1 }} href="#/log">Log ketones</a>
          </div>
          {!run.row && <div class="small muted">{navigator.onLine ? 'Saved on this phone; sending it to your sheet now.' : "Saved on this phone; it reaches your sheet when you're back online."}</div>}
          <div class="small muted" style={{ alignSelf: 'start' }}>Black coffee and tea don't end a fast. Anything else does.</div>
        </div>
      ) : (
        <div class="card stack" style={{ gap: '14px' }}>
          <div>
            <h2 style={{ margin: 0 }}>End this fast?</h2>
            <p style={{ margin: '4px 0 0' }}>You have fasted {hm(el)}, {met ? `${hm(el - target)} past your ${target} h target.` : `${hm(target - el)} short of your ${target} h target.`}</p>
          </div>
          <label class="field">
            Ended at (leave empty for now)
            <input type="time" value={endAt} onInput={(e) => setEndAt((e.target as HTMLInputElement).value)} />
          </label>
          <div>
            <div class="section-label" style={{ marginBottom: '6px' }}>Broke it with</div>
            <div class="chips">
              {BREAKERS.map((b) => <button key={b} class="chip" aria-pressed={breaker === b ? 'true' : 'false'} onClick={() => setBreaker(b)}>{b}</button>)}
            </div>
          </div>
          <label class="field">
            Note (optional)
            <input type="text" value={note} placeholder="e.g. felt fine, busy morning" onInput={(e) => setNote((e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn primary block" disabled={busy} onClick={() => end(run)}>Save fast</button>
          <button class="btn" onClick={() => setEnding(false)}>Keep fasting</button>
          <div class="small muted">Saving fills the end in your Fasts tab and Fast start and Fast end on that day's Tracking row.</div>
        </div>
      )}

      {!clock && <div class="card">
        <div class="section-label">Markers along the way</div>
        {fastMarkers(target).map((m) => {
          const done = el >= m.h;
          return (
            <div key={m.h} class="fast-marker">
              <span class={`fast-dot ${done ? 'done' : ''}`} aria-hidden="true" />
              <b>{m.h} h</b>
              <span>{m.text}</span>
              <span class="small muted">{done ? 'reached' : timeOf(run.start + m.h / 24)}</span>
            </div>
          );
        })}
        <div class="small muted" style={{ marginTop: '8px' }}>General markers, not medical advice. Your own ketone readings show where you actually are.</div>
      </div>}
      {week}
      <Links />
    </div>
  );
}

function Links() {
  return (
    <div class="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
      <a class="btn" style={{ flex: 1 }} href="#/fast/days">Your days</a>
      <a class="btn" style={{ flex: 1 }} href="#/fast/history">All fasts</a>
      <a class="btn" style={{ flex: 1 }} href="#/fast/add">Add a past fast</a>
    </div>
  );
}

function Presets({ value, onPick }: { value: number; onPick: (h: number) => void }) {
  const list = TARGET_PRESETS.includes(value) ? TARGET_PRESETS : [...TARGET_PRESETS, value].sort((a, b) => a - b);
  return (
    <div class="seg wide" role="group" aria-label="Target hours">
      {list.map((h) => <button key={h} aria-pressed={value === h ? 'true' : 'false'} onClick={() => onPick(h)}>{h} h</button>)}
    </div>
  );
}

/** Progress ring towards the target, with marks at 12 and 16 h. */
function Ring({ hours, target }: { hours: number; target: number }) {
  const r = 100;
  const C = 2 * Math.PI * r;
  const frac = Math.min(hours / target, 1);
  const over = hours > target ? Math.min((hours - target) / target, 1) : 0;
  const met = hours >= target;
  const marks = [12, 16, 24, 36].filter((h) => h < target).map((h) => {
    const a = (h / target) * 2 * Math.PI - Math.PI / 2;
    return { h, x: 120 + r * Math.cos(a), y: 120 + r * Math.sin(a), lx: 120 + 124 * Math.cos(a), ly: 120 + 124 * Math.sin(a) };
  });
  return (
    <div class="fast-ring">
      <svg viewBox="-14 -14 268 268" role="img" aria-label={`${hm(hours)} of a ${target} hour target`}>
        <circle cx="120" cy="120" r={r} fill="none" stroke="var(--grid)" stroke-width="16" />
        <circle cx="120" cy="120" r={r} fill="none" stroke={met ? 'var(--good)' : 'var(--accent)'} stroke-width="16" stroke-linecap="round" stroke-dasharray={`${frac * C} ${C}`} transform="rotate(-90 120 120)" />
        {over > 0 && <circle cx="120" cy="120" r={r} fill="none" stroke="var(--ink)" stroke-opacity="0.45" stroke-width="16" stroke-linecap="round" stroke-dasharray={`${over * C} ${C}`} transform="rotate(-90 120 120)" />}
        {marks.map((m) => (
          <g key={m.h}>
            <circle cx={m.x} cy={m.y} r="5" fill="var(--card)" stroke="var(--muted)" stroke-width="2" />
            <text x={m.lx} y={m.ly} text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="600" fill="var(--muted)">{m.h}</text>
          </g>
        ))}
      </svg>
      <div class="fast-ring-center">
        <div class="small muted" style={{ fontWeight: 500 }}>Fasting</div>
        <div class="fast-clock">{clockHms(hours)}</div>
        <div class={met ? 'good' : ''} style={{ fontSize: '13px', fontWeight: 600, color: met ? undefined : 'var(--accent)' }}>
          {met ? `Target met · +${hm(hours - target)}` : `${hm(target - hours)} to go · ${Math.floor(frac * 100)}%`}
        </div>
      </div>
    </div>
  );
}

/** The last seven days, each a dot with that day's fast hours. */
function WeekDots({ model, goal }: { model: Model; goal: number }) {
  const today = todayIso();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const label = (d: IsoDate) => (d === today ? 'Today' : formatWithDay(d).slice(0, 2));
  return (
    <a class="card" href="#/fast/history" style={{ color: 'inherit' }}>
      <div class="between"><span class="section-label">Last 7 days</span><span class="small" style={{ color: 'var(--accent)', fontWeight: 600 }}>All fasts</span></div>
      <div class="fast-week">
        {days.map((d) => {
          const h = model.fastDaily.get(d);
          const hit = h != null && h >= goal;
          return (
            <div key={d}>
              <span class="small muted">{label(d)}</span>
              <span class={`fast-day ${hit ? 'hit' : h != null ? 'short' : ''}`}>{h != null ? Math.round(h) : '–'}</span>
            </div>
          );
        })}
      </div>
    </a>
  );
}

// ---------- Today card ----------

/** The running fast (or the eating window) on Today, ticking every second. */
export function FastTodayCard({ model, note }: { model: Model; note?: string }) {
  const now = useTick();
  const goal = model.settings.fastGoalHours;
  const run = runningFast(model.fasts);
  if (!run) {
    const last = lastCounted(model.fasts);
    const ended = lastEnded(model.fasts);
    return (
      <a class="card today-fast" href="#/fast">
        <div>
          <div class="small muted" style={{ fontWeight: 500 }}>{ended?.end != null ? 'Eating window open' : 'Fasting'}</div>
          <div style={{ fontWeight: 700, fontSize: '20px' }}>{ended?.end != null ? hm((now - ended.end) * 24) : 'No fast running'}</div>
          {last && <div class="small muted">Last fast {hm(fastLength(last))}{ended?.short ? `, then a short one of ${hm(fastLength(ended))}` : ''}</div>}
          {note && <div class="small muted">{note}</div>}
        </div>
        <span class="btn primary">Start fast</span>
      </a>
    );
  }
  const target = run.target ?? goal;
  const el = (now - run.start) * 24;
  const met = el >= target;
  return (
    <a class="card today-fast" href="#/fast" style={{ display: 'block' }}>
      <div class="between">
        <span class="small muted" style={{ fontWeight: 500 }}>Fasting since {when(run.start)}</span>
        <span class={`small ${met ? 'good' : 'muted'}`} style={{ fontWeight: 600 }}>{met ? 'Target met' : `${hm(target - el)} to go`}</span>
      </div>
      <div class="fast-clock" style={{ fontSize: '30px' }}>{clockHms(el)}</div>
      <div class="bar" role="img" aria-label={`${Math.floor(Math.min(el / target, 1) * 100)}% of ${target} hours`}>
        <div class={met ? 'met' : ''} style={{ width: `${Math.min(el / target, 1) * 100}%` }} />
      </div>
      {note && <div class="small muted" style={{ marginTop: '6px' }}>{note}</div>}
    </a>
  );
}

/** Side menu on wide screens: the fast in three lines. */
export function MiniFast({ model }: { model: Model }) {
  const now = useTick();
  const run = runningFast(model.fasts);
  if (!run) {
    const last = lastEnded(model.fasts);
    return (
      <a class="rn-box" href="#/fast" style={{ color: 'inherit', display: 'block' }}>
        <div class="between small muted" style={{ fontWeight: 600 }}><span>{last?.end != null ? 'Eating window' : 'Fasting'}</span><span>Start fast ›</span></div>
        <div style={{ fontWeight: 700, fontSize: '18px' }}>{last?.end != null ? hm((now - last.end) * 24) : 'No fast running'}</div>
      </a>
    );
  }
  const target = run.target ?? model.settings.fastGoalHours;
  const el = (now - run.start) * 24;
  const met = el >= target;
  return (
    <a class="rn-box today-fast" href="#/fast" style={{ color: 'inherit', display: 'block' }}>
      <div class="between small muted" style={{ fontWeight: 600 }}><span>Fasting</span><span class={met ? 'good' : ''}>{met ? 'Target met' : `${hm(target - el)} to go`}</span></div>
      <div class="fast-clock" style={{ fontSize: '22px' }}>{clockHms(el)}</div>
      <div class="bar"><div class={met ? 'met' : ''} style={{ width: `${Math.min(el / target, 1) * 100}%` }} /></div>
    </a>
  );
}

// ---------- history ----------

const RANGES = [
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
  { key: '365', label: 'Year', days: 365 },
  { key: 'all', label: 'All', days: 0 },
];

function FastHistory({ model }: { model: Model }) {
  const today = todayIso();
  const goal = model.settings.fastGoalHours;
  const [range, setRange] = useState('30');
  const [shown, setShown] = useState(30);
  const r = RANGES.find((x) => x.key === range)!;
  const from = r.days ? addDays(today, -r.days + 1) : '0000-00-00';
  const done = model.fasts.filter((f) => counts(f) && dateOf(f.end!) >= from);
  const shorts = model.fasts.filter((f) => f.short && !f.leaveOut && dateOf(f.end!) >= from).length;
  const lengths = done.map((f) => fastLength(f));
  const avg = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : null;
  const hit = done.filter((f) => fastLength(f) >= targetOf(f, goal)).length;
  const streak = fastStreak(model.fastDaily, goal, today, model.settings.fastMissesPerWeek);
  const longest = lengths.length ? Math.max(...lengths) : null;

  // Bars: one per fast in range (or per week for long ranges), height = hours, capped at 30.
  const weekly = done.length > 120;
  const bars = weekly ? weeklyBars(done, goal) : done.map((f) => ({ key: String(f.start), h: fastLength(f), hit: fastLength(f) >= targetOf(f, goal) }));
  const W = 326;
  const H = 140;
  const max = 30;
  const slot = W / Math.max(bars.length, 1);
  const y = (h: number) => 145 - (Math.min(h, max) / max) * H;
  const list = [...model.fasts].reverse().slice(0, shown);

  return (
    <div class="page fast">
      <div class="row" style={{ gap: '8px', alignItems: 'center' }}>
        <a class="btn" href="#/fast" aria-label="Back to Fast">‹</a>
        <h1 style={{ flex: 1 }}>All fasts</h1>
        <a class="btn primary" href="#/fast/add">Add a past fast</a>
      </div>
      <div class="tiles wide">
        <Tile label="Streak at target" value={`${streak.current} days`} sub={`${model.settings.fastMissesPerWeek} miss${model.settings.fastMissesPerWeek === 1 ? '' : 'es'} a week allowed · best ${streak.best}`} />
        <Tile label={`Average, ${r.label.toLowerCase()}`} value={fmt(avg, 1, 'h')} sub={`${hit} of ${done.length} met target`} subClass={hit ? 'good' : ''} />
        <Tile label="Longest" value={longest != null ? hm(longest) : '–'} sub={r.label} />
        <Tile label="Target" value={`${goal} h`} sub={<a href="#/setup">Change in Settings</a>} />
      </div>
      <div class="card">
        <div class="seg wide" role="group" aria-label="Range">
          {RANGES.map((x) => <button key={x.key} aria-pressed={range === x.key ? 'true' : 'false'} onClick={() => setRange(x.key)}>{x.label}</button>)}
        </div>
        <svg viewBox={`0 0 ${W} 150`} role="img" aria-label={`Fast lengths, ${r.label}, against your ${goal} hour target`} style={{ width: '100%', marginTop: '12px', display: 'block' }}>
          {bars.map((b, i) => (
            <rect key={b.key} x={i * slot + 0.5} y={y(b.h)} width={Math.max(1, slot - (slot > 4 ? 2 : 0.5))} height={145 - y(b.h)} rx={slot > 6 ? 2 : 0} fill={b.hit ? 'var(--good)' : 'var(--accent-faint)'} />
          ))}
          <line x1="0" x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--goal)" stroke-width="1.5" stroke-dasharray="5 4" />
          <text x={W - 2} y={y(goal) - 5} text-anchor="end" font-size="11" fill="var(--warn-ink)">{goal} h target</text>
        </svg>
        <div class="small muted" style={{ marginTop: '6px' }}>
          {weekly ? 'Average fast each week. ' : 'One bar per fast. '}Green met the target. Bars stop at 30 h.{shorts ? ` ${shorts} short fast${shorts === 1 ? '' : 's'} (under ${model.settings.fastShortHours} h) left out.` : ''} A fast over 24 h is split across days for daily figures: counting back from when it ended, each day gets up to 24 h.
        </div>
      </div>
      <div class="card" style={{ padding: '4px 16px' }}>
        {list.map((f) => <FastRow key={`${f.row}-${f.start}`} f={f} goal={goal} />)}
        {model.fasts.length > shown && <button class="btn" style={{ margin: '12px 0', width: '100%' }} onClick={() => setShown(shown + 60)}>Show more</button>}
        {!model.fasts.length && <p class="muted">No fasts yet. Start one on the Fast tab, or add a past one.</p>}
      </div>
    </div>
  );
}

function weeklyBars(done: Fast[], goal: number) {
  const by = new Map<IsoDate, number[]>();
  for (const f of done) {
    const w = weekStart(dateOf(f.end!));
    by.set(w, [...(by.get(w) ?? []), fastLength(f)]);
  }
  return [...by.entries()].sort().map(([w, hs]) => {
    const h = hs.reduce((a, b) => a + b, 0) / hs.length;
    return { key: w, h, hit: h >= goal };
  });
}

function FastRow({ f, goal }: { f: Fast; goal: number }) {
  const h = fastLength(f);
  const t = targetOf(f, goal);
  const running = f.end == null;
  const tags = [
    running ? 'running' : '',
    f.leaveOut ? 'left out' : f.short ? 'short · not counted' : '',
    f.check ? `check: ${f.check.toLowerCase()}` : '',
    h > 24 && !running ? splitText(f) : '',
    /edited/i.test(f.source) ? 'edited' : /added/i.test(f.source) ? 'added later' : '',
  ].filter(Boolean);
  const body = (
    <>
      <span style={{ fontWeight: 600 }}>{formatWithDay(dateOf(f.end ?? f.start))}</span>
      <span style={{ fontWeight: f.short ? 500 : 700, textAlign: 'right', color: f.leaveOut || f.short ? 'var(--muted)' : !running && h >= t ? 'var(--good)' : undefined }}>{hm(h)}</span>
      <span class="small muted">{timeOf(f.start)}{dateOf(f.start) !== dateOf(f.end ?? f.start) ? ` ${formatWithDay(dateOf(f.start)).slice(0, 3)}` : ''} → {f.end != null ? timeOf(f.end) : 'now'}{f.brokeWith ? ` · ${f.brokeWith.toLowerCase()}` : ''}</span>
      <span class="small" style={{ textAlign: 'right', color: f.check ? 'var(--warn-ink)' : 'var(--muted)' }}>{tags.join(' · ')}</span>
    </>
  );
  const cls = `fast-row${f.short ? ' short' : ''}`;
  return f.row ? <a class={cls} href={`#/fast/edit/${f.row}`}>{body}</a> : <div class={cls}>{body}</div>;
}

function splitText(f: Fast): string {
  const parts: string[] = [];
  let rest = fastLength(f);
  let d = dateOf(f.end!);
  while (rest > 0.01) {
    const take = Math.min(24, rest);
    parts.unshift(`${formatWithDay(d).slice(0, 3)} ${Math.round(take)} h`);
    rest -= take;
    d = addDays(d, -1);
  }
  return parts.join(', ');
}

// ---------- edit or add ----------

function FastEdit({ model, row }: { model: Model; row?: number }) {
  const { saveFast, toast } = useApp();
  const old = row ? model.fasts.find((f) => f.row === row) : undefined;
  const goal = model.settings.fastGoalHours;
  const today = todayIso();
  const startDefault = old?.start ?? serialFrom(addDays(today, -1), '19:00')!;
  const endDefault = old ? old.end : serialFrom(today, '13:00');
  const [sd, setSd] = useState(dateOf(startDefault));
  const [st, setSt] = useState(timeOf(startDefault));
  const [ed, setEd] = useState(endDefault != null ? dateOf(endDefault) : '');
  const [et, setEt] = useState(endDefault != null ? timeOf(endDefault) : '');
  const [target, setTarget] = useState(String(old?.target ?? ''));
  const [brokeWith, setBrokeWith] = useState(old?.brokeWith || (old?.end == null && old ? '' : BREAKERS[0]));
  const [note, setNote] = useState(old?.note ?? '');
  const [countAnyway, setCountAnyway] = useState(old?.countAnyway ?? false);
  const [saving, setSaving] = useState(false);

  if (row && !old) {
    return (
      <div class="page fast">
        <h1>Fix a fast</h1>
        <div class="card muted">That fast isn't in your Fasts tab any more. <a href="#/fast/history">Back to all fasts</a></div>
      </div>
    );
  }

  const start = serialFrom(sd, st);
  const end = ed || et ? serialFrom(ed, et) : null;
  const running = !!old && old.end == null && !ed && !et;
  const ok = start != null && (running || (end != null && end > start)) && (end == null || end <= nowSerial() + 1 / 1440);
  const tNum = Number(target);
  const t = target && Number.isFinite(tNum) && tNum > 0 ? tNum : null;
  const hours = ok && end != null && start != null ? (end - start) * 24 : null;
  const met = hours != null && hours >= (t ?? goal);
  const shortH = model.settings.fastShortHours;
  const isShort = hours != null && hours < shortH;

  const save = async (leaveOut = old?.leaveOut ?? false) => {
    if (!ok || start == null) return;
    setSaving(true);
    try {
      const source = old ? (old.source && !/edited/i.test(old.source) ? `${old.source}, edited` : old.source || 'Edited') : 'Added';
      await saveFast({ start, end: running ? null : end, target: t, brokeWith: running ? '' : brokeWith, note: note.trim(), source, check: old?.check ?? '', leaveOut, countAnyway: isShort && countAnyway }, old);
      toast(leaveOut && !old?.leaveOut ? 'Fast left out. Its row is kept.' : old ? 'Fast updated.' : 'Fast added.');
      location.hash = '#/fast/history';
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const input = (label: string, type: string, value: string, set: (v: string) => void) => (
    <label class="field">
      {label}
      <input type={type} value={value} onInput={(e) => set((e.target as HTMLInputElement).value)} />
    </label>
  );

  return (
    <div class="page fast">
      <div class="row" style={{ gap: '8px', alignItems: 'center' }}>
        <a class="btn" href="#/fast/history" aria-label="Back to all fasts">‹</a>
        <h1>{old ? 'Fix a fast' : 'Add a past fast'}</h1>
      </div>
      {old?.check && <div class="alert"><b>Marked to check:</b> <p>{old.check}. Fix the times, or leave it out if it wasn't a real fast.</p></div>}
      <div class="card stack" style={{ gap: '14px' }}>
        <div class="section-label">Started (last bite)</div>
        <div class="form-grid">{input('Date', 'date', sd, setSd)}{input('Time', 'time', st, setSt)}</div>
        <div class="section-label">Ended (first food or milky drink){old && old.end == null ? ', leave empty while it runs' : ''}</div>
        <div class="form-grid">{input('Date', 'date', ed, setEd)}{input('Time', 'time', et, setEt)}</div>
        <div class="form-grid">
          <label class="field">
            Broke it with
            <select value={brokeWith} onChange={(e) => setBrokeWith((e.target as HTMLSelectElement).value)}>
              <option value="">Not recorded</option>
              {BREAKERS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          {input(`Target (h), empty = ${goal}`, 'number', target, setTarget)}
        </div>
        {input('Note', 'text', note, setNote)}
        <div class={!ok ? 'alert' : met ? 'banner good-bg' : 'banner'} style={{ padding: '12px' }}>
          <div class="small muted">Works out as</div>
          <div style={{ fontWeight: 700, fontSize: '18px' }}>
            {!ok ? 'Check the dates: the end must be after the start and not in the future.' : running ? 'Still running' : `${hm(hours!)} · ${met ? 'target met' : `${fmt((t ?? goal) - hours!, 1)} h short`}`}
          </div>
          {ok && end != null && isShort && !countAnyway ? <div class="small muted">A short fast (under {shortH} h): kept, but not counted in daily hours, streaks, averages or Tracking.</div>
            : ok && end != null && <div class="small muted">Counts on {formatWithDay(dateOf(end))}{hours! > 24 ? `, split across days: ${splitText({ start: start!, end } as Fast)}` : ', the day it ended'}.</div>}
        </div>
        {isShort && (
          <label class="row" style={{ gap: '8px', alignItems: 'center' }}>
            <input type="checkbox" checked={countAnyway} onChange={(e) => setCountAnyway((e.target as HTMLInputElement).checked)} />
            Count it as a normal fast anyway
          </label>
        )}
        <button class="btn primary block" disabled={!ok || saving} onClick={() => save()}>{saving ? 'Saving…' : old ? 'Save changes' : 'Add fast'}</button>
        {old && (
          <button class="btn" disabled={saving} style={{ color: old.leaveOut ? undefined : 'var(--bad)' }} onClick={() => save(!old.leaveOut)}>
            {old.leaveOut ? 'Count this fast again' : 'Not a real fast, leave it out'}
          </button>
        )}
        <div class="small muted">Edits are marked in the Fasts tab. Leaving a fast out keeps its row; it just stops counting in Trends, Findings and streaks.</div>
      </div>
    </div>
  );
}
