import { useApp } from '../../state';
import { modelPins } from '../../calc/pins';
import { addDays, todayIso } from '../../data/dates';
import { bpPage, bpSets, overLabel, type BpAverage } from '../../calc/bp';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { dayDate, fmt, shortDate } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { eventBands } from '../../ui/bands';

const pair = (a: { sys: number | null; dia: number | null }) => (a.sys != null && a.dia != null ? `${fmt(a.sys, 0)}/${fmt(a.dia, 0)}` : '–');

function Pair({ a, limits }: { a: BpAverage; limits: { sys: number; dia: number } }) {
  if (a.sys == null || a.dia == null) return <>–</>;
  return (
    <>
      <span class={a.sys >= limits.sys ? 'bad' : ''}>{fmt(a.sys, 0)}</span>/<span class={a.dia >= limits.dia ? 'bad' : ''}>{fmt(a.dia, 0)}</span>
    </>
  );
}

export function BpTopic() {
  const { model } = useApp();
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  const today = todayIso();
  const limits = { sys: s.bpLimitSys, dia: s.bpLimitDia };
  const p = bpPage(model.days, today, { limits, baselineStart: s.bpBaselineStart, baselineEnd: s.bpBaselineEnd, morningsPerWeek: s.bpMorningsPerWeek, schedule: s.bpSchedule });
  if (!p.latest) return <div class="card muted">No blood pressure readings yet. Add them in the Log, or in the BP columns of the Tracking tab.</div>;
  const over = overLabel(p.last7);
  const from = addDays(today, -90);
  const sets = bpSets(model.days).filter((x) => x.date >= from);
  const pts = (when: 'morning' | 'evening', k: 'sys' | 'dia') => sets.filter((x) => x.when === when).map((x) => ({ x: dayX(x.date), y: x[k] }));

  return (
    <>
      <div class="tiles wide">
        <Tile label="7-day average" value={pair(p.last7)} sub={over ? `${over} at or above ${limits.sys}/${limits.dia} · ${p.last7.sets} sets` : `Below ${limits.sys}/${limits.dia} · ${p.last7.sets} sets`} subClass={over ? 'bad' : p.last7.sets ? 'good' : ''} />
        <Tile label="Latest" value={pair(p.latest)} sub={`${dayDate(p.latest.date)}, ${p.latest.when}`} />
        <Tile label="Morning, 14 days" value={pair(p.morning14)} sub={`Evening ${pair(p.evening14)}`} />
        <Tile label="Pulse, 7-day average" value={fmt(p.last7.pulse, 0, 'bpm')} sub="seated at rest" />
      </div>

      <Card title="Next reading">
        <div>
          {p.schedule.dueToday
            ? <b>Due this morning.</b>
            : p.schedule.target > 0 && p.schedule.mornings >= p.schedule.target ? <b class="good">Done for this week.</b>
            : p.schedule.nextDue ? <b>Next: {dayDate(p.schedule.nextDue)}.</b> : <b>Not due today.</b>}
          {' '}{p.schedule.target > 0 ? `This week: ${p.schedule.mornings} of ${p.schedule.target} planned mornings.` : ''}
        </div>
        <div class="small" style={{ marginTop: '4px' }}>Plan: {p.schedule.plan}.
        </div>
        <div class="small muted" style={{ marginTop: '4px' }}>Before coffee, seated, two readings averaged. The schedule and limits are in Settings.</div>
      </Card>

      <Card title="Daily readings" note={`Last 90 days. Filled = morning, open = evening. Dashed lines at ${limits.sys} and ${limits.dia}.`}>
        <SeriesChart
          label="Daily blood pressure readings"
          series={([
            { name: 'AM top', tone: 's1', kind: 'line', withDots: true, points: pts('morning', 'sys'), gap: 4 },
            { name: 'AM bottom', tone: 's3', kind: 'line', withDots: true, points: pts('morning', 'dia'), gap: 4 },
            { name: 'PM top', tone: 's1', kind: 'open', points: pts('evening', 'sys') },
            { name: 'PM bottom', tone: 's3', kind: 'open', points: pts('evening', 'dia') },
          ] satisfies Series[])}
          yLines={[{ y: limits.sys, label: String(limits.sys) }, { y: limits.dia, label: String(limits.dia) }]}
          bands={eventBands(model.lifeEvents)}
          pins={modelPins(model)}
          xFormat={xDate}
            xDates
          yFormat={(n) => n.toFixed(0)}
          height={220}
          dayLink
        />
        <Legend items={[{ name: 'Top (systolic)', tone: 's1', kind: 'dot' }, { name: 'Bottom (diastolic)', tone: 's3', kind: 'dot' }, { name: 'Evening', tone: 's1', kind: 'open' }]} />
      </Card>

      <Card title="By week" note={`Numbers at or above ${limits.sys} or ${limits.dia} are red.`}>
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Week of</th><th class="num">Morning</th><th class="num">Evening</th><th class="num">Pulse</th><th class="num">Sets</th></tr></thead>
            <tbody>
              {p.baseline && (
                <tr>
                  <td><b>Baseline</b> <span class="muted small">{shortDate(p.baseline.start)}–{shortDate(p.baseline.end)}</span></td>
                  <td class="num" colSpan={2}><Pair a={p.baseline} limits={limits} /></td><td class="num">{fmt(p.baseline.pulse, 0)}</td><td class="num">{p.baseline.sets}</td>
                </tr>
              )}
              {p.weeks.slice(0, 16).map((w) => (
                <tr key={w.week}>
                  <td>{shortDate(w.week)}</td>
                  <td class="num"><Pair a={w.morning} limits={limits} /></td>
                  <td class="num"><Pair a={w.evening} limits={limits} /></td>
                  <td class="num">{fmt(w.all.pulse, 0)}</td>
                  <td class="num">{w.all.sets}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
