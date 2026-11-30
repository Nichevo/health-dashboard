import { useEffect, useRef, useState } from 'preact/hooks';
import type { OuraDay } from '../../data/oura';
import type { IsoDate } from '../../data/dates';
import { sleepDebt } from '../../calc/sleepDebt';
import { fmt, shortDate } from '../../ui/format';
import { Card } from './common';

// Sleep debt on the Sleep topic: the last 14 nights as bars against your need.

const hm = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export function SleepDebtCard({ days, today }: { days: OuraDay[]; today: IsoDate }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  const [tip, setTip] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const d = sleepDebt(days, today);
  if (d.counted < 7) return null;
  const H = 150, L = 30, R = 8, T = 10, B = 20;
  const top = Math.max(d.need.hours + 1.5, ...d.nights.map((n) => n.hours ?? 0)) ;
  const lo = 3;
  const y = (h: number) => T + (1 - (Math.max(lo, h) - lo) / (top - lo)) * (H - T - B);
  const bw = (W - L - R) / d.nights.length;
  const needText = d.need.from === 'default' ? 'a standard 7.5 h (not enough history to find yours)' : `${hm(d.need.hours)}, what you slept in your ${d.need.weeks} best-rested weeks (by ${d.need.from}) of the last 6 months`;
  const tone = d.debt >= 5 ? 'bad' : d.debt >= 2.5 ? 'warn-ink' : 'good';
  return (
    <Card title="Sleep debt" note={`Your need: ${needText}. Short nights add to the debt, longer ones pay it back; it can't go below zero.`}>
      <div class="between" style={{ alignItems: 'baseline', marginBottom: '6px' }}>
        <div><span class={`big-num ${tone}`}>{d.debt < 0.25 ? 'None' : hm(d.debt)}</span> <span class="small muted">{d.debt < 0.25 ? 'owed over the last 14 nights' : 'behind over the last 14 nights'}</span></div>
        <span class="small muted">need {hm(d.need.hours)}</span>
      </div>
      <div ref={box}>
        <svg class="chart debt" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Last 14 nights against your sleep need">
          {[4, 6, 8].filter((h) => h < top).map((h) => <g key={h}><line class="grid" x1={L} x2={W - R} y1={y(h)} y2={y(h)} /><text x={L - 4} y={y(h) + 4} text-anchor="end">{h}</text></g>)}
          {d.nights.map((n, i) => {
            const label = `${shortDate(n.date)}: ${n.hours == null ? 'no data' : `${hm(n.hours)} asleep`}`;
            return (
              <g key={n.date} onPointerEnter={() => setTip(label)} onPointerDown={() => setTip(label)}>
                <rect x={L + i * bw} y={T} width={bw} height={H - T - B} fill="transparent" />
                {n.hours != null && <rect class={`debt-bar ${n.hours < d.need.hours - 0.25 ? 'short' : 'ok'}`} x={L + i * bw + bw * 0.18} width={bw * 0.64} y={y(n.hours)} height={H - B - y(n.hours)} rx={2} />}
                {(i === 0 || i === d.nights.length - 1 || i === 7) && <text x={L + i * bw + bw / 2} y={H - 4} text-anchor="middle">{i === d.nights.length - 1 ? 'last' : shortDate(n.date)}</text>}
              </g>
            );
          })}
          <line class="need-line" x1={L} x2={W - R} y1={y(d.need.hours)} y2={y(d.need.hours)} />
        </svg>
      </div>
      <div class="chart-tip small">{tip ?? `Dark bars fell short of your need. Dashed line: ${fmt(d.need.hours, 2)} h.`}</div>
    </Card>
  );
}
