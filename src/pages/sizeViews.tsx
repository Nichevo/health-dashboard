import { amountText, atLeast, pct, sizeText } from '../calc/effect';

// Size first, then two chances: shared by findings, focused tests and combinations.

/** "+14 min" big, with "likely +6 to +22 min" beside it. */
export function SizeHead({ gap, lo, hi, unit, helps, small }: { gap: number; lo: number; hi: number; unit: string; helps: boolean; small?: boolean }) {
  const tone = small ? 'sz-small' : helps ? 'sz-good' : 'sz-bad';
  return (
    <div class="size-head">
      <span class={`sz ${tone}`}>{sizeText(gap, unit)}</span>
      <span class="small muted">likely {sizeText(lo, unit)} to {sizeText(hi, unit)}</span>
    </div>
  );
}

/** Any effect 99% / At least +10 min 74%, as two bars. */
export function TwoChances({ sure, pNotice, notice, unit, gap, helps }: { sure: number; pNotice: number; notice: number; unit: string; gap: number; helps: boolean }) {
  const sign = gap >= 0 ? '+' : '−';
  return (
    <div class="chances" role="group" aria-label="How sure">
      <span>Any effect</span>
      <div class="cbar" aria-hidden="true"><i class="c-any" style={{ width: `${Math.round(sure * 100)}%` }} /></div>
      <b>{pct(sure)}</b>
      <span>At least {sign}{amountText(notice, unit)}</span>
      <div class="cbar" aria-hidden="true"><i class={pNotice >= 0.8 ? (helps ? 'c-good' : 'c-bad') : pNotice >= 0.2 ? 'c-mid' : 'c-low'} style={{ width: `${Math.max(1, Math.round(pNotice * 100))}%` }} /></div>
      <b>{pct(pNotice)}</b>
    </div>
  );
}

/** How sure the gap is at least each of a few sizes, with the "you'd notice" one in bold. */
export function Ladder({ gap, se, notice, unit, helps }: { gap: number; se: number; notice: number; unit: string; helps: boolean }) {
  const steps = [0, notice / 2, notice, notice * 1.5, notice * 2, notice * 3];
  const sign = gap >= 0 ? '+' : '−';
  return (
    <div class="ladder">
      {steps.map((x, i) => {
        const p = x === 0 ? atLeast({ gap, se }, 0) : atLeast({ gap, se }, x);
        return (
          <div key={i} class={`ladder-row${x === notice ? ' main' : ''}`}>
            <span>{x === 0 ? 'any' : `${sign}${amountText(x, unit)}`}</span>
            <div class="cbar" aria-hidden="true"><i class={x === 0 ? 'c-any' : helps ? 'c-good' : 'c-bad'} style={{ width: `${Math.max(1, Math.round(p * 100))}%`, opacity: x === notice || x === 0 ? 1 : 0.6 }} /></div>
            <b>{pct(p)}</b>
          </div>
        );
      })}
    </div>
  );
}

/** The "what changes this measure" page for an outcome. */
export const helpsHref = (outcome: string) => `#/tests/helps~${encodeURIComponent(outcome)}`;
