import { useApp } from '../../state';
import type { GlucoseDay } from '../../data/glucose';
import { mean } from '../../calc/stats';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Card } from './common';
import { useEntries } from './foodCommon';
import { mealResponses } from '../../calc/mealGlucose';
import { GlucoseCurves } from './GlucoseCurves';

// CGM days from the Ottai Glucose tab. Full days only for averages.

const nums = (xs: (number | null)[]) => xs.filter((v): v is number => v != null);

function sensorSummary(days: GlucoseDay[]) {
  const full = days.filter((d) => d.full);
  return {
    from: days[0]?.date,
    to: days[days.length - 1]?.date,
    full: full.length,
    avg: mean(nums(full.map((d) => d.avg))),
    high: full.length ? Math.max(...nums(full.map((d) => d.high))) : null,
    inRange: mean(nums(full.map((d) => d.inRange))),
    carbs: mean(nums(full.map((d) => d.carbs))),
  };
}

export function GlucoseTopic() {
  const { model } = useApp();
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const g = model.glucose;
  if (!g.length) {
    return (
      <Card title="No glucose data yet">
        <p class="small" style={{ margin: 0 }}>Add a tab called <b>{model.settings.tabs.glucose}</b> with one row per day: Date, Sensor, Day type (Warm-up, Full or Partial), Average, Highest and Lowest (mmol/L), time in range, and optionally each meal's pre-meal and peak readings.</p>
      </Card>
    );
  }
  const sensors = [...new Set(g.map((d) => d.sensor))];
  const sums = sensors.map((s) => ({ s, x: sensorSummary(g.filter((d) => d.sensor === s)) }));
  const latest = sums[sums.length - 1];
  const first = sums.length > 1 ? sums[0] : null;
  const full = g.filter((d) => d.full);
  const meals = g.filter((d) => Object.keys(d.meals).length > 0);
  // Sensors can be months apart, so days are placed side by side with a gap between sensors.
  const xOf = new Map<string, number>();
  full.forEach((d, i) => xOf.set(d.date, i + 2 * sensors.indexOf(d.sensor)));
  const dateAt = new Map([...xOf.entries()].map(([d, x]) => [x, d]));
  const pts = (k: 'avg' | 'high' | 'low') => full.filter((d) => d[k] != null).map((d) => ({ x: xOf.get(d.date)!, y: d[k]! }));
  return (
    <>
      <div class="tiles wide">
        <Tile label={`Average, sensor ${latest.s}`} value={fmt(latest.x.avg, 1, 'mmol/L')} sub={first ? `${signed(latest.x.avg != null && first.x.avg != null ? latest.x.avg - first.x.avg : null, 1)} on sensor ${first.s}` : `${latest.x.full} full days`} subClass={first && latest.x.avg != null && first.x.avg != null && latest.x.avg < first.x.avg ? 'good' : ''} />
        <Tile label="In range 3.9–7.8" value={fmt(latest.x.inRange, 0, '%')} sub={first ? `sensor ${first.s}: ${fmt(first.x.inRange, 0, '%')}` : 'of the day, full days'} />
        <Tile label="Highest on a full day" value={fmt(latest.x.high, 1)} sub={first ? `sensor ${first.s}: ${fmt(first.x.high, 1)}` : 'mmol/L'} />
        <Tile label="Carbs on full days" value={fmt(latest.x.carbs, 0, 'g')} sub={first ? `sensor ${first.s}: ${fmt(first.x.carbs, 0, 'g')}` : 'a day'} />
      </div>

      <GlucoseCurves />

      <Card title="Each sensor" note="Days = full days. Full days only: warm-up and part days skew the figures. Carbs are from your Tracking tab.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>#</th><th>Dates</th><th class="num">Days</th><th class="num">Avg</th><th class="num">In range</th><th class="num">Carbs</th></tr></thead>
            <tbody>
              {sums.map(({ s, x }) => (
                <tr key={s}><td>{s}</td><td>{shortDate(x.from)}–{shortDate(x.to)}</td><td class="num">{x.full}</td><td class="num"><b>{fmt(x.avg, 1)}</b></td><td class="num">{fmt(x.inRange, 0, '%')}</td><td class="num">{fmt(x.carbs, 0, 'g')}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Each full day" note="Full days side by side, with a break between sensors. Dashed line at 7.8, the top of the target range.">
        <SeriesChart
          label="Daily average, highest and lowest glucose"
          series={[
            { name: 'Highest', tone: 's2', kind: 'line', withDots: true, points: pts('high'), gap: 1 },
            { name: 'Average', tone: 's1', kind: 'line', withDots: true, points: pts('avg'), gap: 1 },
            { name: 'Lowest', tone: 's3', kind: 'line', withDots: true, points: pts('low'), gap: 1 },
          ]}
          yLines={[{ y: 7.8, label: '7.8' }]}
          xFormat={(x) => shortDate(dateAt.get(x) ?? null)}
          yFormat={(n) => n.toFixed(1)}
          unit="mmol/L"
          height={200}
        />
        <Legend items={[{ name: 'Highest', tone: 's2' }, { name: 'Average', tone: 's1' }, { name: 'Lowest', tone: 's3' }]} />
      </Card>

      {meals.length > 0 && <MealResponses days={meals} />}

      {g.some((d) => d.note) && (
        <Card title="Notes">
          <ul class="plain">{g.filter((d) => d.note).map((d) => <li key={d.date} class="small"><b>{shortDate(d.date)}</b> <span class="muted">({d.dayType || 'day'})</span> {d.note}</li>)}</ul>
        </Card>
      )}
    </>
  );
}

/**
 * Each Ottai meal marker matched to what FatSecret says you ate in that meal,
 * smallest rise first. Kept small on purpose: CGM sensors are occasional.
 */
function MealResponses({ days }: { days: GlucoseDay[] }) {
  const { entries, loading } = useEntries(days[0].date);
  const list = mealResponses(days, entries);
  return (
    <Card title="Meals, smallest rise first" note="Rise = peak minus the pre-meal reading, mmol/L, from the meal markers in the Ottai app. Food is what FatSecret has for that meal on that day. A rise under 2 is a gentle meal.">
      {loading && !entries && <p class="small muted" style={{ margin: 0 }}>Loading your food entries…</p>}
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Meal</th><th>What you ate</th><th class="num">Net carbs</th><th class="num">Rise</th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={`${r.date}${r.meal}`}>
                <td>{shortDate(r.date)}<div class="small muted">{r.meal}</div></td>
                <td class="small">{r.foods.length ? r.foods.join(', ') : <span class="muted">not in FatSecret</span>}</td>
                <td class="num">{fmt(r.carbs, 0, 'g')}</td>
                <td class={`num ${r.rise != null && r.rise >= 2 ? 'bad' : ''}`}><b>{r.rise != null ? signed(r.rise, 1) : `peak ${fmt(r.peak, 1)}`}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
