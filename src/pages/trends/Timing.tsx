import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { todayIso } from '../../data/dates';
import { nowSerial } from '../../data/fasts';
import { regularity, timingRows, type TimingRow } from '../../calc/timing';
import { Tile } from '../../ui/Tile';
import { shortDate } from '../../ui/format';
import { Card } from './common';

// Sleep and eating timing, many days stacked: one row per day from noon to
// noon, newest at the top. Sits on the Sleep and Fasting topics.

const SPANS = [{ id: '3W', days: 21 }, { id: '6W', days: 42 }, { id: '3M', days: 91 }];
const clock = (minAfterNoon: number) => {
  const m = Math.round((minAfterNoon + 720) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);

export function Rows({ rows }: { rows: TimingRow[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  const [tip, setTip] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const LEFT = 46;
  const right = 8;
  const rh = rows.length > 45 ? 6 : rows.length > 25 ? 9 : 13;
  const H = rows.length * rh + 22;
  const x = (h: number) => LEFT + (h / 24) * (W - LEFT - right);
  const every = rows.length > 45 ? 14 : 7;
  const hm = (h: number) => clock(h * 60);
  return (
    <div ref={box}>
      <svg class="chart timing" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sleep and eating times, one row per day">
        {[0, 6, 12, 18, 24].map((h) => (
          <g key={h}>
            <line class={`grid xgrid${h === 12 ? ' midnight' : ''}`} x1={x(h)} x2={x(h)} y1={0} y2={H - 18} />
            <text x={x(h)} y={H - 4} text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{['12:00', '18:00', '00:00', '06:00', '12:00'][h / 6]}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = i * rh;
          return (
            <g key={r.date}>
              {i % every === 0 && <text x={0} y={y + rh - 1}>{i === 0 ? 'today' : shortDate(r.date)}</text>}
              {r.bars.map((b, j) => (
                <rect key={j} class={`tbar ${b.kind}`} x={x(b.a)} y={y + (b.kind === 'eat' ? rh * 0.3 : b.kind === 'bed' ? rh * 0.2 : rh * 0.1)} width={Math.max(1.5, x(b.b) - x(b.a))} height={b.kind === 'eat' ? rh * 0.4 : b.kind === 'bed' ? rh * 0.6 : rh * 0.8} rx={1}
                  onPointerEnter={() => setTip(`${shortDate(r.date)}: ${b.kind === 'eat' ? 'eating' : b.kind === 'sleep' ? 'asleep' : 'in bed'} ${hm(b.a)}–${hm(b.b)}`)}
                  onPointerDown={() => setTip(`${shortDate(r.date)}: ${b.kind === 'eat' ? 'eating' : b.kind === 'sleep' ? 'asleep' : 'in bed'} ${hm(b.a)}–${hm(b.b)}`)} />
              ))}
              {r.walks.map((w, j) => <rect key={`w${j}`} class="tbar walk" x={x(w.a)} y={y + rh * 0.35} width={Math.max(2, x(w.b) - x(w.a))} height={rh * 0.3} />)}
            </g>
          );
        })}
      </svg>
      <div class="chart-tip small">{tip ?? 'Each row is noon to noon, so a night sits whole in the middle. Tap a bar for its times.'}</div>
      <div class="legend">
        <span><i class="tkey sleep" />Asleep</span><span><i class="tkey bed" />In bed, awake</span><span><i class="tkey eat" />Eating window</span><span><i class="tkey walk" />Walk</span>
      </div>
    </div>
  );
}

export function TimingCard() {
  const { model } = useApp();
  const [span, setSpan] = useState('3W');
  if (!model) return null;
  const today = todayIso();
  const days = SPANS.find((s) => s.id === span)?.days ?? 21;
  const rows = timingRows(model.fasts, model.nights, model.oura.workouts, today, days, nowSerial(), model.settings.fastGoalHours);
  if (!rows.some((r) => r.bars.length)) return null;
  const reg = regularity(model.nights, today, 28);
  return (
    <Card
      title="Timing, day by day"
      right={<div class="seg" role="group" aria-label="How far back">{SPANS.map((s) => <button key={s.id} aria-pressed={span === s.id ? 'true' : 'false'} onClick={() => setSpan(s.id)}>{s.id}</button>)}</div>}
      note="Regularity uses the last 28 nights. The middle of the night is halfway between bed and up. Weekend nights are Friday and Saturday."
    >
      {reg.shiftMin != null && (
        <div class="tiles" style={{ marginBottom: '10px' }}>
          <Tile label="Middle of the night" value={clock(reg.midMin!)} sub={`usual, ${reg.nights} nights`} />
          <Tile label="Night to night" value={mins(reg.shiftMin)} sub="typical shift" subClass={reg.shiftMin <= 30 ? 'good' : reg.shiftMin >= 60 ? 'bad' : ''} />
          <Tile label="Weekend shift" value={reg.jetLagMin == null ? '–' : `${reg.jetLagMin >= 0 ? '+' : '−'}${mins(Math.abs(reg.jetLagMin))}`} sub={reg.jetLagMin == null ? 'needs more weekends' : reg.jetLagMin >= 0 ? 'later at weekends' : 'earlier at weekends'} subClass={reg.jetLagMin != null && Math.abs(reg.jetLagMin) >= 60 ? 'bad' : ''} />
        </div>
      )}
      <Rows rows={rows} />
    </Card>
  );
}
