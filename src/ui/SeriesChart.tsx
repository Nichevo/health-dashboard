import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Bands, type Band } from './LineChart';

// A small chart for several series on a numeric x-axis (days since a start,
// date serials, week numbers...). Series can be lines, dots or bars. Tap or
// hover to read every series at that x.

export interface Series {
  name: string;
  /** CSS colour class: s1..s5 (see styles.css). */
  tone: 's1' | 's2' | 's3' | 's4' | 's5' | 'muted';
  kind: 'line' | 'dots' | 'open' | 'bars';
  points: { x: number; y: number; faded?: boolean }[];
  dashed?: boolean;
  /** Draw a dot on each point of a line. */
  withDots?: boolean;
  /** Break the line when x jumps by more than this. */
  gap?: number;
}

interface Props {
  series: Series[];
  label: string;
  height?: number;
  xFormat: (x: number) => string;
  yFormat?: (y: number) => string;
  unit?: string;
  yLines?: { y: number; label?: string }[];
  xLines?: { x: number; label?: string }[];
  /** Always include zero on the y-axis (for bars and change-from-start charts). */
  zero?: boolean;
  /** Stack the bar series on top of each other, in order, instead of overlapping them. */
  stack?: boolean;
  /** Shaded x-ranges (life events), in x units. */
  bands?: Band[];
}

const PAD = { l: 40, r: 10, t: 12, b: 22 };

export function SeriesChart({ series, label, height = 200, xFormat, yFormat = (n) => String(Math.round(n * 10) / 10), unit = '', yLines = [], xLines = [], zero, stack, bands = [] }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const pts = series.flatMap((s) => s.points);
    if (!pts.length) return null;
    const xs = [...new Set(pts.map((p) => p.x))].sort((a, b) => a - b);
    const sums = new Map<number, number>();
    if (stack) for (const sr of series) if (sr.kind === 'bars') for (const p of sr.points) sums.set(p.x, (sums.get(p.x) ?? 0) + p.y);
    const ys = [...pts.map((p) => p.y), ...sums.values(), ...yLines.map((l) => l.y), ...(zero || stack ? [0] : [])];
    const x0 = xs[0];
    const x1 = Math.max(xs[xs.length - 1], x0 + 1);
    let y0 = Math.min(...ys);
    let y1 = Math.max(...ys);
    const pad = Math.max((y1 - y0) * 0.08, 0.5);
    if (!((zero || stack) && y0 === 0)) y0 -= pad;
    y1 += pad;
    const raw = (y1 - y0) / 4;
    const p10 = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw) ?? raw;
    const ticks: number[] = [];
    for (let t = Math.ceil(y0 / step) * step; t <= y1; t += step) ticks.push(Number(t.toFixed(6)));
    const bars = series.filter((s) => s.kind === 'bars').length;
    const bw = bars ? Math.max(3, Math.min(28, ((W - PAD.l - PAD.r) / Math.max(xs.length, 1)) * 0.7)) : 0;
    const left = PAD.l + bw / 2;
    const right = W - PAD.r - bw / 2;
    const sx = (x: number) => left + ((x - x0) / (x1 - x0)) * (right - left);
    const sy = (y: number) => PAD.t + (1 - (y - y0) / (y1 - y0)) * (height - PAD.t - PAD.b);
    return { xs, sx, sy, ticks, bw, base: sy(Math.max(y0, Math.min(0, y1))), x0, x1 };
  }, [series, yLines, zero, stack, height, W]);

  if (!geo) return <div ref={box} class="muted small">No data yet.</div>;

  const pick = (clientX: number) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0;
    let bestD = Infinity;
    geo.xs.forEach((v, i) => {
      const d = Math.abs(geo.sx(v) - x);
      if (d < bestD) { bestD = d; best = i; }
    });
    setHover(best);
  };

  const path = (s: Series) => {
    let d = '';
    s.points.forEach((p, i) => {
      const brk = i === 0 || (s.gap != null && p.x - s.points[i - 1].x > s.gap);
      d += `${brk ? 'M' : 'L'}${geo.sx(p.x).toFixed(1)},${geo.sy(p.y).toFixed(1)}`;
    });
    return d;
  };

  const hx = hover != null ? geo.xs[hover] : geo.xs[geo.xs.length - 1];
  const readout = series
    .map((s) => ({ s, p: s.points.find((p) => p.x === hx) }))
    .filter((r) => r.p);

  return (
    <div ref={box}>
      <svg
        ref={svg}
        class="chart"
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={label}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
      >
        {geo.ticks.map((t) => (
          <g key={t}>
            <line class="grid" x1={PAD.l} x2={W - PAD.r} y1={geo.sy(t)} y2={geo.sy(t)} />
            <text x={PAD.l - 6} y={geo.sy(t) + 4} text-anchor="end">{yFormat(t)}</text>
          </g>
        ))}
        <Bands bands={bands} x0={geo.x0} x1={geo.x1} sx={geo.sx} top={PAD.t} bottom={height - PAD.b} />
        {xLines.map((l) => (
          <g key={`x${l.x}`}>
            <line class="mark" x1={geo.sx(l.x)} x2={geo.sx(l.x)} y1={PAD.t} y2={height - PAD.b} />
            {l.label && <text x={geo.sx(l.x) + 4} y={PAD.t + 10}>{l.label}</text>}
          </g>
        ))}
        {(() => {
          const acc = new Map<number, number>();
          return series.filter((s) => s.kind === 'bars').map((s) =>
            s.points.map((p) => {
              const from = stack ? acc.get(p.x) ?? 0 : 0;
              if (stack) acc.set(p.x, from + p.y);
              const y = geo.sy(from + p.y);
              const b = stack ? geo.sy(from) : geo.base;
              return <rect key={`${s.name}${p.x}`} class={`bar ${s.tone}${p.faded ? ' faded' : ''}`} x={geo.sx(p.x) - geo.bw / 2} y={Math.min(y, b)} width={geo.bw} height={Math.abs(b - y)} rx={stack ? 0 : 2} />;
            }),
          );
        })()}
        {yLines.map((l) => (
          <g key={`y${l.y}`}>
            <line class="goal" x1={PAD.l} x2={W - PAD.r} y1={geo.sy(l.y)} y2={geo.sy(l.y)} />
            {l.label && <text x={W - PAD.r} y={geo.sy(l.y) - 4} text-anchor="end">{l.label}</text>}
          </g>
        ))}
        {series.filter((s) => s.kind === 'line').map((s) => <path key={s.name} class={`sline ${s.tone}${s.dashed ? ' dashed' : ''}`} d={path(s)} />)}
        {series.filter((s) => s.kind === 'dots' || s.kind === 'open' || (s.kind === 'line' && s.withDots)).map((s) =>
          s.points.map((p) => <circle key={`${s.name}${p.x}`} class={`sdot ${s.tone}${s.kind === 'open' ? ' open' : ''}`} cx={geo.sx(p.x)} cy={geo.sy(p.y)} r={3.5} />),
        )}
        {hover != null && <line class="cursor" x1={geo.sx(hx)} x2={geo.sx(hx)} y1={PAD.t} y2={height - PAD.b} />}
        <text x={PAD.l} y={height - 4}>{xFormat(geo.xs[0])}</text>
        <text x={W - PAD.r} y={height - 4} text-anchor="end">{xFormat(geo.xs[geo.xs.length - 1])}</text>
      </svg>
      <div class="chart-tip" aria-live="polite">
        <b>{xFormat(hx)}</b>
        {readout.map(({ s, p }) => <span key={s.name}> · <span class="muted">{s.name}</span> {yFormat(p!.y)}{unit && ` ${unit}`}</span>)}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: { name: string; tone: Series['tone']; kind?: 'line' | 'dot' | 'open' | 'bar' | 'goal' }[] }) {
  return (
    <div class="legend">
      {items.map((i) => <span key={i.name}><i class={`${i.kind ?? 'line'} ${i.tone}`} />{i.name}</span>)}
    </div>
  );
}
