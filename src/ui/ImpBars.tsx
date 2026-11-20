import { IMPORTANCE_LABEL, type Importance } from '../calc/importance';

/** Three bars: all filled for high, two for medium, one for low. */
export function ImpBars({ level, warn }: { level: Importance; warn?: boolean }) {
  const n = level === 'high' ? 3 : level === 'medium' ? 2 : 1;
  return (
    <span class={`imp-bars${warn ? ' warn' : ''}`} role="img" aria-label={`${IMPORTANCE_LABEL[level]} importance`}>
      {[0, 1, 2].map((i) => <i key={i} class={i < n ? 'on' : ''} />)}
    </span>
  );
}

