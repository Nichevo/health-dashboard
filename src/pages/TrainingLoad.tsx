import { useMemo, useState } from 'preact/hooks';
import type { Model } from '../data/store';
import { addDays, todayIso, weekStart } from '../data/dates';
import { GROUPS, dailyLoad, groupLoads, weeklyLoad, type Group, type LoadWord } from '../calc/trainingLoad';
import { walkMinutes } from '../calc/exerciseModel';
import { SeriesChart } from '../ui/SeriesChart';
import { fmt } from '../ui/format';
import { Card, dayX, xDate } from './trends/common';

// Exercise > Load: work per muscle group in the last 7 days against your usual
// week, and week by week for one group.

const WORD: Record<LoadWord, string> = {
  none: 'Not worked', less: 'Well under your usual', usual: 'About your usual', more: 'Well over your usual', new: 'No usual yet',
};

export function TrainingLoad({ model }: { model: Model }) {
  const today = todayIso();
  const [group, setGroup] = useState<Group>('Chest');
  const load = useMemo(() => dailyLoad(model.exercise), [model.exercise]);
  if (!load.size) return <div class="card muted">Nothing to add up yet. Save a session and it shows here.</div>;
  const rows = groupLoads(load, today);
  const top = Math.max(1, ...rows.map((r) => Math.max(r.last7, r.usual ?? 0)));
  const weeks = weeklyLoad(load, group, today);
  const walk = walkMinutes(model.exercise, addDays(today, -6), today);
  const hasFast = model.exercise.configs.some((c) => c.key === 'fastwalk');
  const monday = weekStart(today);
  return (
    <>
      <Card title="Work per muscle group, last 7 days" note="1 session = your level done once (15 fast minutes for the fast-interval walk). A move counts in full for its main muscle group and by half for the groups it helps with. The line on each bar is your average week over the 4 weeks before.">
        <div class="stack" style={{ gap: '12px' }}>
          {rows.map((r) => (
            <div key={r.group} class="load-row">
              <div class="between"><b>{r.group}</b><span class="small">{fmt(r.last7, 1)} sessions{r.usual != null ? <span class="muted"> · usual {fmt(r.usual, 1)}</span> : null}</span></div>
              <div class="load-bar" role="img" aria-label={`${r.group}: ${fmt(r.last7, 1)} sessions${r.usual != null ? `, usual ${fmt(r.usual, 1)}` : ''}`}>
                <span class={`load-fill ${r.word}`} style={{ width: `${(r.last7 / top) * 100}%` }} />
                {r.usual != null && <span class="load-usual" style={{ left: `${(r.usual / top) * 100}%` }} />}
              </div>
              <div class={`small ${r.word === 'more' ? 'warn-ink' : 'muted'}`}>{WORD[r.word]}</div>
              {r.group === 'Legs' && walk > 0 && (
                <div class="small muted" style={{ marginTop: '2px' }}>
                  Plus {Math.round(walk)} min of walking, not counted: normal walking does little for leg strength. {hasFast ? '15 min of fast-interval walking is one session.' : <a href="#/exercise/move/fastwalk">Fast intervals count ›</a>}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
      <Card title="Week by week" note="The last 12 weeks, counted at today's levels, so doing more over time shows as taller bars. This week is faded until it's over.">
        <div class="chips" style={{ marginBottom: '10px' }}>
          {GROUPS.map((g) => <button key={g} type="button" class="chip" aria-pressed={group === g ? 'true' : 'false'} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
        <SeriesChart
          label={`${group}: sessions each week`}
          series={[{ name: group, tone: 's1', kind: 'bars', points: weeks.map((w) => ({ x: dayX(w.week), y: w.v, faded: w.week === monday })) }]}
          xFormat={xDate}
          xDates
          yFormat={(n) => n.toFixed(n % 1 ? 1 : 0)}
          unit="sessions"
          zero
          height={180}
        />
      </Card>
      <a class="card between" href="#/exercise/map" style={{ color: 'inherit' }}>
        <span><b>Muscle map</b><br /><span class="small muted">See single muscles, and moves that fill the gaps.</span></span>
        <span aria-hidden="true">›</span>
      </a>
    </>
  );
}
