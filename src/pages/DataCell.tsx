import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DailyColumn, Typed } from '../data/dailyNumbers';
import { showCell } from '../data/dailyNumbers';

/**
 * One cell to type in. What you're typing stays yours until you leave the
 * cell, also when fresh numbers come in meanwhile. Something that can't be
 * right stays on show in red and isn't saved.
 */
export function CellInput({ c, text: held, label, save, onBad, ...at }: {
  c: DailyColumn; text: string; label: string; save: (text: string) => Typed; onBad?: (why: string | undefined) => void;
  'data-r'?: number; 'data-c'?: number; class?: string; id?: string;
}) {
  // A box has no room for line breaks and drops them. Left in here, looking at a comment would count as changing it.
  const text = held.replace(/\s*[\r\n]+\s*/g, ' ');
  const box = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState<string>();
  const say = (why: string | undefined) => { if (why !== bad) { setBad(why); onBad?.(why); } };
  /** Saved from here, but not back in `text` yet. */
  const sent = useRef<string>();
  useLayoutEffect(() => {
    const el = box.current!;
    if (document.activeElement !== el || el.value === el.dataset.was) { el.value = text; say(undefined); }
    el.dataset.was = text;
    sent.current = undefined;
  }, [text]);
  const done = () => {
    const el = box.current;
    // Gone already: what was in it was saved on the way out (below).
    if (!el) return;
    if (el.value === text || el.value === sent.current) { say(undefined); return; }
    const got = save(el.value);
    if (got.ok) sent.current = el.value = showCell(c, got.raw);
    say(got.ok ? undefined : got.why);
  };
  // Going to another day or page while typing keeps what you typed.
  const leave = useRef<() => void>();
  leave.current = () => { const el = box.current; if (el && el.value !== text && el.value !== sent.current) save(el.value); };
  useLayoutEffect(() => () => leave.current!(), []);
  const number = c.kind === 'number' || c.kind === 'percent';
  return (
    <input
      {...at} ref={box} type="text" defaultValue={text} aria-label={label} title={bad} aria-invalid={bad ? 'true' : undefined}
      inputMode={number ? 'decimal' : 'text'} enterkeyhint="next" autocomplete="off" autocapitalize={number ? 'off' : 'sentences'} spellcheck={!number}
      onBlur={done}
      // At once, so that a quick first key replaces what's there, and again after a click has put the cursor somewhere.
      onFocus={(e) => { const el = e.currentTarget; el.select(); setTimeout(() => { if (document.activeElement === el && el.value === text) el.select(); }, 0); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { const el = e.currentTarget; el.value = text; say(undefined); el.select(); } }}
    />
  );
}
