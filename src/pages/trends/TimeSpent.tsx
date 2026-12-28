import { useApp } from '../../state';
import { averages, besideTime, minutesIn, type Split, type Unit } from '../../calc/moodTime';
import { todayIso, weekStart } from '../../data/dates';
import { timeGroups, type TimeDay } from '../../data/timeSpent';
import { SeriesChart, type Series } from '../../ui/SeriesChart';
import { hoursMin } from '../../ui/format';
import { Card, RangePicker, dayX, useChartRange, xDate } from './common';
import { EarlyNote, inUnit } from './Mood';

// Where your time goes, from LifeData: hours by group per day (weekly averages
// on longer views), and how days with more or less of each went.

const TONES = ['s1', 's2', 's3', 's4', 's5'] as const;
const GROUPS_SHOWN = 8;

export function TimeSpentTopic() {
  const { model } = useApp();
  const range = useChartRange('1M');
  if (!model) return null;
  const all = model.timeSpent;
  if (!all.length) return <div class="card muted">No time spent from LifeData yet. Connect it under <a href="#/setup">Settings › Time spent, from LifeData</a>.</div>;
  const today = todayIso();
  const from = range.from(today);
  const days = all.filter((d) => d.date >= from);
  const groups = timeGroups(days);
  const top = groups.slice(0, TONES.length);

  const bars = new Map<string, TimeDay[]>();
  for (const d of days) {
    const x = range.daily ? d.date : weekStart(d.date);
    bars.set(x, [...(bars.get(x) ?? []), d]);
  }
  const cols = [...bars].map(([x, ds]) => {
    const got = ds.map((d) => minutesIn(d, top));
    const mean = (pick: (g: (typeof got)[number]) => number) => got.reduce((a, g) => a + pick(g), 0) / got.length / 60;
    return { x: dayX(x), hours: top.map((_, i) => mean((g) => g.groups[i])), rest: mean((g) => g.rest) };
  });
  const series: Series[] = [
    ...top.map((name, i): Series => ({ name, tone: TONES[i], kind: 'bars', points: cols.map((c) => ({ x: c.x, y: c.hours[i] })) })),
    ...(cols.some((c) => c.rest > 0) ? [{ name: 'Everything else', tone: 'muted', kind: 'bars', points: cols.map((c) => ({ x: c.x, y: c.rest })) } satisfies Series] : []),
  ];
  const table = averages(days, groups.slice(0, GROUPS_SHOWN));
  const beside = besideTime(model.byDate, today, timeGroups(all).slice(0, GROUPS_SHOWN));
  const cell = (s: Split | null, unit: Unit) => (s ? <><b>{inUnit(s.high, unit)}</b> <span class="muted">/ {inUnit(s.low, unit)}</span></> : '–');

  return (
    <div class="stack">
      <RangePicker id={range.id} setId={range.setId} />
      {!days.length ? <div class="card muted">No days in this range.</div> : (
        <>
          <Card title={range.daily ? 'Hours a day' : 'Hours a day, by week'} note="From LifeData. A bar that stops short of 24 hours has time that LifeData couldn't place.">
            <SeriesChart label="Hours a day by group" series={series} stack height={220} unit="h" xFormat={(x) => (range.daily ? xDate(x) : `Week of ${xDate(x)}`)} yFormat={(y) => y.toFixed(1)} xDates dayLink={range.daily} />
            <div class="legend">{series.map((s) => <span key={s.name}><i class={`bar ${s.tone}`} />{s.name}</span>)}</div>
          </Card>
          <Card title="An average day" note={`Over ${days.length} ${days.length === 1 ? 'day' : 'days'} in this range.`}>
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>Group</th><th class="num">All days</th><th class="num">Mon to Fri</th><th class="num">Weekend</th></tr></thead>
                <tbody>{table.map((r) => <tr key={r.group}><td>{r.group}</td><td class="num"><b>{hoursMin(r.all)}</b></td><td class="num">{r.weekday == null ? '–' : hoursMin(r.weekday)}</td><td class="num">{r.weekend == null ? '–' : hoursMin(r.weekend)}</td></tr>)}</tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      <Card title="Days with more, and with less" note={beside.length > 0 && <>In each cell: days with <b>more</b> time in the group / days with less, over all your days. Only days LifeData knows nearly whole count. <EarlyNote days={all.length} /></>}>
        {beside.length ? (
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Group</th><th class="num">Mood that day</th><th class="num">High stress</th><th class="num">Sleep that night</th></tr></thead>
              <tbody>{beside.map((r) => <tr key={r.group}><td>{r.group}</td><td class="num">{cell(r.mood, 'mood')}</td><td class="num">{cell(r.stress, 'time')}</td><td class="num">{cell(r.sleep, 'time')}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <div class="small muted">This puts your mood, stress and sleep next to how long you spent in each group. It needs at least 3 days with more and 3 with less.</div>}
      </Card>
    </div>
  );
}
