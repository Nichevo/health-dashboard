import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Bands, type Band } from './LineChart';
import { dateTicks } from './dateTicks';
import { serialToIso } from '../data/dates';
import { where, type BandPoint } from '../calc/normal';
import { pinsText, type Pin } from '../calc/pins';
import { PinKey, PinMarks, usePinFilter } from './Pins';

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
  /** x values are date serials: label the axis with spread-out dates (months and years on long views). */
  xDates?: boolean;
  /** "Your normal" band behind one series (see calc/normal.ts); that series' points outside it are ringed. */
  normal?: { of: string; band: BandPoint[]; better?: 'high' | 'low' };
  /** x values are single days: offer "Open this day" for the tapped day. */
  dayLink?: boolean;
  /** Notes, day tags and supplement starts as marks along the bottom (date serials only). */
  pins?: Pin[];
}

const PAD = { l: 40, r: 10, t: 12, b: 22 };

export function SeriesChart({ series, label, height = 200, xFormat, yFormat = (n) => String(Math.round(n * 10) / 10), unit = '', yLines = [], xLines = [], zero, stack, bands = [], xDates, normal, dayLink, pins = [] }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const pf = usePinFilter(xDates ? pins : []);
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
    const x0 = xs[0];
    const x1 = Math.max(xs[xs.length - 1], x0 + 1);
    const nb = normal ? normal.band.filter((b) => b.x >= x0 && b.x <= x1) : [];
    const ys = [...pts.map((p) => p.y), ...sums.values(), ...yLines.map((l) => l.y), ...(zero || stack ? [0] : []), ...nb.flatMap((b) => [b.lo, b.hi])];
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
    // The band as one or more shaded areas, split where the data has a gap.
    const of = normal ? series.find((s) => s.name === normal.of) : undefined;
    const gap = of?.gap ?? Infinity;
    const runs: BandPoint[][] = [];
    for (const b of nb) {
      const run = runs[runs.length - 1];
      if (!run || b.x - run[run.length - 1].x > gap) runs.push([b]);
      else run.push(b);
    }
    const area = runs
      .filter((r) => r.length > 1)
      .map((r) => `M${r.map((b) => `${sx(b.x).toFixed(1)},${sy(b.hi).toFixed(1)}`).join('L')}L${[...r].reverse().map((b) => `${sx(b.x).toFixed(1)},${sy(b.lo).toFixed(1)}`).join('L')}Z`);
    const bandAt = new Map(nb.map((b) => [b.x, b]));
    return { xs, sx, sy, ticks, bw, base: sy(Math.max(y0, Math.min(0, y1))), x0, x1, area, bandAt };
  }, [series, yLines, zero, stack, height, W, normal]);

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
        {xDates && dateTicks(geo.x0, geo.x1, W - PAD.l - PAD.r).map((t) => <line key={`g${t.x}`} class="grid xgrid" x1={geo.sx(t.x)} x2={geo.sx(t.x)} y1={PAD.t} y2={height - PAD.b} />)}
        <Bands bands={bands} x0={geo.x0} x1={geo.x1} sx={geo.sx} top={PAD.t} bottom={height - PAD.b} />
        <PinMarks pins={pf.shown} x0={geo.x0} x1={geo.x1} sx={geo.sx} bottom={height - PAD.b} />
        {geo.area.map((d, i) => <path key={`n${i}`} class="normal-band" d={d} />)}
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
        {normal && series.filter((s) => s.name === normal.of).map((s) =>
          s.points.map((p) => {
            const b = geo.bandAt.get(p.x);
            const w = b && where(p.y, b);
            const tone = !normal.better ? '' : w === normal.better ? ' good' : ' bad';
            return w && w !== 'usual' ? <circle key={`o${p.x}`} class={`out-ring${tone}`} cx={geo.sx(p.x)} cy={geo.sy(p.y)} r={5.5} /> : null;
          }),
        )}
        {hover != null && <line class="cursor" x1={geo.sx(hx)} x2={geo.sx(hx)} y1={PAD.t} y2={height - PAD.b} />}
        {xDates ? (
          dateTicks(geo.x0, geo.x1, W - PAD.l - PAD.r).map((t) => {
            const x = geo.sx(t.x);
            const anchor = x < PAD.l + 24 ? 'start' : x > W - PAD.r - 24 ? 'end' : 'middle';
            return (
              <g key={t.x}>
                <text x={x} y={height - 4} text-anchor={anchor}>{t.label}</text>
              </g>
            );
          })
        ) : (
          spreadTicks(geo.xs, geo.sx, xFormat).map((x) => {
            const px = geo.sx(x);
            const anchor = px < PAD.l + 24 ? 'start' : px > W - PAD.r - 24 ? 'end' : 'middle';
            return <text key={x} x={px} y={height - 4} text-anchor={anchor}>{xFormat(x)}</text>;
          })
        )}
      </svg>
      <div class="chart-tip" aria-live="polite">
        <b>{tipLabel(xFormat(hx), hx, !!xDates && geo.x1 - geo.x0 > 300)}</b>
        {readout.map(({ s, p }) => <span key={s.name}> · <span class="muted">{s.name}</span> {yFormat(p!.y)}{unit && ` ${unit}`}</span>)}
        {(() => {
          const b = geo.bandAt.get(hx);
          return b ? <span class="muted"> · usual {yFormat(b.lo)}–{yFormat(b.hi)}</span> : null;
        })()}
        {pinsText(pf.shown, hx) && <span class="pin-text"> · {pinsText(pf.shown, hx)}</span>}
        {dayLink && <a class="open-day" href={`#/day/${serialToIso(hx)}`}>Open this day ›</a>}
      </div>
      <PinKey pins={xDates ? pins : []} hidden={pf.hidden} toggle={pf.toggle} />
    </div>
  );
}

export function Legend({ items }: { items: { name: string; tone: Series['tone']; kind?: 'line' | 'dot' | 'open' | 'bar' | 'goal' | 'normal' }[] }) {
  return (
    <div class="legend">
      {items.map((i) => <span key={i.name}><i class={`${i.kind ?? 'line'} ${i.tone}`} />{i.name}</span>)}
    </div>
  );
}

/** Add the year to a date label on long charts, unless it already has one. */
function tipLabel(label: string, x: number, long: boolean) {
  return long && !/\d{4}/.test(label) ? `${label} ${serialToIso(x).slice(0, 4)}` : label;
}

/** Label as many of the real x values as fit without overlapping, always keeping the first. */
function spreadTicks(xs: number[], sx: (x: number) => number, fmt: (x: number) => string): number[] {
  if (!xs.length) return [];
  const longest = Math.max(...xs.map((x) => fmt(x).length));
  const gap = longest * 6.5 + 14;
  const out = [xs[0]];
  for (const x of xs.slice(1)) if (sx(x) - sx(out[out.length - 1]) >= gap) out.push(x);
  // Swap the last pick for the very last value when it fits, so the end of the axis is labelled.
  const last = xs[xs.length - 1];
  if (out[out.length - 1] !== last && out.length > 1 && sx(last) - sx(out[out.length - 2]) >= gap) out[out.length - 1] = last;
  return out;
}
