import { useState } from 'preact/hooks';
import { PIN_LABEL, type Pin, type PinKind } from '../calc/pins';

// Pin marks along the bottom of a chart, a key that hides or shows each kind
// (remembered on this device), and the pins for the day being read.

const KEY = 'hd.pins.hidden';
const KINDS: PinKind[] = ['note', 'tag', 'supp'];

function loadHidden(): PinKind[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as PinKind[]; } catch { return []; }
}

export function usePinFilter(pins: Pin[]): { shown: Pin[]; hidden: PinKind[]; toggle: (k: PinKind) => void } {
  const [hidden, setHidden] = useState<PinKind[]>(loadHidden);
  const toggle = (k: PinKind) => {
    const next = hidden.includes(k) ? hidden.filter((h) => h !== k) : [...hidden, k];
    setHidden(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* fine: lasts for this visit */ }
  };
  return { shown: pins.filter((p) => !hidden.includes(p.kind)), hidden, toggle };
}

const Shape = ({ kind, x, y }: { kind: PinKind; x: number; y: number }) =>
  kind === 'note' ? <path class="pin note" d={`M${x - 3.5},${y + 3}L${x},${y - 3.5}L${x + 3.5},${y + 3}Z`} />
  : kind === 'tag' ? <circle class="pin tag" cx={x} cy={y} r={3} />
  : <path class="pin supp" d={`M${x},${y - 4}L${x + 3.5},${y}L${x},${y + 4}L${x - 3.5},${y}Z`} />;

/** Marks for pins inside the chart's x range, stacked by kind just above the axis. */
export function PinMarks({ pins, x0, x1, sx, bottom }: { pins: Pin[]; x0: number; x1: number; sx: (x: number) => number; bottom: number }) {
  const seen = new Set<string>();
  return (
    <g class="pins">
      {pins.map((p) => {
        if (p.x < x0 - 0.5 || p.x > x1 + 0.5) return null;
        const k = `${p.x}${p.kind}`;
        if (seen.has(k)) return null;
        seen.add(k);
        const y = bottom - 5 - KINDS.indexOf(p.kind) * 8;
        return <Shape key={k} kind={p.kind} x={sx(p.x)} y={y} />;
      })}
    </g>
  );
}

export function PinKey({ pins, hidden, toggle }: { pins: Pin[]; hidden: PinKind[]; toggle: (k: PinKind) => void }) {
  const kinds = KINDS.filter((k) => pins.some((p) => p.kind === k));
  if (!kinds.length) return null;
  return (
    <div class="legend pin-key">
      {kinds.map((k) => (
        <button key={k} class={`pin-toggle${hidden.includes(k) ? ' off' : ''}`} aria-pressed={hidden.includes(k) ? 'false' : 'true'} onClick={() => toggle(k)}>
          <svg width="10" height="10" viewBox="-5 -5 10 10" aria-hidden="true"><Shape kind={k} x={0} y={0} /></svg>
          {PIN_LABEL[k]}
        </button>
      ))}
    </div>
  );
}
