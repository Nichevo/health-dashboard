import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dayDots, lagGaps, lagOf, median, type DayDot } from '../calc/evidence';
import type { Finding, Prepared } from '../calc/findings';
import { pct, sizeText } from '../calc/effect';
import { dayDate, fmt } from '../ui/format';

// "Show the days" on a finding: the plain values behind it, so you can see
// the spread, spot odd days and open any of them. Folded by default.

const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function useWidth(min = 260) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(min, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [box, W] as const;
}

/** A fixed small wobble per date so dots on the same value don't hide each other. */
const wobble = (d: string) => {
  let h = 0;
  for (const c of d) h = (h * 31 + c.charCodeAt(0)) % 997;
  return h / 997 - 0.5;
};

function DotStrip({ dots, f }: { dots: DayDot[]; f: Finding }) {
  const [box, W] = useWidth();
  const [pick, setPick] = useState<DayDot | null>(null);
  const vals = dots.map((d) => d.v);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const L = 92, R = 12, rowH = 40, T = 6;
  const x = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  const rows = [
    { on: true, label: 'With it', dots: dots.filter((d) => d.on) },
    { on: false, label: 'Without', dots: dots.filter((d) => !d.on) },
  ];
  const H = T + rows.length * rowH + 20;
  const dp = Math.abs(hi) >= 20 ? 0 : 1;
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <div ref={box}>
      <svg class="chart evidence" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Each day's ${lc(f.outcomeLabel)}, with and without the habit`}>
        {ticks.map((t) => <g key={t}><line class="grid xgrid" x1={x(t)} x2={x(t)} y1={T} y2={H - 18} /><text x={x(t)} y={H - 4} text-anchor={t === lo ? 'start' : t === hi ? 'end' : 'middle'}>{fmt(t, dp)}</text></g>)}
        {rows.map((r, i) => {
          const mid = T + i * rowH + rowH / 2;
          const m = median(r.dots.map((d) => d.v));
          return (
            <g key={r.label}>
              <text class="lane-label" x={L - 8} y={mid + 4} text-anchor="end">{r.label} ({r.dots.length})</text>
              {r.dots.map((d) => (
                <circle key={d.date} class={`edot ${r.on ? 'on' : 'off'}${pick?.date === d.date ? ' picked' : ''}`} cx={x(d.v)} cy={mid + wobble(d.date) * (rowH - 12)} r={3.2}
                  onPointerDown={() => setPick(d)} onPointerEnter={() => setPick(d)} />
              ))}
              {m != null && <line class="emedian" x1={x(m)} x2={x(m)} y1={mid - rowH / 2 + 3} y2={mid + rowH / 2 - 3} />}
            </g>
          );
        })}
      </svg>
      <div class="chart-tip">
        {pick
          ? <span><b>{dayDate(pick.date)}</b> · {fmt(pick.v, dp)}{f.unit ? ` ${f.unit}` : ''} · {pick.on ? 'with it' : 'without'}<a class="open-day" href={`#/day/${pick.date}`}>Open this day ›</a></span>
          : <span class="muted">Tap a dot to see the day. The dark line in each row is the middle day.</span>}
      </div>
    </div>
  );
}

function LagBars({ f, p }: { f: Finding; p: Prepared }) {
  const gaps = useMemo(() => lagGaps(p, f), [p, f]);
  const [box, W] = useWidth();
  const shown = gaps.filter((g) => g.gap != null);
  if (shown.length < 2) return null;
  const max = Math.max(...shown.map((g) => Math.abs(g.gap!)), 1e-9);
  const H = 120, T = 16, B = 30, mid = T + (H - T - B) / 2, hh = (H - T - B) / 2;
  const bw = W / gaps.length;
  const found = lagOf(f);
  return (
    <div ref={box}>
      <svg class="chart evidence" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The effect when the habit was 0 to 3 days before">
        <line class="grid" x1={0} x2={W} y1={mid} y2={mid} />
        {gaps.map((g, i) => {
          if (g.gap == null) return <text key={g.lag} x={i * bw + bw / 2} y={mid + 4} text-anchor="middle">–</text>;
          const h = (Math.abs(g.gap) / max) * hh;
          const helps = (g.gap > 0) === (f.better === 'higher');
          return (
            <g key={g.lag}>
              <rect class={`lagbar ${helps ? 'good' : 'bad'}${g.lag === found ? ' found' : ''}`} x={i * bw + bw * 0.25} width={bw * 0.5} y={g.gap >= 0 ? mid - h : mid} height={Math.max(1, h)} rx={3} style={{ opacity: 0.35 + 0.65 * (g.sure ?? 0) }} />
              <text x={i * bw + bw / 2} y={g.gap >= 0 ? mid - h - 4 : mid + h + 11} text-anchor="middle">{sizeText(g.gap, f.unit)}</text>
            </g>
          );
        })}
        {gaps.map((g, i) => <text key={`l${g.lag}`} class="lane-label" x={i * bw + bw / 2} y={H - 14} text-anchor="middle">{g.lag === 0 ? 'Same day' : `${g.lag} day${g.lag > 1 ? 's' : ''} before`}</text>)}
        {gaps.map((g, i) => <text key={`s${g.lag}`} x={i * bw + bw / 2} y={H - 2} text-anchor="middle">{g.sure != null ? `${pct(g.sure)} sure` : ''}</text>)}
      </svg>
    </div>
  );
}

export function EvidenceCard({ f, p }: { f: Finding; p: Prepared }) {
  const [open, setOpen] = useState(false);
  const dots = useMemo(() => (open ? dayDots(p, f) : []), [open, p, f]);
  return (
    <details class="card evidence-card" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><h2 style={{ display: 'inline', margin: 0 }}>Show the days</h2> <span class="small muted">each day behind this finding</span></summary>
      {open && (
        <div class="stack" style={{ marginTop: '10px' }}>
          {dots.length >= 6 ? <DotStrip dots={dots} f={f} /> : <div class="small muted">Too few days in the last 12 months to show.</div>}
          <div class="small muted">Last 12 months, plain values of {lc(f.outcomeLabel)}{lagOf(f) ? `, with the habit ${lagOf(f)} days before and not since` : ''}. The finding itself adjusts each day for your trend and pulls lucky gaps back, so its number can differ a little from these middles.</div>
          <h3 style={{ margin: '8px 0 0', fontSize: '15px' }}>When does it show up?</h3>
          <LagBars f={f} p={p} />
          <div class="small muted">The same read with the habit on the day, or 1 to 3 days before (and not since). Fainter bars are less sure. The outlined bar is how this finding was read.</div>
        </div>
      )}
    </details>
  );
}
