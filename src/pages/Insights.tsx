import { useApp } from '../state';
import { StatusBar } from '../ui/StatusBar';
import { LearnCard } from './TodayParts';
import { TOPICS } from './Trends';
import { IconPlus } from '../ui/icons';

// The Insights tab: one place for "what is working". New findings, running
// tests and early warnings first, then every Trends topic, then the Tests
// lists. Each opens the same page as before.

export function InsightsPage() {
  const { model } = useApp();
  const groups = ['Body', 'Food'] as const;
  return (
    <div class="page" style={{ maxWidth: '900px' }}>
      <h1>Insights</h1>
      <StatusBar />
      {model && <LearnCard model={model} />}
      {groups.map((g) => (
        <div key={g} class="stack" style={{ gap: '8px' }}>
          <div class="section-label">{g}</div>
          <div class="insight-grid">
            {TOPICS.filter((t) => t.group === g).map((t) => <a key={t.id} class="insight-tile" href={`#/trends/${t.id}`}>{t.label}</a>)}
          </div>
        </div>
      ))}
      <div class="card">
        <div class="card-title"><h2>Tests</h2><a class="btn small-btn" href="#/tests/new"><IconPlus />New test</a></div>
        <a class="ex-move" href="#/tests"><b style={{ flex: 1 }}>Findings</b><span class="small muted">automatic, from your history ›</span></a>
        <a class="ex-move" href="#/tests?experiments"><b style={{ flex: 1 }}>Experiments</b><span class="small muted">planned on and off days ›</span></a>
        <a class="ex-move" href="#/tests?focused"><b style={{ flex: 1 }}>Focused tests</b><span class="small muted">things you change on purpose ›</span></a>
      </div>
    </div>
  );
}
