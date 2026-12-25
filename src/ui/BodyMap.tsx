import type { ComponentChildren } from 'preact';
import type { Muscle } from '../calc/exercises';
import { MUSCLES } from '../calc/exercises';

// An original front-and-back figure with muscle-shaped regions, each shaded by
// how many days it was worked. Muscles not worked get an orange outline so gaps
// stand out. Paths are drawn for one half (centre x = 90) and mirrored.

type Shade = (m: Muscle) => { fill: string; opacity: number; stroke: string };

type Part = [Muscle, string];

const FRONT: Part[] = [
  ['shoulders', 'M60 70 Q44 70 38 84 Q34 98 38 112 Q46 104 52 96 Q58 84 68 74 Z'],
  ['chest', 'M88 76 L70 74 Q60 82 55 98 Q58 112 72 116 Q84 116 88 110 Z'],
  ['biceps', 'M38 116 Q32 128 32 142 Q33 154 38 160 Q46 154 50 140 Q52 124 50 110 Q44 110 38 116 Z'],
  ['forearms', 'M33 166 Q26 184 25 204 Q26 216 29 224 L37 224 Q42 206 46 190 Q49 176 46 164 Q40 162 33 166 Z'],
  ['abs', 'M88 120 L77 120 Q75 150 76 178 Q78 196 88 204 Z'],
  ['obliques', 'M73 120 Q64 122 58 130 Q59 156 61 180 Q66 192 74 192 Q71 160 73 120 Z'],
  ['quads', 'M84 218 Q72 208 61 204 Q55 228 56 256 Q58 280 66 296 L80 296 Q85 274 86 246 Z'],
  ['traps', 'M82 58 Q74 64 62 68 Q72 72 82 70 Q85 64 86 60 Z'],
  ['calves', 'M66 306 Q56 322 57 342 Q59 360 64 368 L72 366 Q71 340 74 312 Z'],
];
/** Lines across the abs, drawn in the card colour. */
const AB_LINES = [ // ab segments, drawn in card colour
  'M77 140 L88 141', 'M76 160 L88 161', 'M77 180 L88 182',
];
const BACK: Part[] = [
  ['traps', 'M90 50 Q86 60 74 64 Q64 66 58 70 Q72 76 80 92 Q86 112 90 132 Z'],
  ['reardelts', 'M58 72 Q44 70 38 84 Q34 98 38 112 Q46 104 52 96 Q56 86 64 78 Z'],
  ['upperback', 'M78 92 Q72 82 62 80 Q56 90 60 102 Q70 104 82 104 Z'],
  ['lats', 'M60 106 Q56 120 58 140 Q62 162 72 180 Q80 172 84 154 Q86 132 84 108 Q72 108 60 106 Z'],
  ['triceps', 'M38 116 Q32 128 32 142 Q33 154 38 160 Q46 154 50 140 Q52 124 50 110 Q44 110 38 116 Z'],
  ['forearms', 'M33 166 Q26 184 25 204 Q26 216 29 224 L37 224 Q42 206 46 190 Q49 176 46 164 Q40 162 33 166 Z'],
  ['lowerback', 'M88 140 Q86 160 78 184 Q82 194 90 196 Z'],
  ['glutes', 'M90 200 Q76 194 63 202 Q56 220 60 236 Q74 246 90 240 Z'],
  ['hamstrings', 'M86 246 Q72 248 60 242 Q55 262 58 280 Q62 294 70 300 L80 300 Q86 276 86 246 Z'],
  ['calves', 'M80 306 Q66 306 61 320 Q59 340 66 354 L80 356 Q86 332 80 306 Z'],
];
/** Left half of the body outline, from the top of the head to the centre line. */
const HALF_OUTLINE =
  'M90 8 Q72 8 72 30 Q72 46 80 54 L80 60 Q70 64 58 68 Q40 70 36 86 Q30 104 31 126 Q28 146 31 162 Q24 182 23 204 Q22 220 26 232 Q28 246 34 244 Q38 238 37 226 Q44 206 48 186 Q52 170 50 156 Q54 140 54 120 Q56 138 58 160 Q60 180 58 196 Q52 224 54 256 Q56 284 60 300 Q56 324 58 346 Q60 364 60 372 Q54 380 62 382 L72 382 Q74 372 72 362 Q72 340 76 316 Q80 300 82 290 Q86 262 87 234 L88 220 L90 220 Z';

function Half({ cx, children }: { cx: number; children: ComponentChildren }) {
  return (
    <>
      <g transform={`translate(${cx - 90} 0)`}>{children}</g>
      <g transform={`translate(${cx + 90} 0) scale(-1 1)`}>{children}</g>
    </>
  );
}

function Figure({ cx, parts, lines = [], shade }: { cx: number; parts: Part[]; lines?: string[]; shade: Shade }) {
  return (
    <g>
      <Half cx={cx}><path d={HALF_OUTLINE} fill="var(--body)" stroke="var(--body)" stroke-width={1} /></Half>
      <Half cx={cx}>
        {parts.map(([m, d]) => {
          const s = shade(m);
          return <path key={m + d.slice(0, 8)} d={d} fill={s.fill} fill-opacity={s.opacity} stroke={s.stroke} stroke-width={s.stroke === 'var(--goal)' ? 1.4 : 1.2} stroke-linejoin="round"><title>{MUSCLES[m]}</title></path>;
        })}
        {lines.map((d) => <path key={d} d={d} stroke="var(--card)" stroke-width={1.4} fill="none" />)}
      </Half>
    </g>
  );
}

/** Shade by days worked (0, 1, 2, 3+); `full` days counts as fully shaded. */
export function dayShade(days: Map<Muscle, number>, full = 3, walked: Muscle[] = []): Shade {
  return (m) => {
    const n = days.get(m) ?? 0;
    if (!n && walked.includes(m)) return { fill: 'var(--accent)', opacity: 0.4, stroke: 'var(--card)' };
    if (!n) return { fill: 'var(--body-muscle)', opacity: 1, stroke: 'var(--goal)' };
    return { fill: 'var(--good)', opacity: Math.min(1, 0.3 + 0.7 * (Math.min(n, full) - 1) / Math.max(1, full - 1)), stroke: 'var(--card)' };
  };
}

/** Highlights the given muscles (main ones darker), others plain. */
export function highlightShade(main: Muscle[]): Shade {
  return (m) => {
    const i = main.indexOf(m);
    if (i < 0) return { fill: 'var(--body-muscle)', opacity: 1, stroke: 'var(--card)' };
    return { fill: 'var(--accent)', opacity: i < 2 ? 1 : 0.45, stroke: 'var(--card)' };
  };
}

export function BodyMap({ shade, label, height = 320 }: { shade: Shade; label: string; height?: number }) {
  return (
    <svg viewBox="0 0 380 410" role="img" aria-label={label} style={{ width: '100%', maxWidth: '420px', height: 'auto', maxHeight: `${height}px`, display: 'block', margin: '0 auto' }}>
      <Figure cx={95} parts={FRONT} lines={AB_LINES} shade={shade} />
      <Figure cx={285} parts={BACK} shade={shade} />
      <text x={95} y={402} font-size={11} fill="var(--muted)" text-anchor="middle" font-weight={600}>FRONT</text>
      <text x={285} y={402} font-size={11} fill="var(--muted)" text-anchor="middle" font-weight={600}>BACK</text>
    </svg>
  );
}
