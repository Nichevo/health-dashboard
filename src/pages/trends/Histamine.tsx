import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { mean } from '../../calc/stats';
import { antihistamine, rollingMean, scoreDays, scoreSources, scoreThirds, type ScoreKind } from '../../calc/food';
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { Tile } from '../../ui/Tile';
import { fmt, shortDate, signed } from '../../ui/format';
import { Card, dayX, xDate } from './common';
import { BarList, pct } from './foodCommon';

const PERIODS = [
  { id: '30 d', days: 30 },
  { id: '90 d', days: 90 },
  { id: '6 mo', days: 182 },
];

export function HistamineTopic() {
  const { model } = useApp();
  const [kind, setKind] = useState<ScoreKind>('histamine');
  const [period, setPeriod] = useState('90 d');
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  if (!model.cols.fields.histamine) {
    return <div class="card muted">No "Histamine" column found in the Tracking tab. The daily food scores come from the Food scores columns there.</div>;
  }
  const s = model.settings;
  const today = todayIso();
  const from = addDays(today, -(PERIODS.find((p) => p.id === period)!.days - 1));
  const all = scoreDays(model.days, kind);
  const inPeriod = all.filter((d) => d.date >= from && d.date <= today);
  const last = all[all.length - 1]?.date ?? today;
  const last7 = all.filter((d) => d.date > addDays(last, -7));
  const base = s.baselineStart && s.baselineEnd ? all.filter((d) => d.date >= s.baselineStart! && d.date <= s.baselineEnd!) : [];
  const avg = (xs: typeof all, k: 'value' | 'low' | 'high') => mean(xs.map((x) => x[k]).filter((v): v is number => v != null));
  const other = scoreDays(model.days, kind === 'histamine' ? 'fodmap' : 'histamine');
  const otherLast7 = other.filter((d) => d.date > addDays(last, -7));
  const label = kind === 'histamine' ? 'Histamine' : 'FODMAP';
  const roll = rollingMean(inPeriod);
  const sources = scoreSources(model.food.scores, kind, from, today);
  const thirds = scoreThirds(inPeriod, model.oura.byDate);
  const ah = kind === 'histamine' ? antihistamine(model.days, model.oura.byDate, from) : null;
  const notes = inPeriod.filter((d) => d.fromNotes).length;
  const unscored = model.food.scores.filter((r) => r.date >= from && r.group.toLowerCase() === 'unscored').length;
  const antiDays = kind === 'histamine' ? model.days.filter((d) => d.date >= from && d.supps.Antihistamine).map((d) => d.date) : [];
  const yMin = Math.min(...inPeriod.map((d) => d.value), 0);

  return (
    <>
      <Card
        title="Histamine and FODMAP"
        right={
          <div class="seg" role="group" aria-label="Period">
            {PERIODS.map((p) => <button key={p.id} aria-pressed={period === p.id ? 'true' : 'false'} onClick={() => setPeriod(p.id)}>{p.id}</button>)}
          </div>
        }
        note="One point is a normal serve of a food rated moderate. FatSecret days are scored from every food logged; meal-note days are scored by keyword and are rough. Scoring rules live on the Food scores tab."
      >
        <div class="seg" role="group" aria-label="Score">
          <button aria-pressed={kind === 'histamine' ? 'true' : 'false'} onClick={() => setKind('histamine')}>Histamine</button>
          <button aria-pressed={kind === 'fodmap' ? 'true' : 'false'} onClick={() => setKind('fodmap')}>FODMAP</button>
        </div>
        <p class="small muted" style={{ margin: '8px 0 0' }}>
          {inPeriod.length} scored days in the period: {inPeriod.length - notes} from FatSecret, {notes} from meal notes.{unscored ? ` ${unscored} food entries have no scoring rule yet.` : ''}
        </p>
      </Card>

      <div class="tiles wide">
        <Tile label={`${label}, last 7 days`} value={fmt(avg(last7, 'value'), 1)} sub={[avg(last7, 'low') != null && avg(last7, 'high') != null ? `range ${fmt(avg(last7, 'low'), 1)}–${fmt(avg(last7, 'high'), 1)}` : '', base.length ? `base ${fmt(avg(base, 'value'), 1)}` : ''].filter(Boolean).join(' · ') || undefined} />
        <Tile label={`${kind === 'histamine' ? 'FODMAP' : 'Histamine'}, last 7 days`} value={fmt(mean(otherLast7.map((d) => d.value)), 1)} sub={`through ${shortDate(last)}`} />
        <Tile label="Where the last 7 came from" value={`${last7.filter((d) => d.fromNotes).length} note days`} sub={`${last7.filter((d) => !d.fromNotes).length} FatSecret days`} />
        {ah && <Tile label="Antihistamine days" value={`${ah.taken.days}`} sub={`since ${shortDate(ah.since)}`} />}
      </div>

      <Card title="Points each day" note={`Filled dots are FatSecret days, open dots are meal-note days; the line is the 7-day average.${antiDays.length ? ' Orange marks along the bottom are antihistamine days.' : ''}`}>
        <SeriesChart
          label={`${label} points each day`}
          series={[
            { name: 'FatSecret', tone: 's1', kind: 'dots', points: inPeriod.filter((d) => !d.fromNotes).map((d) => ({ x: dayX(d.date), y: d.value })) },
            { name: 'Meal note', tone: 's1', kind: 'open', points: inPeriod.filter((d) => d.fromNotes).map((d) => ({ x: dayX(d.date), y: d.value })) },
            { name: '7-day average', tone: 's4', kind: 'line', points: roll.map((d) => ({ x: dayX(d.date), y: d.value })), gap: 3 },
            ...(antiDays.length ? [{ name: 'Antihistamine', tone: 's2' as const, kind: 'dots' as const, points: antiDays.map((d) => ({ x: dayX(d), y: yMin })) }] : []),
          ]}
          xFormat={xDate}
            xDates
          yFormat={(n) => n.toFixed(0)}
          zero
          height={210}
        />
        <Legend items={[{ name: 'FatSecret day', tone: 's1', kind: 'dot' }, { name: 'Meal-note day', tone: 's1', kind: 'open' }, { name: '7-day average', tone: 's4' }, ...(antiDays.length ? [{ name: 'Antihistamine', tone: 's2' as const, kind: 'dot' as const }] : [])]} />
      </Card>

      <div class="two-col">
        <Card title="Biggest sources" note="Points a day over the period, from FatSecret days.">
          {sources.length ? <BarList rows={sources.map((r) => ({ name: r.group, value: r.perDay, alt: /coffee/i.test(r.group), note: pct(r.share) }))} dp={1} /> : <div class="small muted">No FatSecret scores in this period.</div>}
        </Card>
        <Card title="Score and that night" note="Scored days split into thirds. Sleep score and minutes awake that night; high-stress minutes that day.">
          {thirds.length ? (
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>Days by score</th><th class="num">Sleep</th><th class="num">Awake</th><th class="num">Stress</th></tr></thead>
                <tbody>{thirds.map((t) => <tr key={t.label}><td>{t.label} <span class="muted small">({fmt(t.range[0], 0)}–{fmt(t.range[1], 0)})</span></td><td class="num">{fmt(t.sleep, 0)}</td><td class="num">{fmt(t.awake, 0)}</td><td class="num">{fmt(t.stress, 0)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <div class="small muted">Needs 9 or more scored days.</div>}
        </Card>
      </div>

      {ah && (
        <Card title="Antihistamine days" note={`From ${shortDate(ah.since)}, the first day marked. Unmarked days after that count as not taken. Sleep is that night.`}>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th /><th class="num">Taken</th><th class="num">Not taken</th><th class="num">Difference</th></tr></thead>
              <tbody>
                {([
                  ['Days', ah.taken.days, ah.not.days, null, 0],
                  ['Histamine that day', ah.taken.hist, ah.not.hist, 1, 1],
                  ['Histamine the day before', ah.taken.histBefore, ah.not.histBefore, 1, 1],
                  ['FODMAP that day', ah.taken.fodmap, ah.not.fodmap, 1, 1],
                  ['Sleep score that night', ah.taken.sleep, ah.not.sleep, 1, 0],
                  ['High-stress minutes', ah.taken.stress, ah.not.stress, 1, 0],
                ] as [string, number | null, number | null, number | null, number][]).map(([l, a, b, show, dp]) => (
                  <tr key={l}><td>{l}</td><td class="num">{fmt(a, dp)}</td><td class="num">{fmt(b, dp)}</td><td class="num">{show != null && a != null && b != null && ah.taken.days >= 3 && ah.not.days >= 3 ? signed(a - b, dp) : ''}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
