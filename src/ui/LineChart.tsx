import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isoToSerial, type IsoDate } from '../data/dates';
import { dateTicks } from './dateTicks';
import { shortDate } from './format';
import { PinKey, PinMarks, usePinFilter } from './Pins';
import { pinsText, type Pin } from '../calc/pins';

export interface Point {
  date: IsoDate;
  dot?: number | null;
  line?: number | null;
  /** Start a new line segment here (a gap in the data). */
  breakBefore?: boolean;
}

interface Props {
  points: Point[];
  goal?: number | null;
  height?: number;
  unit?: string;
  label: string;
  format?: (n: number) => string;
  /** Shaded date ranges (life events). */
  bands?: Band[];
  /** Shaded value ranges across the whole chart, such as BMI categories. */
  zones?: Zone[];
  /** Offer "Open this day" for the tapped point (off for weekly points). */
  dayLink?: boolean;
  /** Notes, day tags and supplement starts as marks along the bottom. */
  pins?: Pin[];
  /** Show the key that hides or shows each kind of pin (off when several small charts sit together). */
  pinKey?: boolean;
}

export interface Zone {
  from: number;
  to: number;
  label: string;
  /** CSS class suffix that sets the colour: zone-<kind>. */
  kind: string;
}

export interface Band {
  x0: number;
  x1: number;
  kind: string;
}

const PAD = { l: 36, r: 10, t: 10, b: 22 };

/** Dots plus a line with gaps, an optional dashed goal, and tap/hover to read values. */
export function LineChart({ points, goal, height = 220, unit = '', label, format = (n) => n.toFixed(1), bands = [], zones = [], dayLink = true, pins = [], pinKey = true }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const pf = usePinFilter(pins);
  const svg = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Draw at the real pixel width so text and lines stay the same size on every screen.
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    if (!points.length) return null;
    const xs = points.map((p) => isoToSerial(p.date));
    const ys = points.flatMap((p) => [p.dot, p.line]).filter((v): v is number => v != null);
    if (goal != null) ys.push(goal);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs, x0 + 1);
    let y0 = Math.min(...ys);
    let y1 = Math.max(...ys);
    const pad = Math.max((y1 - y0) * 0.08, 0.5);
    y0 -= pad;
    y1 += pad;
    // Round gridlines: 1, 2 or 5 times a power of ten, about four of them.
    const raw = (y1 - y0) / 4;
    const p10 = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw) ?? raw;
    const ticks: number[] = [];
    for (let t = Math.ceil(y0 / step) * step; t <= y1; t += step) ticks.push(Number(t.toFixed(6)));
    const H = height;
    const sx = (x: number) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const sy = (y: number) => PAD.t + (1 - (y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
    const paths: string[] = [];
    let cur = '';
    points.forEach((p, i) => {
      if (p.line == null) return;
      const cmd = !cur || p.breakBefore ? 'M' : 'L';
      if (cmd === 'M' && cur) {
        paths.push(cur);
        cur = '';
      }
      cur += `${cmd}${sx(xs[i]).toFixed(1)},${sy(p.line).toFixed(1)}`;
    });
    if (cur) paths.push(cur);
    return { xs, sx, sy, paths, ticks, H, x0, x1, y0, y1 };
  }, [points, goal, height, W]);

  if (!geo) return <div ref={box} class="muted small">No data yet.</div>;

  const pick = (clientX: number) => {
    const el = svg.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0;
    let bestD = Infinity;
    geo.xs.forEach((v, i) => {
      const d = Math.abs(geo.sx(v) - x);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best);
  };

  const h = hover != null ? points[hover] : points[points.length - 1];
  return (
    <div ref={box}>
      <svg
        ref={svg}
        class="chart"
        viewBox={`0 0 ${W} ${geo.H}`}
        role="img"
        aria-label={label}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
      >
        {zones.map((z) => {
          const lo = Math.max(z.from, geo.y0);
          const hi = Math.min(z.to, geo.y1);
          if (hi <= lo) return null;
          const top = geo.sy(hi);
          const h = geo.sy(lo) - top;
          return (
            <g key={z.label}>
              <rect class={`zone zone-${z.kind}`} x={PAD.l} y={top} width={W - PAD.l - PAD.r} height={h} />
              {h > 13 && <text class="zone-label" x={W - PAD.r - 4} y={top + 12} text-anchor="end">{z.label}</text>}
            </g>
          );
        })}
        {geo.ticks.map((t) => (
          <g key={t}>
            <line class="grid" x1={PAD.l} x2={W - PAD.r} y1={geo.sy(t)} y2={geo.sy(t)} />
            <text x={PAD.l - 6} y={geo.sy(t) + 4} text-anchor="end">{format(t)}</text>
          </g>
        ))}
        {dateTicks(geo.x0, geo.x1, W - PAD.l - PAD.r).map((t) => <line key={`g${t.x}`} class="grid xgrid" x1={geo.sx(t.x)} x2={geo.sx(t.x)} y1={PAD.t} y2={geo.H - PAD.b} />)}
        <Bands bands={bands} x0={geo.x0} x1={geo.x1} sx={geo.sx} top={PAD.t} bottom={geo.H - PAD.b} />
        <PinMarks pins={pf.shown} x0={geo.x0} x1={geo.x1} sx={geo.sx} bottom={geo.H - PAD.b} />
        {goal != null && <line class="goal" x1={PAD.l} x2={W - PAD.r} y1={geo.sy(goal)} y2={geo.sy(goal)} />}
        {points.map((p, i) => (p.dot != null ? <circle key={i} class="dot" cx={geo.sx(geo.xs[i])} cy={geo.sy(p.dot)} r={3} /> : null))}
        {geo.paths.map((d, i) => <path key={i} class="line" d={d} />)}
        {hover != null && <line class="cursor" x1={geo.sx(geo.xs[hover])} x2={geo.sx(geo.xs[hover])} y1={PAD.t} y2={geo.H - PAD.b} />}
        {dateTicks(geo.x0, geo.x1, W - PAD.l - PAD.r).map((t) => {
          const x = geo.sx(t.x);
          const anchor = x < PAD.l + 24 ? 'start' : x > W - PAD.r - 24 ? 'end' : 'middle';
          return (
            <g key={t.x}>
              <text x={x} y={geo.H - 4} text-anchor={anchor}>{t.label}</text>
            </g>
          );
        })}
      </svg>
      <div class="chart-tip" aria-live="polite">
        {h && (
          <span>
            <b>{shortDate(h.date)}{geo.x1 - geo.x0 > 300 ? ` ${h.date.slice(0, 4)}` : ''}</b>
            {h.dot != null && <> · {format(h.dot)}{unit && ` ${unit}`}</>}
            {h.line != null && <span class="muted"> · avg {format(h.line)}</span>}
            {pinsText(pf.shown, isoToSerial(h.date)) && <span class="pin-text"> · {pinsText(pf.shown, isoToSerial(h.date))}</span>}
            {dayLink && <a class="open-day" href={`#/day/${h.date}`}>Open this day ›</a>}
          </span>
        )}
      </div>
      {pinKey && <PinKey pins={pins} hidden={pf.hidden} toggle={pf.toggle} />}
    </div>
  );
}

/** Shaded x-ranges with a kind label; x in the chart's own units, half a unit either side. */
export function Bands({ bands, x0, x1, sx, top, bottom }: { bands: Band[]; x0: number; x1: number; sx: (x: number) => number; top: number; bottom: number }) {
  return (
    <>
      {bands.map((b, i) => {
        const a = Math.max(b.x0 - 0.5, x0);
        const z = Math.min(b.x1 + 0.5, x1);
        if (z <= a) return null;
        const w = sx(z) - sx(a);
        return (
          <g key={i}>
            <rect class={`band ${b.kind.toLowerCase()}`} x={sx(a)} y={top} width={Math.max(w, 2)} height={bottom - top} />
            {w > 34 && <text class="band-label" x={sx(a) + 3} y={top + 11}>{b.kind}</text>}
          </g>
        );
      })}
    </>
  );
}
