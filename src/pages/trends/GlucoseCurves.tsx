import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { loadReadings, type ReadingDay } from '../../data/glucoseReadings';
import { afterFastBreaks, agp, timeInRange, variability, type AgpPoint, type FastBreak } from '../../calc/agp';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate } from '../../ui/format';
import { Card } from './common';

// The 5-minute CGM readings: your typical day (AGP), time in range, how
// steady it is, and the hours after breaking each fast. The readings tab is
// only read here, and kept on the device for 6 hours.

function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [box, W] as const;
}

export function AgpChart({ pts }: { pts: AgpPoint[] }) {
  const [box, W] = useWidth();
  const [hover, setHover] = useState<AgpPoint | null>(null);
  const H = 210, L = 30, R = 8, T = 8, B = 20;
  const top = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.p95)) + 0.5));
  const lo = Math.min(3, Math.floor(Math.min(...pts.map((p) => p.p5))));
  const x = (h: number) => L + (h / 24) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (top - lo)) * (H - T - B);
  const area = (a: keyof AgpPoint, b: keyof AgpPoint) => `M${pts.map((p) => `${x(p.h).toFixed(1)},${y(p[a]).toFixed(1)}`).join('L')}L${[...pts].reverse().map((p) => `${x(p.h).toFixed(1)},${y(p[b]).toFixed(1)}`).join('L')}Z`;
  const line = `M${pts.map((p) => `${x(p.h).toFixed(1)},${y(p.p50).toFixed(1)}`).join('L')}`;
  const pick = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const h = (((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * 24;
    setHover(pts.reduce((a, b) => (Math.abs(b.h - h) < Math.abs(a.h - h) ? b : a)));
  };
  const clock = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  const show = hover ?? null;
  return (
    <div ref={box}>
      <svg class="chart agp" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Typical day: glucose by time of day" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
        <rect class="agp-range" x={L} y={y(7.8)} width={W - L - R} height={y(3.9) - y(7.8)} />
        {[3.9, 7.8, 10].filter((v) => v <= top).map((v) => <g key={v}><line class="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 4} y={y(v) + 4} text-anchor="end">{v}</text></g>)}
        {[0, 6, 12, 18, 24].map((h) => <text key={h} x={x(h)} y={H - 4} text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{`${String(h % 24).padStart(2, '0')}:00`}</text>)}
        <path class="agp-outer" d={area('p95', 'p5')} />
        <path class="agp-inner" d={area('p75', 'p25')} />
        <path class="agp-mid" d={line} />
        {show && <line class="cursor" x1={x(show.h)} x2={x(show.h)} y1={T} y2={H - B} />}
      </svg>
      <div class="chart-tip">
        {show ? <span><b>{clock(show.h)}</b> · middle {fmt(show.p50, 1)} · most days {fmt(show.p25, 1)}–{fmt(show.p75, 1)} · nearly all {fmt(show.p5, 1)}–{fmt(show.p95, 1)} mmol/L</span> : <span class="muted">Tap the chart to read a time of day.</span>}
      </div>
      <div class="legend"><span><i class="agpk mid" />Middle day</span><span><i class="agpk inner" />Half of days</span><span><i class="agpk outer" />9 in 10 days</span><span><i class="agpk range" />Target 3.9–7.8</span></div>
    </div>
  );
}

export function TirBar({ label, days }: { label: string; days: ReadingDay[] }) {
  const t = timeInRange(days);
  const parts = [
    { k: 'vlow', v: t.veryLow, name: 'under 3.0' }, { k: 'low', v: t.low, name: '3.0–3.9' }, { k: 'in', v: t.inRange, name: '3.9–7.8' },
    { k: 'high', v: t.high, name: '7.8–10' }, { k: 'vhigh', v: t.veryHigh, name: 'over 10' },
  ];
  return (
    <div class="tir">
      <div class="between small"><b>{label}</b><span>{fmt(t.inRange, 0, '%')} in range</span></div>
      <div class="tir-bar" role="img" aria-label={parts.map((p) => `${p.name}: ${fmt(p.v, 0, '%')}`).join(', ')}>
        {parts.filter((p) => p.v > 0).map((p) => <span key={p.k} class={`tir-${p.k}`} style={{ width: `${p.v}%` }} title={`${p.name}: ${fmt(p.v, 1, '%')}`} />)}
      </div>
      <div class="small muted">{parts.filter((p) => p.k !== 'in' && p.v >= 0.5).map((p) => `${p.name} ${fmt(p.v, 0, '%')}`).join(' · ') || 'Everything in range.'}</div>
    </div>
  );
}

export function FastBreakChart({ breaks }: { breaks: FastBreak[] }) {
  const [box, W] = useWidth();
  const [pick, setPick] = useState<FastBreak | null>(null);
  const H = 180, L = 30, R = 8, T = 8, B = 20;
  const rises = breaks.flatMap((b) => b.points.map((p) => p.v - b.start));
  const hi = Math.max(2, Math.ceil(Math.max(...rises)));
  const lo = Math.min(-1, Math.floor(Math.min(...rises)));
  const x = (m: number) => L + (m / 180) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  return (
    <div ref={box}>
      <svg class="chart agp" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Glucose rise after breaking each fast">
        {[lo, 0, 2, hi].filter((v, i, a) => a.indexOf(v) === i).map((v) => <g key={v}><line class={v === 0 ? 'grid zero' : 'grid'} x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 4} y={y(v) + 4} text-anchor="end">{v > 0 ? `+${v}` : v}</text></g>)}
        {[0, 60, 120, 180].map((m) => <text key={m} x={x(m)} y={H - 4} text-anchor={m === 0 ? 'start' : m === 180 ? 'end' : 'middle'}>{m === 0 ? 'first bite' : `${m / 60} h`}</text>)}
        {breaks.map((b) => (
          <path key={b.date + b.at} class={`fb-line${pick === b ? ' picked' : ''}${b.rise >= 2 ? ' big' : ''}`} d={`M${b.points.map((p) => `${x(p.min).toFixed(1)},${y(p.v - b.start).toFixed(1)}`).join('L')}`}
            onPointerDown={() => setPick(b)} onPointerEnter={() => setPick(b)} />
        ))}
      </svg>
      <div class="chart-tip">
        {pick ? <span><b>{shortDate(pick.date)} {pick.at}</b> · from {fmt(pick.start, 1)} up {fmt(pick.rise, 1)} to {fmt(pick.peak, 1)} mmol/L<a class="open-day" href={`#/day/${pick.date}`}>Open this day ›</a></span> : <span class="muted">Tap a line to see which day. Orange lines rose 2 or more.</span>}
      </div>
    </div>
  );
}

export function GlucoseCurves() {
  const { model, config } = useApp();
  const [days, setDays] = useState<ReadingDay[] | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [sensor, setSensor] = useState<string>('');
  const sheetId = config.healthSheetId;
  const tabName = model?.settings.tabs.glucoseReadings ?? 'Glucose readings';
  useEffect(() => {
    if (!sheetId) return;
    let live = true;
    loadReadings(sheetId, tabName).then((d) => live && setDays(d), (e) => live && setErr((e as Error).message));
    return () => { live = false; };
  }, [sheetId, tabName]);
  const sensors = useMemo(() => [...new Set((days ?? []).map((d) => d.sensor))], [days]);
  const chosen = useMemo(() => (days ?? []).filter((d) => !sensor || d.sensor === sensor), [days, sensor]);
  // Whole days only for the profile and figures; part days skew the time of day.
  const whole = useMemo(() => chosen.filter((d) => d.values.filter((v) => v != null).length >= 260), [chosen]);
  const pts = useMemo(() => agp(whole), [whole]);
  const vr = useMemo(() => variability(whole), [whole]);
  const breaks = useMemo(() => (model ? afterFastBreaks(chosen, model.fasts) : []), [chosen, model]);

  if (err) return <div class="card muted small">Couldn't read the {tabName} tab: {err}</div>;
  if (days === undefined) return <div class="card muted small">Loading your 5-minute readings…</div>;
  if (days === null || !days.length) return null;
  const sensorName = (s: string) => (s ? `Sensor ${s}` : 'All');
  return (
    <>
      <Card
        title="Your typical day"
        right={sensors.length > 1 ? <div class="seg" role="group" aria-label="Sensor">{['', ...sensors].map((s) => <button key={s || 'all'} aria-pressed={sensor === s ? 'true' : 'false'} onClick={() => setSensor(s)}>{s ? `Sensor ${s}` : 'All'}</button>)}</div> : undefined}
        note={`${whole.length} whole days of 5-minute readings${sensor ? ` from ${sensorName(sensor).toLowerCase()}` : ''}, folded onto one day. Overnight is the part a daily average hides.`}
      >
        {pts.length > 20 ? <AgpChart pts={pts} /> : <div class="small muted">Not enough whole days yet.</div>}
      </Card>

      <div class="tiles wide">
        <Tile label="Average" value={fmt(vr.mean, 1, 'mmol/L')} sub={`${sensorName(sensor)}, whole days`} />
        <Tile label="Steadiness (CV)" value={fmt(vr.cv, 0, '%')} sub={vr.cv == null ? '' : vr.cv <= 20 ? 'very steady (under 20%)' : vr.cv < 36 ? 'steady (under 36%)' : 'swings a lot'} subClass={vr.cv != null && vr.cv < 36 ? 'good' : 'bad'} />
        <Tile label="Estimated HbA1c (GMI)" value={fmt(vr.gmi, 1, '%')} sub="from the average, not a lab test" />
      </div>

      <Card title="Time in range" note="Share of all 5-minute readings. The usual aim is over 70% in 3.9–7.8 (for people without diabetes, most days sit well above 90%).">
        <div class="stack">
          {(sensors.length > 1 && !sensor ? sensors : [sensor]).map((s) => <TirBar key={s || 'all'} label={sensorName(s)} days={chosen.filter((d) => !s || d.sensor === s)} />)}
        </div>
      </Card>

      {breaks.length >= 2 && (
        <Card title="After breaking a fast" note={`${breaks.length} fasts broken on sensor days, each from its first bite (taken from your Fasts tab), as the rise from where it started. A rise under 2 is gentle.`}>
          <FastBreakChart breaks={breaks} />
        </Card>
      )}
    </>
  );
}
