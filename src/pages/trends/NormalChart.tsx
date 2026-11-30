import type { Band } from '../../ui/LineChart';
import type { Pin } from '../../calc/pins';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { DAILY_NORMAL, WEEKLY_NORMAL, normalBand, weeklyMeans, type XY } from '../../calc/normal';
import { normalNote, xDate } from './common';

/**
 * One body signal over time with its "your normal" band: each day on short
 * ranges, weekly averages (weeks with 4+ days) on longer ones. `history` is
 * every daily value, so the band is right from the first day shown.
 */
export function NormalChart({ label, name, history, from, daily, per, better, unit, tone = 's1', format = (n) => n.toFixed(0), bands, pins, marks, height = 180 }: {
  label: string;
  name: string;
  history: XY[];
  /** First x shown (date serial); 0 for everything. */
  from: number;
  daily: boolean;
  per: 'night' | 'day' | 'morning';
  better?: 'high' | 'low';
  unit?: string;
  tone?: Series['tone'];
  format?: (n: number) => string;
  bands?: Band[];
  pins?: Pin[];
  /** Dated lines across the chart, e.g. where a slow change started. */
  marks?: { x: number; label?: string }[];
  height?: number;
}) {
  const hist = daily ? history : weeklyMeans(history);
  const points = hist.filter((p) => p.x >= from);
  const band = normalBand(hist, daily ? DAILY_NORMAL : WEEKLY_NORMAL, points.map((p) => p.x));
  return (
    <>
      <SeriesChart
        label={label}
        series={[{ name, tone, kind: 'line', points, gap: daily ? 2 : 14, withDots: daily }]}
        normal={{ of: name, band, better }}
        bands={bands}
        xFormat={xDate}
        xDates
        yFormat={format}
        unit={unit}
        height={height}
        dayLink={daily}
        pins={daily ? pins : undefined}
        xLines={marks?.filter((m) => m.x >= from)}
      />
      <Legend items={[{ name: daily ? `Each ${per}` : 'Weekly average', tone, kind: daily ? 'line' : 'line' }, { name: 'Your usual range', tone, kind: 'normal' }]} />
      <div class="small muted" style={{ marginTop: '6px' }}>{normalNote(daily ? per : 'week')}</div>
    </>
  );
}
