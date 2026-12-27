// What you write under an activity comes back: "Mow lawn", "Washing, Vacuum".
// The parts you've written before are offered as buttons, so a day is a tap or
// two instead of typing.

/** The parts of a note: what's between commas or on lines of their own. */
export const partsOf = (text: string) => text.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Letters to change, add or take out to get from one to the other. */
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The same thing, give or take a slip of the finger. Other numbers are other things. */
export function samePart(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  if (x === y) return true;
  const short = Math.min(x.length, y.length);
  if (short < 6 || x.replace(/\D/g, '') !== y.replace(/\D/g, '')) return false;
  return apart(x, y) <= (short < 10 ? 1 : 2);
}

/** The parts you've written most, best first, each the way you usually write it. Ones from lately win from old ones. */
export function usualParts(notes: string[], most = 8): string[] {
  const found: { ways: Map<string, number>; n: number; score: number }[] = [];
  notes.forEach((note, i) => {
    for (const p of partsOf(note)) {
      // A whole sentence is a note about that day only.
      if (p.length > 40) continue;
      let f = found.find((x) => [...x.ways.keys()].some((w) => samePart(w, p)));
      if (!f) found.push((f = { ways: new Map(), n: 0, score: 0 }));
      f.ways.set(p, (f.ways.get(p) ?? 0) + 1);
      f.n++;
      f.score += 0.5 + (i + 1) / notes.length;
    }
  });
  const often = found.filter((f) => f.n > 1);
  return (often.length >= 3 ? often : found).sort((a, b) => b.score - a.score).slice(0, most)
    .map((f) => [...f.ways].sort((a, b) => b[1] - a[1])[0][0]);
}

/** The note with a part put in, or taken out when it was there. */
export function togglePart(note: string, part: string): string {
  const parts = partsOf(note);
  const rest = parts.filter((p) => !samePart(p, part));
  if (rest.length < parts.length) return rest.join(', ');
  return note.trim() ? `${note.trim().replace(/[,;]$/, '')}, ${part}` : part;
}
