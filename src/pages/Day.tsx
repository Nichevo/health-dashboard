import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { isIsoDate, todayIso, type IsoDate } from '../data/dates';
import { nowSerial } from '../data/fasts';
import { dayView, nearDays, type Lane } from '../calc/dayView';
import { WhereChip } from '../ui/Tile';
import { dayDate } from '../ui/format';
import { MonthPicker } from '../ui/MonthPicker';
import { DayGlucose } from './DayGlucose';
import { DayWhy } from './DayWhy';

// One day, everything: #/day/<date>. Opened from "Open this day" under any
// chart, from Track's date, and from the arrows here. Reading only: changes
// still happen in Track.

const LANE_H = 30;
const LEFT = 92;

export function Timeline({ lanes, isToday }: { lanes: Lane[]; isToday: boolean }) {
  const [tip, setTip] = useState<string | null>(null);
  // Draw at the real pixel width so text stays the same size on every screen.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const right = 10;
  const x = (h: number) => LEFT + (h / 24) * (W - LEFT - right);
  const H = lanes.length * LANE_H + 26;
  const nowH = isToday ? new Date().getHours() + new Date().getMinutes() / 60 : null;
  return (
    <div ref={box}>
      <svg class="chart day-strip" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The day on a 24-hour strip">
        {[0, 6, 12, 18, 24].map((h) => (
          <g key={h}>
            <line class="grid xgrid" x1={x(h)} x2={x(h)} y1={4} y2={H - 20} />
            <text x={x(h)} y={H - 6} text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{`${String(h % 24).padStart(2, '0')}:00`}</text>
          </g>
        ))}
        {nowH != null && <line class="now-line" x1={x(nowH)} x2={x(nowH)} y1={4} y2={H - 20} />}
        {lanes.map((l, i) => {
          const y = 6 + i * LANE_H;
          const mid = y + LANE_H / 2 - 3;
          return (
            <g key={l.key}>
              <text class="lane-label" x={LEFT - 8} y={mid + 4} text-anchor="end">{l.label}</text>
              <line class="lane-line" x1={LEFT} x2={W - right} y1={mid} y2={mid} />
              {l.bars.map((b, j) => (
                <rect key={j} class={`lane-bar ${l.key} ${b.kind}`} x={x(b.a)} y={mid - (b.kind === 'fast' || b.kind === 'bed' ? 4 : 7)} width={Math.max(3, x(b.b) - x(b.a))} height={b.kind === 'fast' || b.kind === 'bed' ? 8 : 14} rx={3} onPointerDown={() => setTip(b.label)} onPointerEnter={() => setTip(b.label)}>
                  <title>{b.label}</title>
                </rect>
              ))}
              {l.marks.map((m, j) => (
                <circle key={j} class={`lane-mark ${l.key} ${m.kind}`} cx={x(m.h)} cy={mid} r={5} onPointerDown={() => setTip(m.label)} onPointerEnter={() => setTip(m.label)}>
                  <title>{m.label}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div class="chart-tip small">{tip ?? 'Tap a bar or dot for the time.'}</div>
    </div>
  );
}

export function DayPage({ date: raw }: { date?: string }) {
  const { model } = useApp();
  const today = todayIso();
  const date: IsoDate = raw && isIsoDate(raw) ? raw : today;
  const v = useMemo(() => (model ? dayView(model, date, nowSerial()) : null), [model, date]);
  const { prev, next } = nearDays(date);
  const untimed = v ? v.lanes.filter((l) => l.untimed.length) : [];
  const [picking, setPicking] = useState(false);
  const has = (d: IsoDate) => !!model && (model.byDate.has(d) || model.oura.byDate.has(d) || model.checkins.some((c) => c.date === d));

  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <div class="between" style={{ flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0 }}>{dayDate(date)}{date === today ? ' · today' : ''}</h1>
        <div class="seg" role="group" aria-label="Day">
          <button class="seg-link" aria-expanded={picking ? 'true' : 'false'} onClick={() => setPicking(!picking)}>Pick a day</button>
          <a class="seg-link" href={`#/day/${prev}`} aria-label="Day before">‹</a>
          {date !== today && <a class="seg-link" href={`#/day/${today}`}>Today</a>}
          {next <= today ? <a class="seg-link" href={`#/day/${next}`} aria-label="Day after">›</a> : <span class="seg-link off" aria-hidden="true">›</span>}
        </div>
      </div>
      {picking && (
        <div class="card">
          <MonthPicker key={date} value={date} today={today} has={has} onPick={(d) => { setPicking(false); location.hash = `#/day/${d}`; }} />
        </div>
      )}
      {!model && <div class="card muted">Your data hasn't loaded yet.</div>}
      {v && (
        <>
          {(v.event || (v.checkin?.tags.length ?? 0) > 0) && (
            <div class="chips">
              {v.event && <span class="status-pill warn">{v.event}</span>}
              {v.checkin?.tags.map((t) => <span key={t} class="status-pill">{t}</span>)}
            </div>
          )}
          {!v.hasData && <div class="card muted">Nothing recorded for this day.</div>}

          <div class="card">
            <div class="card-title"><h2>The day</h2><a class="small" href={`#/today/${date}`}>Fill in or change ›</a></div>
            <Timeline lanes={v.lanes} isToday={date === today} />
            {untimed.length > 0 && (
              <div class="small" style={{ marginTop: '8px' }}>
                <span class="muted">No time saved: </span>
                {untimed.map((l) => <span key={l.key}><b>{l.label}</b> {l.untimed.join(', ')}. </span>)}
              </div>
            )}
            <div class="small muted" style={{ marginTop: '6px' }}>Dark blue asleep, light blue in bed. Dark orange the eating window, light orange fasting.</div>
          </div>

          <DayGlucose date={date} eats={(v.lanes.find((l) => l.key === 'eat')?.bars ?? []).filter((b) => b.kind === 'eat' && b.a > 0.05).map((b) => b.a)} />

          <DayWhy date={date} rows={v.groups.flatMap((g) => g.rows)} />

          <div class="day-groups">
            {v.groups.map((g) => (
              <div key={g.title} class="card">
                <div class="card-title"><h2>{g.title}</h2></div>
                <table class="data day-nums"><tbody>
                  {g.rows.map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td class="num"><b>{r.text}</b>{r.where && <WhereChip where={r.where} better={r.better} lo={r.usual?.lo} hi={r.usual?.hi} format={(n) => (Math.abs(n) < 20 ? n.toFixed(1) : n.toFixed(0))} />}</td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            ))}
            {v.checkin && (
              <div class="card">
                <div class="card-title"><h2>Check-in</h2></div>
                <table class="data day-nums"><tbody>
                  {v.checkin.answers.map((a) => <tr key={a.label}><td>{a.label}</td><td class="num"><b>{a.text}</b></td></tr>)}
                </tbody></table>
                {v.checkin.note && <div class="small" style={{ marginTop: '6px' }}>{v.checkin.note}</div>}
              </div>
            )}
          </div>
          <div class="small muted">Usual, low or high compares with the 60 days before this one, for sleep and heart signals only.</div>
        </>
      )}
    </div>
  );
}
