import { useApp } from '../state';
import { findingHref } from './Findings';
import { findingNews } from './useFindings';

/** Findings that became Confirmed or Faded this week, on Today. */
export function FindingNews() {
  const { model } = useApp();
  if (!model) return null;
  const news = findingNews(model);
  if (!news.length) return null;
  return (
    <div class="card stack" style={{ gap: '8px' }}>
      <div class="section-label">New findings</div>
      {news.map((r) => (
        <a key={r.key} class="between" href={findingHref(r.key)} style={{ color: 'inherit', gap: '10px' }}>
          <span>{r.name}</span>
          <span class={`status-pill ${r.group === 'confirmed' ? 'strong' : ''}`}>{r.group === 'confirmed' ? `Confirmed${r.sure != null ? ` · ${Math.min(99, Math.round(r.sure * 100))}%` : ''}` : 'Faded'}</span>
        </a>
      ))}
    </div>
  );
}
