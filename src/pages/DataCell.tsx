import type { RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/** How saving what was typed went: what the cell shows now, or why it isn't saved. */
export type Saved = { ok: true; text: string } | { ok: false; why: string };

/**
 * One cell to type in. What you're typing stays yours until you leave the
 * cell, also when fresh numbers come in meanwhile. Something that can't be
 * right stays on show in red and isn't saved.
 */
export function CellInput({ text: held, label, number, list, likely = '', area, save, onBad, ...at }: {
  text: string; label: string; /** Brings up the number keys on a phone. */ number?: boolean; /** Id of a list with suggestions. */ list?: string;
  /** Shown in grey while the cell is empty, and put in it to correct when you tap it. Left as it is, it isn't saved. */ likely?: string;
  /** A big box for words: Enter starts a new line, and it grows with what's in it. */ area?: boolean;
  save: (text: string) => Saved; onBad?: (why: string | undefined) => void; class?: string; id?: string; placeholder?: string;
}) {
  // A box has no room for line breaks and drops them. Left in here, looking at a comment would count as changing it.
  const text = area ? held.replace(/\r\n?/g, '\n') : held.replace(/\s*[\r\n]+\s*/g, ' ');
  const box = useRef<HTMLInputElement>(null);
  /** The likely number, when that's what was put in the cell on tapping it. */
  const guess = useRef('');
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
  // It came, or got better, while you're in the cell: the weight or the muscle you just left was saved.
  useLayoutEffect(() => {
    const el = box.current!;
    if (!likely || document.activeElement !== el || el.value !== guess.current) return;
    el.value = guess.current = likely;
    el.select();
  }, [likely]);
  const done = () => {
    const el = box.current;
    // Gone already: what was in it was saved on the way out (below).
    if (!el) return;
    if (guess.current && el.value === guess.current) el.value = text;
    guess.current = '';
    if (el.value === text || el.value === sent.current) { say(undefined); return; }
    const got = save(el.value);
    if (got.ok) sent.current = el.value = got.text;
    say(got.ok ? undefined : got.why);
  };
  // Going to another day or page while typing keeps what you typed.
  const leave = useRef<() => void>();
  leave.current = () => { const el = box.current; if (el && el.value !== text && el.value !== sent.current && !(guess.current && el.value === guess.current)) save(el.value); };
  useLayoutEffect(() => () => leave.current!(), []);
  if (area) {
    return (
      <textarea
        class={at.class} id={at.id} ref={box as unknown as RefObject<HTMLTextAreaElement>} rows={3} defaultValue={text} aria-label={label} autocomplete="off"
        onBlur={done} onKeyDown={(e) => { if (e.key === 'Escape') { e.currentTarget.value = text; say(undefined); } }}
      />
    );
  }
  return (
    <input
      {...at} {...(likely ? { placeholder: likely } : {})} ref={box} type="text" defaultValue={text} aria-label={label} title={bad} aria-invalid={bad ? 'true' : undefined} list={list}
      inputMode={number ? 'decimal' : 'text'} enterkeyhint="next" autocomplete="off" autocapitalize={number ? 'off' : 'sentences'} spellcheck={!number}
      onBlur={done}
      // At once, so that a quick first key replaces what's there, and again after a click has put the cursor somewhere.
      onFocus={(e) => { const el = e.currentTarget; if (likely && !el.value) el.value = guess.current = likely; const was = el.value; el.select(); setTimeout(() => { if (document.activeElement === el && el.value === was) el.select(); }, 0); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { const el = e.currentTarget; el.value = text; say(undefined); el.select(); } }}
    />
  );
}
