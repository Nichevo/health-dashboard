import { useApp } from '../../state';
import { modelPins } from '../../calc/pins';
import { addDays, todayIso } from '../../data/dates';
import { CHECK_ITEMS, answerOf, checkItemsFrom } from '../../data/checkins';
import { LineChart } from '../../ui/LineChart';
import { eventBands } from '../../ui/bands';
import { Card, RangePicker, useChartRange } from './common';
import { CheckInCard } from '../CheckIn';

// How you feel: the morning check-in over time, one chart per item, with a
// 7-day average line. Old eczema and stool records sit here too.

export function FeelTopic() {
  const { model } = useApp();
  const range = useChartRange('1Y');
  if (!model) return null;
  const today = todayIso();
  const from = range.from(today);
  const asked = checkItemsFrom(model.settings.checkinItems);
  // Items asked now, plus any with history in the tab.
  const withData = CHECK_ITEMS.filter((it) => model.checkins.some((c) => answerOf(c, it.key) != null));
  const items = [...asked, ...withData.filter((it) => !asked.some((a) => a.key === it.key))];
  const rows = model.checkins.filter((c) => !from || c.date >= from);
  const tagCounts = new Map<string, number>();
  for (const c of rows) for (const t of c.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  return (
    <div class="stack">
      <CheckInCard model={model} />
      <RangePicker id={range.id} setId={range.setId} />
      {!model.checkins.length && <div class="card muted">No check-ins yet. Tap the check-in above, or long-press the app icon for the shortcut.</div>}
      {items.map((it) => {
        const pts = rows.map((c) => ({ date: c.date, v: answerOf(c, it.key) })).filter((c): c is { date: string; v: number } => c.v != null && !(it.key === 'stool' && c.v === 0));
        if (!pts.length) return null;
        // 7-day average of the days answered in the week up to each day.
        const points = pts.map((c) => {
          const wk = pts.filter((x) => x.date > addDays(c.date, -7) && x.date <= c.date).map((x) => x.v);
          return { date: c.date, dot: c.v, line: wk.reduce((a, b) => a + b, 0) / wk.length };
        });
        const none = it.key === 'stool' ? rows.filter((c) => answerOf(c, 'stool') === 0).length : 0;
        return (
          <Card key={it.key} title={it.label} note={`${it.min} ${it.low.toLowerCase()} to ${it.max} ${it.high.toLowerCase()}. ${pts.length} answers in this range${none ? `, plus ${none} days with none` : ''}.${it.key === 'stool' ? ' Type 4 is ideal.' : ''}`}>
            <LineChart label={`${it.label} over time`} points={points} height={140} goal={it.key === 'stool' ? 4 : null} format={(n) => (Number.isInteger(n) ? n.toFixed(0) : n.toFixed(1))} bands={eventBands(model.lifeEvents)} pins={modelPins(model)} pinKey={false} />
          </Card>
        );
      })}
      {tagCounts.size > 0 && (
        <Card title="Day tags" note="Tags you've used in this range. Each one is read as a habit in Findings once it has 10 tagged days.">
          <div class="chips">{[...tagCounts].sort((a, b) => b[1] - a[1]).map(([t, n]) => <span key={t} class="status-pill">{t} · {n}</span>)}</div>
        </Card>
      )}
    </div>
  );
}
