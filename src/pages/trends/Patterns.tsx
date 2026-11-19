import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { todayIso } from '../../data/dates';
import { MEASURES, pattern, standouts, type Bar, type Pattern } from '../../calc/patterns';
import { Card } from './common';

// Weekdays and seasons: which days and times of year run better or worse for
// each measure, against your own usual.

const fmtDiff = (n: number, digits: number, unit: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-NZ', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`;
const DAY_NAME: Record<string, string> = { Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays' };

function Bars({ p, bars }: { p: Pattern; bars: Bar[] }) {
  const max = Math.max(p.notice * 2, ...bars.map((b) => Math.abs(b.diff ?? 0)));
  return (
    <div class="pat-bars">
      {bars.map((b) => {
        const w = b.diff == null ? 0 : (Math.abs(b.diff) / max) * 50;
        const real = b.diff != null && b.sure >= 0.9 && Math.abs(b.diff) >= p.notice;
        const good = b.diff != null && (b.diff > 0) === (p.measure.better === 'higher');
        return (
          <div class="pat-row" key={b.label}>
            <span>{b.label}</span>
            <span class="pat-track" aria-hidden="true">
              <span class="pat-mid" />
              {b.diff != null && <span class={`pat-fill ${real ? (good ? 'good' : 'bad') : 'flat'}`} style={{ left: b.diff >= 0 ? '50%' : `${50 - w}%`, width: `${w}%` }} />}
            </span>
            <span class="pat-val">{b.diff == null ? '–' : fmtDiff(b.diff, p.measure.digits, p.measure.unit)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function PatternsTopic() {
  const { model } = useApp();
  const today = todayIso();
  const [id, setId] = useState('sleep_score_night');
  const all = useMemo(() => (model ? MEASURES.map((m) => pattern(model.testByDate, m, today, model.settings.hemisphere, model.settings.raw)) : []), [model, today]);
  if (!model) return null;
  const shown = all.filter((p) => p.weekdays.some((b) => b.n >= 8) || p.seasons.some((b) => b.n));
  const p = shown.find((x) => x.measure.id === id) ?? shown[0];
  const top = standouts(shown).slice(0, 8);
  const hemi = model.settings.hemisphere === 'south' ? 'Southern hemisphere: summer is December to February.' : 'Northern hemisphere: summer is June to August.';
  return (
    <div class="stack">
      <Card title="What stands out" note="Only differences at least the smallest change you'd notice and 90%+ sure. Days marked as left out of tests (sick, travel…) aren't counted.">
        {top.length ? (
          <ul class="plain week-lines">
            {top.map((s) => (
              <li key={`${s.measure.id}:${s.bar.label}`}>
                <span style={{ flex: 1 }}>{s.what === 'weekday' ? DAY_NAME[s.bar.label] : s.bar.label}: {s.measure.label.toLowerCase()} {fmtDiff(s.bar.diff!, s.measure.digits, s.measure.unit)} vs usual</span>
                <b class={s.good ? 'good' : 'warn-ink'}>{s.good ? 'better' : 'worse'}</b>
              </li>
            ))}
          </ul>
        ) : <div class="muted">Nothing clear yet. More weeks of data, or a check-in most mornings, will fill this in.</div>}
      </Card>
      {p && (
        <Card title="By weekday and season" note={<>Weekdays: each day against the rest of its own week. Seasons: against the rest of the same year, then the years compared ({p.years} year{p.years === 1 ? '' : 's'} with data). Green or red means big enough to notice and 90%+ sure; grey could be luck. {hemi}</>}>
          <label class="field" style={{ marginBottom: '8px' }}>Measure<select value={p.measure.id} onChange={(e) => setId((e.target as HTMLSelectElement).value)}>
            {shown.map((x) => <option key={x.measure.id} value={x.measure.id}>{x.measure.label}</option>)}
          </select></label>
          <div class="small muted" style={{ marginBottom: '6px' }}>Your usual: {p.usual == null ? '–' : p.usual.toLocaleString('en-NZ', { maximumFractionDigits: p.measure.digits })}{p.measure.unit ? ` ${p.measure.unit}` : ''} · {p.measure.better === 'higher' ? 'higher' : 'lower'} is better</div>
          <div class="section-label">Day of the week</div>
          <Bars p={p} bars={p.weekdays} />
          <div class="section-label" style={{ marginTop: '12px' }}>Season</div>
          <Bars p={p} bars={p.seasons} />
        </Card>
      )}
    </div>
  );
}
