import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, daysBetween, formatWithDay, type IsoDate } from '../../data/dates';
import { isClock, type Target } from '../../data/targets';
import { bestFourWeeks, dateText, lastLevel, levelOn, measureFor, pace, pathOf, type TargetData, type WeekBar } from '../../calc/targets';
import { markOf, numberText, valueOn } from '../../calc/targetMeasures';
import { shortDate } from '../../ui/format';
import { mean } from '../../calc/stats';

// The Targets charts: every day against the number you set, days met per week
// against the days you aim for, and the path through your steps. Each one is
// read by hovering or tapping, with the words under it.

export function useWidth(start = 320) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(start);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { box, w };
}

/** Which of `n` steps along the plot the pointer is over. */
const at = (e: PointerEvent, left: number, width: number, n: number) => {
  const r = (e.currentTarget as Element).getBoundingClientRect();
  return Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - left) / width) * (n - 1))));
};

/** Months along the bottom: where the first of each falls, spaced so they don't touch. */
function months(from: IsoDate, n: number, width: number): { i: number; label: string }[] {
  const out: { i: number; label: string }[] = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(from, i);
    if (d.slice(8) === '01') out.push({ i, label: shortDate(d).slice(2) + (d.slice(5, 7) === '01' ? ` ${d.slice(2, 4)}` : '') });
  }
  const every = Math.max(1, Math.ceil(out.length / Math.max(1, Math.floor(width / 48))));
  return out.filter((_, i) => i % every === 0);
}

const DAYS = 90;

/** Every day of the last three months against the number being set. */
export function DayDots({ x, t }: { x: TargetData; t: Target }) {
  const { box, w } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const m = measureFor(x, t);
  const from = addDays(x.today, -(DAYS - 1));
  const days = Array.from({ length: DAYS }, (_, i) => {
    const date = addDays(from, i);
    return { date, v: valueOn(x.model, t.measure, date), mark: markOf(x.model, m, t, date, x.today) };
  });
  const vs = days.map((d) => d.v).filter((v): v is number => v != null);
  if (vs.length < 3) return <p class="small muted" style={{ margin: 0 }}>There's hardly any history of this yet.</p>;
  if (m.yes) return null;
  const clock = isClock(m.key);
  const H = 130, L = clock ? 62 : 46;
  const goal = Number.isFinite(t.value) ? t.value : vs[0];
  const pad = (Math.max(...vs, goal) - Math.min(...vs, goal)) * 0.06 || 1;
  const lo = Math.min(...vs, goal) - pad, hi = Math.max(...vs, goal) + pad;
  const X = (i: number) => L + (i / (DAYS - 1)) * (w - L - 8);
  const Y = (v: number) => 8 + ((hi - v) / (hi - lo)) * (H - 34);
  const tick = (v: number) => (clock ? numberText(m, v) : v >= 10000 ? `${Math.round(v / 1000)}k` : v.toLocaleString('en-NZ', { maximumFractionDigits: v < 20 ? 1 : 0 }));
  const recent = mean(days.slice(-28).map((d) => d.v).filter((v): v is number => v != null));
  const best = t.kind === 'days' ? bestFourWeeks(x, t, addDays(x.today, -364)) : null;
  const usual = [
    recent != null ? `Usual lately: ${numberText(m, recent, m.dp)}.` : '',
    t.kind === 'days' ? (best ? `Your best 4 weeks in the last year: ${best.rate.toFixed(1)} a week, up to ${dateText(best.to)}.` : 'Not met on any day in the last year.') : '',
    'Filled dots met it.',
  ].filter(Boolean).join(' ');
  const h = hover == null ? null : days[hover];
  const WORD = { met: 'met', missed: 'not met', unsure: 'not sure, too little logged', none: '' };
  return (
    <div ref={box} class="tg-chart">
      <svg width={w} height={H} role="img" aria-label={`${m.label} on each of the last ${DAYS} days against ${numberText(m, goal)}`} onPointerMove={(e) => setHover(at(e as unknown as PointerEvent, L, w - L - 8, DAYS))} onPointerDown={(e) => setHover(at(e as unknown as PointerEvent, L, w - L - 8, DAYS))} onPointerLeave={() => setHover(null)}>
        {[Math.max(...vs), Math.min(...vs)].filter((v) => Math.abs(Y(v) - Y(goal)) > 15).map((v) => <text key={v} x={L - 6} y={Y(v) + 4} text-anchor="end">{tick(v)}</text>)}
        <text class="n" x={L - 6} y={Y(goal) + 4} text-anchor="end">{tick(goal)}</text>
        <line x1={L} x2={w} y1={Y(goal)} y2={Y(goal)} class="tg-goal" />
        {months(from, DAYS, w - L).map((k) => <text key={k.i} x={X(k.i)} y={H - 4} text-anchor="middle">{k.label}</text>)}
        {days.map((d, i) => d.v != null && <circle key={d.date} cx={X(i)} cy={Y(d.v)} r={i === hover ? 5 : 3} class={`tg-dot ${d.mark}`} />)}
      </svg>
      <p class="small muted" aria-live="polite">{h ? `${formatWithDay(h.date)}: ${h.v == null ? 'nothing recorded' : `${numberText(m, h.v, m.dp)}${WORD[h.mark] ? `, ${WORD[h.mark]}` : ''}`}` : usual}</p>
    </div>
  );
}

/** Days met in each week, against how many you aim for. */
export function WeekBars({ bars, night }: { bars: WeekBar[]; night?: boolean }) {
  const { box, w } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const H = 84, L = 18, b = (w - L) / bars.length;
  const Y = (v: number) => 4 + ((7 - v) / 7) * (H - 24);
  const now = [...bars].reverse().find((x) => x.need != null)?.need;
  const h = hover == null ? null : bars[hover];
  const pick = (e: PointerEvent) => setHover(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - L) / b))));
  return (
    <div ref={box} class="tg-chart">
      <svg width={w} height={H} role="img" aria-label={`Days met each week: ${bars.map((x) => x.met).join(', ')}`} onPointerMove={(e) => pick(e as unknown as PointerEvent)} onPointerDown={(e) => pick(e as unknown as PointerEvent)} onPointerLeave={() => setHover(null)}>
        {bars.map((x, i) => <rect key={x.from} x={L + i * b + 1} width={Math.max(1, b - 2)} y={Math.min(Y(x.met), H - 22)} height={Math.max(2, H - 20 - Y(x.met))} rx="2" class={`tg-bar${i === hover ? ' on' : ''}${!x.known ? ' none' : ''}${x.before ? ' before' : ''}`} />)}
        {bars.map((x, i) => i > 0 && Number(x.from.slice(8)) <= 7 && <text key={x.from} x={L + i * b} y={H - 4}>{shortDate(x.from).replace(/^\d+ /, '')}</text>)}
        {bars.map((x, i) => x.need != null && <line key={x.from} x1={L + i * b} x2={L + (i + 1) * b} y1={Y(x.need)} y2={Y(x.need)} class="tg-goal" />)}
        {now != null && <text class="n" x={10} y={Y(now) + 4} text-anchor="end">{now}</text>}
      </svg>
      {h && <p class="small muted" aria-live="polite">Week from {shortDate(h.from)}: {h.known ? `${h.met} of ${h.known} ${night ? 'nights' : 'days'}${h.need != null ? `, aim ${h.need}` : ''}` : 'nothing recorded'}</p>}
    </div>
  );
}

/** The 7-day average so far, the path through your steps, and where the last 4 weeks' pace would go. */
export function PathChart({ x, targets, measure }: { x: TargetData; targets: Target[]; measure: string }) {
  const { box, w } = useWidth(340);
  const [hover, setHover] = useState<number | null>(null);
  const path = pathOf(x, targets, measure);
  if (path.length < 2) return null;
  const m = measureFor(x, { measure });
  const from = addDays(path[0].date < x.today ? path[0].date : x.today, -60);
  const end = path[path.length - 1].date;
  const n = daysBetween(from, end) + 1;
  const past = Array.from({ length: Math.min(n, daysBetween(from, x.today) + 1) }, (_, i) => levelOn(x, measure, addDays(from, i)));
  const now = lastLevel(x, measure, x.today);
  const p = pace(x, measure);
  const ahead = Math.min(56, daysBetween(x.today, end));
  const will = now != null && p != null && ahead > 7 ? now + (p * ahead) / 7 : null;
  const all = [...past.filter((v): v is number => v != null), ...path.map((q) => q.value), ...(will != null ? [will] : [])];
  const pad = (Math.max(...all) - Math.min(...all)) * 0.06 || 1;
  const lo = Math.min(...all) - pad, hi = Math.max(...all) + pad;
  const H = 260, L = 38, R = 12;
  const X = (i: number) => L + (i / Math.max(1, n - 1)) * (w - L - R);
  const Y = (v: number) => 10 + ((hi - v) / (hi - lo)) * (H - 34);
  const xOf = (d: IsoDate) => X(daysBetween(from, d));
  const step = [1, 2, 5, 10, 20, 50, 100].find((s) => (hi - lo) / s <= 6) ?? 200;
  const ticks = Array.from({ length: 12 }, (_, i) => Math.ceil(lo / step) * step + i * step).filter((v) => v <= hi);
  let line = '', pen = false;
  past.forEach((v, i) => { if (v == null) { pen = false; return; } line += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
  const planAt = (d: IsoDate) => {
    for (let i = 1; i < path.length; i++) if (d >= path[0].date && d <= path[i].date) { const a = path[i - 1], b = path[i]; return a.value + ((b.value - a.value) * daysBetween(a.date, d)) / Math.max(1, daysBetween(a.date, b.date)); }
    return null;
  };
  const date = hover == null ? null : addDays(from, hover);
  const plan = date ? planAt(date) : null;
  const was = hover != null && hover < past.length ? past[hover] : null;
  const say = date ? [`${dateText(date)}:`, was != null ? `average ${numberText(m, was, m.dp)}` : '', plan != null ? `${was != null ? ', ' : ''}path ${numberText(m, plan, m.dp)}` : '', was == null && plan == null ? 'nothing recorded' : ''].join(' ').replace(' ,', ',') : 'Tap the chart to read a day.';
  const pick = (e: PointerEvent) => setHover(at(e, L, w - L - R, n));
  return (
    <div ref={box} class="tg-chart">
      <svg width={w} height={H} role="img" aria-label={`${m.label} and the path to ${path.slice(1).map((q) => `${numberText(m, q.value)} by ${dateText(q.date)}`).join(', ')}`} onPointerMove={(e) => pick(e as unknown as PointerEvent)} onPointerDown={(e) => pick(e as unknown as PointerEvent)} onPointerLeave={() => setHover(null)}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={w} y1={Y(v)} y2={Y(v)} class="tg-grid" /><text x={L - 6} y={Y(v) + 4} text-anchor="end">{v}</text></g>)}
        {months(from, n, w - L).map((k) => <text key={k.i} x={X(k.i)} y={H - 4} text-anchor="middle">{k.label}</text>)}
        <polyline class="tg-goal" points={path.map((q) => `${xOf(q.date)},${Y(q.value)}`).join(' ')} />
        {will != null && <line class="tg-pace" x1={xOf(x.today)} y1={Y(now!)} x2={xOf(addDays(x.today, ahead))} y2={Y(will)} />}
        <path class="tg-line" d={line} />
        {path.slice(1).map((q) => <circle key={q.date} cx={xOf(q.date)} cy={Y(q.value)} r="5" class="tg-step" />)}
        {date && <line x1={X(hover!)} x2={X(hover!)} y1={8} y2={H - 22} class="tg-cross" />}
        {was != null && <circle cx={X(hover!)} cy={Y(was)} r="4" class="tg-dot met" />}
      </svg>
      <p class="small muted" aria-live="polite">{say}</p>
      <div class="tg-key small muted">
        <span><i />7-day average</span><span><i class="g" />Path to your steps</span>{will != null && <span><i class="r" />If the last 4 weeks went on</span>}
      </div>
    </div>
  );
}
