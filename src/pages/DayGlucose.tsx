import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import type { IsoDate } from '../data/dates';
import { loadReadings, SLOTS, type ReadingDay } from '../data/glucoseReadings';
import { fmt } from '../ui/format';

// Glucose on the one-day view: that day's 5-minute readings on the same
// midnight-to-midnight axis as the strip above, with the 3.9–7.8 target and
// the start of each eating window marked. Only loads the readings tab when
// the daily Glucose tab says a sensor was on that day (and uses the 6-hour
// copy on the device when there is one).

const LEFT = 92;

export function dayCurve(days: ReadingDay[], date: IsoDate): { h: number; v: number }[] {
  const pts: { h: number; v: number }[] = [];
  for (const d of days) {
    if (d.date !== date) continue;
    d.values.forEach((v, i) => { if (v != null) pts.push({ h: (i * 24) / SLOTS, v }); });
  }
  return pts.sort((a, b) => a.h - b.h);
}

export function DayGlucose({ date, eats }: { date: IsoDate; eats: number[] }) {
  const { model, config } = useApp();
  const sheetId = config.healthSheetId;
  const tabName = model?.settings.tabs.glucoseReadings ?? 'Glucose readings';
  const onSensor = !!model?.glucose.some((g) => g.date === date);
  const [pts, setPts] = useState<{ h: number; v: number }[] | null>(null);
  const [hover, setHover] = useState<{ h: number; v: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    setPts(null);
    if (!sheetId || !onSensor) return;
    let live = true;
    loadReadings(sheetId, tabName).then((d) => live && setPts(d ? dayCurve(d, date) : []), () => live && setPts([]));
    return () => { live = false; };
  }, [sheetId, tabName, date, onSensor]);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pts != null && pts.length > 0]);
  if (!onSensor || !pts || pts.length < 12) return null;

  const H = 150, T = 8, B = 20, right = 10;
  const top = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.v)) + 0.5));
  const lo = Math.min(3, Math.floor(Math.min(...pts.map((p) => p.v))));
  const x = (h: number) => LEFT + (h / 24) * (W - LEFT - right);
  const y = (v: number) => T + (1 - (v - lo) / (top - lo)) * (H - T - B);
  // Break the line where readings are missing for more than 15 minutes.
  let d = '';
  pts.forEach((p, i) => { d += `${i && p.h - pts[i - 1].h <= 0.26 ? 'L' : 'M'}${x(p.h).toFixed(1)},${y(p.v).toFixed(1)}`; });
  const vals = pts.map((p) => p.v);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const inRange = (vals.filter((v) => v >= 3.9 && v <= 7.8).length / vals.length) * 100;
  const peak = pts.reduce((a, b) => (b.v > a.v ? b : a));
  const clock = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
  const pick = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const h = ((((e.clientX - r.left) / r.width) * W - LEFT) / (W - LEFT - right)) * 24;
    setHover(pts.reduce((a, b) => (Math.abs(b.h - h) < Math.abs(a.h - h) ? b : a)));
  };
  return (
    <div class="card">
      <div class="card-title"><h2>Glucose</h2><a class="small" href="#/trends/glucose">Your typical day ›</a></div>
      <div ref={box}>
        <svg class="chart agp" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Glucose through the day" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
          <rect class="agp-range" x={LEFT} y={y(7.8)} width={W - LEFT - right} height={y(3.9) - y(7.8)} />
          {[3.9, 7.8, 10].filter((v) => v <= top).map((v) => <g key={v}><line class="grid" x1={LEFT} x2={W - right} y1={y(v)} y2={y(v)} /><text x={LEFT - 8} y={y(v) + 4} text-anchor="end">{v}</text></g>)}
          {[0, 6, 12, 18, 24].map((h) => <text key={h} x={x(h)} y={H - 4} text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{`${String(h % 24).padStart(2, '0')}:00`}</text>)}
          {eats.map((h, i) => <line key={i} class="eat-start" x1={x(h)} x2={x(h)} y1={T} y2={H - B} />)}
          <path class="agp-mid" d={d} />
          {hover && <circle class="dot-hover" cx={x(hover.h)} cy={y(hover.v)} r={4} />}
        </svg>
      </div>
      <div class="chart-tip small">
        {hover ? <span><b>{clock(hover.h)}</b> · {fmt(hover.v, 1)} mmol/L</span> : <span>Average {fmt(mean, 1)} · {fmt(inRange, 0, '%')} in 3.9–7.8 · highest {fmt(peak.v, 1)} at {clock(peak.h)}. Dashed lines mark eating starts.</span>}
      </div>
    </div>
  );
}
