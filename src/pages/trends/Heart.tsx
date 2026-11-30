import { useApp } from '../../state';
import { slowShifts } from '../../calc/shifts';
import { modelPins } from '../../calc/pins';
import { daysBetween, todayIso } from '../../data/dates';
import { compare, ketoCurves, ketoTable, monthly, type KetoCurve } from '../../calc/oura';
import { SeriesChart, Legend, type Series } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, monthYear, signed, tone } from '../../ui/format';
import { Card, NoOura, RangePicker, dayX, useChartRange, xMonth } from './common';
import { NormalChart } from './NormalChart';
import { Calendar, ViewSwitch, serialMap, useCalendarView } from '../../ui/Calendar';
import { eventBands } from '../../ui/bands';
import { isoToSerial } from '../../data/dates';

const TONES: Series['tone'][] = ['s1', 's3', 's2', 's4'];

function curveSeries(curves: KetoCurve[]): Series[] {
  // Newest start first, in the strongest colour.
  return [...curves].reverse().map((c, i) => ({ name: monthYear(c.start), tone: TONES[i % TONES.length], kind: 'line' as const, points: c.points }));
}

export function HeartTopic() {
  const { model } = useApp();
  const range = useChartRange('3M');
  const [cal, setCal] = useCalendarView('heart-nights');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const days = model.oura.days;
  if (!days.length) return <NoOura />;
  const s = model.settings;
  const today = todayIso();
  const starts = s.ketoStarts;
  const latest = starts[starts.length - 1];
  const end = days[days.length - 1].date;

  const night = compare(days, (d) => d.lowestHr, end);
  const day = compare(days, (d) => d.daytimeHr, end);
  const hrv = compare(days, (d) => d.hrv, end);
  const table = ketoTable(days, starts, today);
  const cur = table[0];
  const hrvBefore = latest ? compare(days, (d) => d.hrv, latest).now : null;

  const overnight = curveSeries(ketoCurves(days, starts, (d) => d.lowestHr, today));
  const daytime = curveSeries(ketoCurves(days, starts, (d) => d.daytimeHr, today));
  const mNight = monthly(days, (d) => d.lowestHr);
  const mDay = monthly(days, (d) => d.daytimeHr);
  const from = range.from(today);
  const rangeFrom = from ? isoToSerial(from) : 0;
  const nightly = (get: (d: (typeof days)[number]) => number | null) => days.flatMap((d) => { const v = get(d); return v == null ? [] : [{ x: dayX(d.date), y: v }]; });
  const lifeBands = eventBands(model.lifeEvents);
  const pins = modelPins(model);
  const shifts = slowShifts(model.oura.days, today);
  const markOf = (id: string) => shifts.filter((s) => s.id === id).map((s) => ({ x: dayX(s.from), label: `${s.up ? 'up' : 'down'} from here` }));
  const dayX0 = (x: number) => (x === 0 ? 'start' : `day ${x}`);

  return (
    <>
      <div class="tiles wide">
        <Tile label="Lowest overnight HR" value={fmt(night.now, 0, 'bpm')} sub={cur ? `7-night avg · ${signed(night.now != null && cur.overnightBefore != null ? night.now - cur.overnightBefore : null, 1)} vs 28 days before the start` : `${signed(night.now != null && night.prev != null ? night.now - night.prev : null, 1)} vs 7 before`} subClass={tone(night.now != null && cur?.overnightBefore != null ? night.now - cur.overnightBefore : null)} />
        <Tile label="Daytime HR" value={fmt(day.now, 0, 'bpm')} sub={cur ? `7-day avg · ${signed(day.now != null && cur.daytimeBefore != null ? day.now - cur.daytimeBefore : null, 1)} vs before the start` : '7-day average'} subClass={tone(day.now != null && cur?.daytimeBefore != null ? day.now - cur.daytimeBefore : null)} />
        <Tile label="Overnight HRV" value={fmt(hrv.now, 0, 'ms')} sub={hrvBefore != null ? `${signed(hrv.now != null ? hrv.now - hrvBefore : null, 1)} vs the week before the start` : '7-night average'} subClass={tone(hrv.now != null && hrvBefore != null ? hrv.now - hrvBefore : null, false)} />
        <Tile label="Days into the restart" value={latest ? String(Math.max(0, daysBetween(latest, today))) : '–'} sub={latest ? `since ${monthYear(latest)}` : 'Add keto starts in Settings'} />
      </div>

      <Card title={cal || range.daily ? 'Night by night' : 'Week by week'} right={<div class="card-controls"><ViewSwitch calendar={cal} set={setCal} />{!cal && <RangePicker id={range.id} setId={range.setId} />}</div>} note={cal ? 'Each night against the 60 nights before it. Tap a square to read it.' : undefined}>
        <div class="two-col">
          <div>
            <div class="small" style={{ fontWeight: 600, marginBottom: '4px' }}>Overnight HRV</div>
            {cal ? <Calendar label="Overnight HRV calendar" values={serialMap(nightly((d) => d.hrv))} mode={{ kind: 'normal', better: 'high' }} today={today} unit="ms" /> : <NormalChart label="Overnight HRV with your usual range" name="HRV" history={nightly((d) => d.hrv)} from={rangeFrom} daily={range.daily} per="night" better="high" unit="ms" bands={lifeBands} pins={pins} marks={markOf('hrv')} />}
          </div>
          <div>
            <div class="small" style={{ fontWeight: 600, marginBottom: '4px' }}>Lowest overnight heart rate</div>
            {cal ? <Calendar label="Lowest overnight heart rate calendar" values={serialMap(nightly((d) => d.lowestHr))} mode={{ kind: 'normal', better: 'low' }} today={today} unit="bpm" /> : <NormalChart label="Lowest overnight heart rate with your usual range" name="Lowest HR" history={nightly((d) => d.lowestHr)} from={rangeFrom} daily={range.daily} per="night" better="low" unit="bpm" tone="s3" bands={lifeBands} pins={pins} marks={markOf('lowestHr')} />}
          </div>
        </div>
      </Card>

      {starts.length === 0 ? (
        <div class="card muted">Add your keto start dates in Settings (latest restart, plus earlier starts) to compare heart rate after each one.</div>
      ) : (
        <>
          <div class="two-col">
            <Card title="Overnight HR after each start" note="Lowest overnight heart rate: 7-day average minus that start's own 28 days before. Below zero is lower (better).">
              <SeriesChart label="Change in lowest overnight heart rate after each keto start" series={overnight} xLines={[{ x: 0 }]} yLines={[]} xFormat={dayX0} yFormat={(n) => n.toFixed(0)} unit="bpm" zero height={190} />
              <Legend items={overnight.map((s) => ({ name: s.name, tone: s.tone }))} />
            </Card>
            <Card title="Daytime HR after each start" note="Awake average heart rate, same method. Lines stop where daytime data stops.">
              <SeriesChart label="Change in daytime heart rate after each keto start" series={daytime} xLines={[{ x: 0 }]} xFormat={dayX0} yFormat={(n) => n.toFixed(0)} unit="bpm" zero height={190} />
              <Legend items={daytime.map((s) => ({ name: s.name, tone: s.tone }))} />
            </Card>
          </div>

          <Card title="Keto starts compared" note="Overnight = first 28 days, daytime and stress = first 14 days, each against that start's own 28 days before.">
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>Start</th><th class="num">Days in</th><th class="num">Overnight</th><th class="num">Daytime before</th><th class="num">Daytime</th><th class="num opt">Stress min</th></tr></thead>
                <tbody>
                  {table.map((r) => (
                    <tr key={r.start}>
                      <td>{monthYear(r.start)}</td><td class="num">{r.daysIn}</td>
                      <td class={`num ${tone(r.overnightChange)}`}>{signed(r.overnightChange, 1)}</td>
                      <td class="num">{fmt(r.daytimeBefore, 0)}</td>
                      <td class={`num ${tone(r.daytimeChange)}`}>{signed(r.daytimeChange, 1)}</td>
                      <td class={`num opt ${tone(r.stressChange)}`}>{signed(r.stressChange, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Card title="Heart rate by month" note="Months with 10+ readings. Dotted lines mark keto starts.">
        <SeriesChart
          label="Monthly lowest overnight and daytime heart rate"
          series={[
            { name: 'Overnight lowest', tone: 's1', kind: 'line', points: mNight.map((m) => ({ x: dayX(m.month), y: m.value })), gap: 62 },
            { name: 'Daytime', tone: 's2', kind: 'line', points: mDay.map((m) => ({ x: dayX(m.month), y: m.value })), gap: 62 },
          ]}
          xLines={starts.map((d) => ({ x: dayX(d) }))}
          xFormat={xMonth}
          xDates
          yFormat={(n) => n.toFixed(0)}
          unit="bpm"
          height={200}
        />
        <Legend items={[{ name: 'Lowest overnight', tone: 's1' }, { name: 'Daytime', tone: 's2' }]} />
      </Card>
    </>
  );
}
