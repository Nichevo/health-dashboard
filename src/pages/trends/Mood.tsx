import { useApp } from '../../state';
import { besideMood, FINDINGS_FROM, type Unit } from '../../calc/moodTime';
import { MOOD_OUTCOME } from '../../calc/testEngine';
import { addDays, todayIso } from '../../data/dates';
import { timeGroups } from '../../data/timeSpent';
import { LineChart } from '../../ui/LineChart';
import { eventBands } from '../../ui/bands';
import { hoursMin } from '../../ui/format';
import { WhatChangesLink } from '../WhatChanges';
import { Card, RangePicker, useChartRange } from './common';

// Your mood from LifeHelper over time, above your high-stress minutes, and what
// the better and lower days looked like while Findings still has too few days.

const GROUPS_SHOWN = 6;
export const inUnit = (v: number, unit: Unit) => (unit === 'time' ? hoursMin(v) : unit === 'mood' ? v.toFixed(1) : Math.round(v).toLocaleString('en-NZ'));

/** Said under every early look. */
export function EarlyNote({ days }: { days: number }) {
  return <>{days < FINDINGS_FROM ? `An early look: with ${days} days, differences are often luck. Findings starts checking them properly at about ${FINDINGS_FROM} days.` : 'Side by side only. Findings checks which differences hold up.'}</>;
}

export function MoodTopic() {
  const { model } = useApp();
  const range = useChartRange('1M');
  if (!model) return null;
  const { moods } = model;
  if (!moods.length) return <div class="card muted">No mood from LifeHelper yet. Connect it under <a href="#/setup">Settings › Mood and stress, with LifeHelper</a>, and turn on mood sharing in LifeHelper on your PC.</div>;
  const today = todayIso();
  const from = range.from(today);
  const shown = moods.filter((m) => m.date >= from);
  const points = shown.map((m, i) => {
    const week = moods.filter((x) => x.date > addDays(m.date, -7) && x.date <= m.date).map((x) => x.mood);
    return { date: m.date, dot: m.mood, line: week.reduce((a, b) => a + b, 0) / week.length, breakBefore: i > 0 && shown[i - 1].date < addDays(m.date, -7) };
  });
  const start = shown[0]?.date;
  const stress = start ? model.oura.days.filter((d) => d.date >= start && d.date <= today && d.stressMin != null).map((d) => ({ date: d.date, dot: d.stressMin })) : [];
  const over = moods.filter((m) => m.date < today).length;
  const beside = besideMood(model.byDate, today, timeGroups(model.timeSpent).slice(0, GROUPS_SHOWN));
  return (
    <div class="stack">
      <RangePicker id={range.id} setId={range.setId} />
      <Card title="Mood" note="The day's average of what you log in LifeHelper, 1 to 5, higher is better. The line is the 7-day average. Today can still change.">
        {points.length ? <LineChart label="Mood from LifeHelper over time" points={points} height={170} bands={eventBands(model.lifeEvents)} /> : <div class="small muted">No mood in this range.</div>}
      </Card>
      {stress.length > 0 && (
        <Card title="High stress, the same days" note="High-stress minutes from your Oura ring.">
          <LineChart label="High-stress minutes on the same days" points={stress} height={140} unit="min" format={(n) => String(Math.round(n))} bands={eventBands(model.lifeEvents)} />
        </Card>
      )}
      <Card title="Your better and lower days" note={beside.length > 0 && <>Your days split in two by mood. <EarlyNote days={over} /></>}>
        {beside.length ? (
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>On average</th><th class="num">Better mood</th><th class="num">Lower mood</th></tr></thead>
              <tbody>{beside.map((r) => <tr key={r.label}><td>{r.label}</td><td class="num"><b>{inUnit(r.split.high, r.unit)}</b></td><td class="num">{inUnit(r.split.low, r.unit)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <div class="small muted">This compares sleep, stress, steps and time spent on your better and lower days. It needs at least 3 of each, with different moods; you have {over} finished {over === 1 ? 'day' : 'days'} so far.</div>}
      </Card>
      {over >= FINDINGS_FROM && <WhatChangesLink outcome={MOOD_OUTCOME} />}
    </div>
  );
}
