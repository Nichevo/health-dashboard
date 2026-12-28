import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, isoToSerial, todayIso } from '../data/dates';
import { MEASURES, pairs, relation, strengthWord, type Pair } from '../calc/explore';
import { MOOD_FIELD } from '../data/moods';
import { SeriesChart } from '../ui/SeriesChart';
import { xDate } from './trends/common';
import { shortDate } from '../ui/format';

// Explore: pick any two measures and see them together, over time and as a
// scatter, with the second one on the same day or 1 to 2 days later.
// Choices are remembered on this device.

const RANGES = [{ id: '3M', days: 91 }, { id: '6M', days: 182 }, { id: '1Y', days: 365 }, { id: 'All', days: 0 }];
const LAGS = [{ v: 0, label: 'Same day' }, { v: 1, label: 'Next day' }, { v: 2, label: '2 days later' }];
const KEY = 'hd.explore';

function load(): { a: string; b: string; lag: number; range: string } {
  const d = { a: 'oura.steps', b: 'oura.sleepScore', lag: 1, range: '6M' };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return d; }
}

function Scatter({ ps, aLabel, bLabel, line }: { ps: Pair[]; aLabel: string; bLabel: string; line: { slope: number; intercept: number } | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  const [pick, setPick] = useState<Pair | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = Math.min(320, Math.max(220, W * 0.6)), L = 44, R = 10, T = 10, B = 30;
  const ax = ps.map((p) => p.a), by = ps.map((p) => p.b);
  const [x0, x1] = [Math.min(...ax), Math.max(...ax)];
  const [y0, y1] = [Math.min(...by), Math.max(...by)];
  const px = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
  const py = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const f = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-NZ') : String(Math.round(v * 10) / 10));
  return (
    <div ref={box}>
      <svg class="chart scatter" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${bLabel} against ${aLabel}`}>
        {[y0, (y0 + y1) / 2, y1].map((v) => <g key={`y${v}`}><line class="grid" x1={L} x2={W - R} y1={py(v)} y2={py(v)} /><text x={L - 4} y={py(v) + 4} text-anchor="end">{f(v)}</text></g>)}
        {[x0, (x0 + x1) / 2, x1].map((v, i) => <text key={`x${v}`} x={px(v)} y={H - 14} text-anchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>{f(v)}</text>)}
        <text x={(L + W - R) / 2} y={H - 1} text-anchor="middle" class="lane-label">{aLabel}</text>
        {line && <line class="fit" x1={px(x0)} x2={px(x1)} y1={py(line.intercept + line.slope * x0)} y2={py(line.intercept + line.slope * x1)} />}
        {ps.map((p) => <circle key={p.date} class={`sc-dot${pick?.date === p.date ? ' picked' : ''}`} cx={px(p.a)} cy={py(p.b)} r={3.2} onPointerEnter={() => setPick(p)} onPointerDown={() => setPick(p)} />)}
      </svg>
      <div class="chart-tip">
        {pick ? <span><b>{shortDate(pick.date)}</b> · {aLabel} {f(pick.a)} · {bLabel} {f(pick.b)}<a class="open-day" href={`#/day/${pick.date}`}>Open this day ›</a></span> : <span class="muted">Each dot is one day. Tap a dot to see which.</span>}
      </div>
    </div>
  );
}

export function ExplorePage() {
  const { model } = useApp();
  const [st, setSt] = useState(load);
  const set = (p: Partial<typeof st>) => {
    const next = { ...st, ...p };
    setSt(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* fine */ }
  };
  if (!model) return <div class="page"><div class="card muted">Your data hasn't loaded yet.</div></div>;
  const today = todayIso();
  const days = RANGES.find((r) => r.id === st.range)?.days ?? 182;
  const from = days ? addDays(today, -days) : model.days[0]?.date ?? today;
  // LifeHelper's mood is only a choice once it has sent some.
  const options = MEASURES.filter((m) => m.key !== MOOD_FIELD || !!model?.moods.length);
  const A = MEASURES.find((m) => m.key === st.a) ?? MEASURES[0];
  const Bm = MEASURES.find((m) => m.key === st.b) ?? MEASURES[1];
  const ps = pairs(model.byDate, A.key, Bm.key, st.lag, from, addDays(today, -st.lag));
  const rel = relation(ps);
  const lagText = st.lag === 0 ? 'the same day' : st.lag === 1 ? 'the next day' : '2 days later';
  const series = (key: string) => {
    const out: { x: number; y: number }[] = [];
    for (let d = from; d <= today; d = addDays(d, 1)) { const v = model.byDate.get(d)?.f[key]; if (typeof v === 'number') out.push({ x: isoToSerial(d), y: v }); }
    return out;
  };
  const sentence = () => {
    if (!rel) return `Only ${ps.length} days have both in this range. It needs at least 10.`;
    const dir = rel.r > 0 ? 'higher' : 'lower';
    const sure = rel.p < 0.01 ? 'unlikely to be luck' : rel.p < 0.1 ? 'could still be luck' : 'easily luck';
    if (Math.abs(rel.r) < 0.1) return `Over ${rel.n} days there's no real link between ${A.label.toLowerCase()} and ${Bm.label.toLowerCase()} ${lagText}.`;
    return `Over ${rel.n} days, more ${A.label.toLowerCase()} went with ${dir} ${Bm.label.toLowerCase()} ${lagText}: ${strengthWord(rel.r)} (r ${rel.r.toFixed(2)}), ${sure}.`;
  };
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <h1>Explore</h1>
      <div class="card stack" style={{ gap: '10px' }}>
        <div class="explore-pick">
          <label>First<select value={A.key} onChange={(e) => set({ a: (e.currentTarget as HTMLSelectElement).value })}>{options.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
          <label>Then<select value={Bm.key} onChange={(e) => set({ b: (e.currentTarget as HTMLSelectElement).value })}>{options.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
        </div>
        <div class="between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div class="seg" role="group" aria-label="When">{LAGS.map((l) => <button key={l.v} aria-pressed={st.lag === l.v ? 'true' : 'false'} onClick={() => set({ lag: l.v })}>{l.label}</button>)}</div>
          <div class="seg" role="group" aria-label="How far back">{RANGES.map((r) => <button key={r.id} aria-pressed={st.range === r.id ? 'true' : 'false'} onClick={() => set({ range: r.id })}>{r.id}</button>)}</div>
        </div>
        <div class="banner">{sentence()}</div>
      </div>
      {ps.length >= 10 && (
        <div class="card">
          <div class="card-title"><h2>{Bm.label} {lagText} against {A.label.toLowerCase()}</h2></div>
          <Scatter ps={ps} aLabel={A.label} bLabel={Bm.label} line={rel && Math.abs(rel.r) >= 0.1 ? rel : null} />
        </div>
      )}
      <div class="card">
        <div class="card-title"><h2>Over time</h2></div>
        <SeriesChart label={A.label} series={[{ name: A.label, tone: 's1', kind: 'line', withDots: true, points: series(A.key), gap: 3 }]} xFormat={xDate} xDates height={130} dayLink />
        <SeriesChart label={Bm.label} series={[{ name: Bm.label, tone: 's2', kind: 'line', withDots: true, points: series(Bm.key), gap: 3 }]} xFormat={xDate} xDates height={130} dayLink />
      </div>
      <div class="small muted">A link here isn't proof one causes the other; both can follow something else, like a busy week. To test a hunch properly, use Findings, which adjust for your trend and for luck.</div>
    </div>
  );
}
