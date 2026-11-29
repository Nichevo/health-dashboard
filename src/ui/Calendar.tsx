import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, isoToSerial, serialToIso, weekStart, type IsoDate } from '../data/dates';
import { DAILY_NORMAL, normalBand, where, type XY } from '../calc/normal';
import { dayDate } from './format';

// A calendar heatmap: one square per day, weeks as columns (Monday at the
// top), as many weeks as fit the width (up to a year). Body signals are
// coloured against your normal; habits with a target by whether you hit it.
// Tap a square to read it and open that day.

export type CalMode =
  | { kind: 'normal'; better: 'high' | 'low' }
  | { kind: 'target'; target: number };

type Cls = 'none' | 'future' | 'worse' | 'usual-lo' | 'usual-hi' | 'better' | 'hit' | 'part' | 'miss' | 'early';

const LABEL: Record<Cls, string> = {
  none: 'No data', future: '', worse: 'Worse than usual', 'usual-lo': 'Usual, lower', 'usual-hi': 'Usual, higher',
  better: 'Better than usual', hit: 'Hit the target', part: 'Half way or more', miss: 'Under half', early: 'Not enough history yet',
};

export function classify(values: Map<IsoDate, number>, dates: IsoDate[], mode: CalMode, today: IsoDate): Map<IsoDate, Cls> {
  const out = new Map<IsoDate, Cls>();
  let band = new Map<number, { lo: number; hi: number }>();
  if (mode.kind === 'normal') {
    const hist: XY[] = [...values.entries()].map(([d, y]) => ({ x: isoToSerial(d), y }));
    band = new Map(normalBand(hist, DAILY_NORMAL, dates.filter((d) => values.has(d)).map(isoToSerial)).map((b) => [b.x, b]));
  }
  for (const d of dates) {
    const v = values.get(d);
    if (d > today) out.set(d, 'future');
    else if (v == null) out.set(d, 'none');
    else if (mode.kind === 'target') out.set(d, v >= mode.target ? 'hit' : v >= mode.target / 2 ? 'part' : 'miss');
    else {
      const b = band.get(isoToSerial(d));
      if (!b) out.set(d, 'early');
      else {
        const w = where(v, b);
        out.set(d, w === 'usual' ? (v >= (b.lo + b.hi) / 2 ? 'usual-hi' : 'usual-lo') : w === mode.better ? 'better' : 'worse');
      }
    }
  }
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ROWS = ['M', '', 'W', '', 'F', '', 'S'];

export function Calendar({ values, mode, today, format = (n) => n.toFixed(0), unit = '', label }: {
  values: Map<IsoDate, number>;
  mode: CalMode;
  today: IsoDate;
  format?: (n: number) => string;
  unit?: string;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  const [picked, setPicked] = useState<IsoDate | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const LEFT = 16;
  const TOP = 14;
  const gap = 2;
  const minCell = 11;
  const weeks = Math.max(8, Math.min(53, Math.floor((W - LEFT) / (minCell + gap))));
  const cell = Math.min(16, Math.floor((W - LEFT) / weeks) - gap);
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  const dates = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
  const cls = classify(values, dates, mode, today);
  const H = TOP + 7 * (cell + gap) + 2;

  const months: { x: number; text: string }[] = [];
  for (let w = 0; w < weeks; w++) {
    const d = addDays(first, w * 7);
    const prev = addDays(d, -7);
    if (w === 0 ? Number(d.slice(8)) <= 7 : d.slice(5, 7) !== prev.slice(5, 7)) {
      const m = Number(d.slice(5, 7)) - 1;
      months.push({ x: LEFT + w * (cell + gap), text: m === 0 ? d.slice(0, 4) : MONTHS[m] });
    }
  }

  const shown = picked ?? [...dates].reverse().find((d) => values.has(d) && d <= today) ?? null;
  const v = shown ? values.get(shown) : undefined;
  const legend: Cls[] = mode.kind === 'target' ? ['hit', 'part', 'miss', 'none'] : ['better', 'usual-hi', 'usual-lo', 'worse', 'none'];

  return (
    <div ref={box}>
      <svg class="chart calendar" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {months.filter((m, i) => i === 0 || m.x - months[i - 1].x > 24).map((m) => <text key={m.x} x={m.x} y={9}>{m.text}</text>)}
        {ROWS.map((r, i) => (r ? <text key={i} x={0} y={TOP + i * (cell + gap) + cell - 2}>{r}</text> : null))}
        {dates.map((d, i) => {
          const c = cls.get(d)!;
          if (c === 'future') return null;
          const col = Math.floor(i / 7);
          const row = i % 7;
          return (
            <rect
              key={d}
              class={`cal ${c}${d === shown ? ' picked' : ''}`}
              x={LEFT + col * (cell + gap)}
              y={TOP + row * (cell + gap)}
              width={cell}
              height={cell}
              rx={2}
              onPointerDown={() => setPicked(d)}
              onPointerEnter={() => setPicked(d)}
            >
              <title>{dayDate(d)}</title>
            </rect>
          );
        })}
      </svg>
      <div class="chart-tip">
        {shown && (
          <span>
            <b>{dayDate(shown)}</b> · {v != null ? `${format(v)}${unit ? ` ${unit}` : ''}` : 'no data'}
            {v != null && <span class="muted"> · {LABEL[cls.get(shown)!]}</span>}
            <a class="open-day" href={`#/day/${shown}`}>Open this day ›</a>
          </span>
        )}
      </div>
      <div class="legend">
        {legend.map((c) => <span key={c}><i class={`cal-key ${c}`} />{c === 'hit' && mode.kind === 'target' ? `${format(mode.target)}${unit ? ` ${unit}` : ''} or more` : LABEL[c]}</span>)}
      </div>
    </div>
  );
}

/** Chart or Calendar for one card, remembered on this device per card. */
export function useCalendarView(id: string): [boolean, (on: boolean) => void] {
  const key = `hd.view.${id}`;
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem(key) === 'calendar'; } catch { return false; }
  });
  const set = (v: boolean) => {
    setOn(v);
    try { localStorage.setItem(key, v ? 'calendar' : 'chart'); } catch { /* fine: lasts for this visit */ }
  };
  return [on, set];
}

export function ViewSwitch({ calendar, set }: { calendar: boolean; set: (on: boolean) => void }) {
  return (
    <div class="seg" role="group" aria-label="View">
      <button aria-pressed={calendar ? 'false' : 'true'} onClick={() => set(false)}>Chart</button>
      <button aria-pressed={calendar ? 'true' : 'false'} onClick={() => set(true)}>Calendar</button>
    </div>
  );
}

export const serialMap = (pts: XY[]) => new Map(pts.map((p) => [serialToIso(p.x), p.y]));
