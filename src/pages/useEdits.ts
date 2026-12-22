import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * What you've typed or tapped in a form, on top of the values from the sheet.
 * Only the fields you touched are held, so a refresh can bring in new values
 * for the rest without wiping what you're part way through, and only those
 * fields are saved. `scope` is what the form is for (a day, say): changing it
 * starts afresh. `loadedAt` is when the sheet copy on screen was read.
 *
 * After `saved()` the edits stay on show until a copy of the sheet read since
 * then arrives, so a saved value never flickers back to the old one.
 */
export function useEdits<T>(scope: string, loadedAt: number) {
  const [held, setHeld] = useState<{ scope: string; edits: Record<string, T> }>({ scope, edits: {} });
  const sent = useRef<{ at: number; edits: Record<string, T> } | null>(null);
  const edits = held.scope === scope ? held.edits : {};
  useEffect(() => {
    const s = sent.current;
    if (!s || loadedAt <= s.at) return;
    sent.current = null;
    // Anything changed again since the save is still yours to save.
    setHeld((h) => ({ ...h, edits: Object.fromEntries(Object.entries(h.edits).filter(([k, v]) => !(k in s.edits) || s.edits[k] !== v)) }));
  }, [loadedAt]);
  return {
    edits,
    edit: (more: Record<string, T>) => setHeld((h) => ({ scope, edits: { ...(h.scope === scope ? h.edits : {}), ...more } })),
    saved: () => { sent.current = { at: Date.now(), edits }; },
  };
}
