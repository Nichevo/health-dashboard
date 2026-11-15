import type { ComponentChildren } from 'preact';

export function Tile({ label, value, sub, subClass }: { label: string; value: ComponentChildren; sub?: ComponentChildren; subClass?: string }) {
  return (
    <div class="tile">
      <div class="label">{label}</div>
      <div class="value">{value}</div>
      {sub != null && <div class={`sub ${subClass ?? ''}`}>{sub}</div>}
    </div>
  );
}
