import type { ComponentChildren } from 'preact';
import { WHERE_LABEL, type Where } from '../calc/normal';

export function Tile({ label, value, sub, subClass, chip }: { label: string; value: ComponentChildren; sub?: ComponentChildren; subClass?: string; chip?: ComponentChildren }) {
  return (
    <div class="tile">
      <div class="label">{label}</div>
      <div class="value">{value}{chip}</div>
      {sub != null && <div class={`sub ${subClass ?? ''}`}>{sub}</div>}
    </div>
  );
}

/** "Usual / Low for you / High for you" against your normal range; green or orange when one way is better. */
export function WhereChip({ where, better, lo, hi, format = (n) => n.toFixed(0) }: { where: Where; better?: 'high' | 'low'; lo?: number; hi?: number; format?: (n: number) => string }) {
  const tone = where === 'usual' || !better ? '' : where === better ? ' good' : ' bad';
  const title = lo != null && hi != null ? `Your usual range: ${format(lo)}–${format(hi)}` : undefined;
  return <span class={`where-chip${tone}`} title={title}>{WHERE_LABEL[where]}</span>;
}
