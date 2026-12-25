import { useMemo, useState } from 'preact/hooks';
import type { Model } from '../data/store';
import { todayIso, weekStart } from '../data/dates';
import { GROUPS, dailyLoad, groupLoads, walkLoad, weeklyLoad, type Group, type LoadWord } from '../calc/trainingLoad';
import { SeriesChart } from '../ui/SeriesChart';
import { fmt } from '../ui/format';
import { Card, dayX, xDate } from './trends/common';

// Exercise > Load: work per muscle group in the last 7 days against your usual
// week, and week by week for one group.

const WORD: Record<LoadWord, string> = {
  none: 'Not worked', walk: 'Walking only, no leg moves logged', less: 'Well under your usual', usual: 'About your usual', more: 'Well over your usual', new: 'No usual yet',
};

export function TrainingLoad({ model }: { model: Model }) {
  const today = todayIso();
  const [group, setGroup] = useState<Group>('Chest');
  const load = useMemo(() => dailyLoad(model.exercise), [model.exercise]);
  const walks = useMemo(() => walkLoad(model.exercise), [model.exercise]);
  if (!load.size && !walks.size) return <div class="card muted">Nothing to add up yet. Save a session and it shows here.</div>;
  const rows = groupLoads(load, today, walks);
  const top = Math.max(1, ...rows.map((r) => Math.max(r.last7, r.usual ?? 0)));
  const weeks = weeklyLoad(load, group, today);
  const walkWeeks = weeklyLoad(walks, group, today);
  const hasWalks = walkWeeks.some((w) => w.v > 0);
  const monday = weekStart(today);
  return (
    <>
      <Card title="Work per muscle group, last 7 days" note="1 session = your level done once. A move counts in full for its main muscle group and by half for the groups it helps with. A day at your walking target adds half a session to Legs, shown lighter. The line on each bar is your average week over the 4 weeks before.">
        <div class="stack" style={{ gap: '12px' }}>
          {rows.map((r) => (
            <div key={r.group} class="load-row">
              <div class="between"><b>{r.group}</b><span class="small">{fmt(r.last7, 1)} sessions{r.usual != null ? <span class="muted"> · usual {fmt(r.usual, 1)}</span> : null}</span></div>
              <div class="load-bar" role="img" aria-label={`${r.group}: ${fmt(r.last7, 1)} sessions${r.usual != null ? `, usual ${fmt(r.usual, 1)}` : ''}${r.walk7 > 0 ? `, ${fmt(r.walk7, 1)} of it from walking` : ''}`}>
                {r.walk7 > 0 && <span class="load-fill walk" style={{ width: `${(r.last7 / top) * 100}%` }} />}
                <span class={`load-fill ${r.word}`} style={{ width: `${((r.last7 - r.walk7) / top) * 100}%` }} />
                {r.usual != null && <span class="load-usual" style={{ left: `${(r.usual / top) * 100}%` }} />}
              </div>
              <div class={`small ${r.word === 'more' ? 'warn-ink' : 'muted'}`}>{WORD[r.word]}{r.walk7 > 0 && r.word !== 'walk' ? ` · ${fmt(r.walk7, 1)} from walking` : ''}</div>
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
          series={[{ name: hasWalks ? 'Leg moves' : group, tone: 's1', kind: 'bars', points: weeks.map((w) => ({ x: dayX(w.week), y: w.v, faded: w.week === monday })) },
            ...(hasWalks ? [{ name: 'Walking', tone: 's2' as const, kind: 'bars' as const, points: walkWeeks.map((w) => ({ x: dayX(w.week), y: w.v, faded: w.week === monday })) }] : [])]}
          stack={hasWalks}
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
