import type { Muscle } from '../calc/exercises';
import { MUSCLES } from '../calc/exercises';

// A simple front-and-back figure made of ovals, each muscle shaded by how many
// days it was worked. Muscles not worked get an orange outline so gaps stand out.

type Shade = (m: Muscle) => { fill: string; opacity: number; stroke: string };

const BASE = 'var(--grid)';

function Oval({ cx, cy, rx, ry, m, shade }: { cx: number; cy: number; rx: number; ry: number; m?: Muscle; shade?: Shade }) {
  if (!m || !shade) return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={BASE} />;
  const s = shade(m);
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={s.fill} fill-opacity={s.opacity} stroke={s.stroke} stroke-width={1.5}><title>{MUSCLES[m]}</title></ellipse>;
}

function Silhouette({ cx }: { cx: number }) {
  return (
    <g>
      <ellipse cx={cx} cy={26} rx={13} ry={15} fill={BASE} />
      <rect x={cx - 6} y={38} width={12} height={12} fill={BASE} />
      <path d={`M${cx - 36} 58 Q${cx} 48 ${cx + 36} 58 L${cx + 30} 112 L${cx + 26} 156 L${cx - 26} 156 L${cx - 30} 112 Z`} fill={BASE} />
      {[-1, 1].map((sx) => (
        <g key={sx}>
          <ellipse cx={cx + sx * 46} cy={100} rx={9} ry={22} fill={BASE} />
          <ellipse cx={cx + sx * 52} cy={140} rx={7} ry={22} fill={BASE} />
          <ellipse cx={cx + sx * 55} cy={168} rx={6} ry={8} fill={BASE} />
          <ellipse cx={cx + sx * 14} cy={196} rx={14} ry={40} fill={BASE} />
          <ellipse cx={cx + sx * 15} cy={258} rx={9} ry={30} fill={BASE} />
          <ellipse cx={cx + sx * 17} cy={292} rx={8} ry={5} fill={BASE} />
        </g>
      ))}
    </g>
  );
}

function Front({ cx, shade }: { cx: number; shade: Shade }) {
  const abs = shade('abs');
  return (
    <g>
      <Silhouette cx={cx} />
      {[-1, 1].map((sx) => (
        <g key={sx}>
          <Oval cx={cx + sx * 37} cy={68} rx={10} ry={11} m="shoulders" shade={shade} />
          <Oval cx={cx + sx * 15} cy={80} rx={15} ry={11} m="chest" shade={shade} />
          <Oval cx={cx + sx * 46} cy={100} rx={7} ry={16} m="biceps" shade={shade} />
          <Oval cx={cx + sx * 52} cy={140} rx={5.5} ry={17} m="forearms" shade={shade} />
          <Oval cx={cx + sx * 23} cy={120} rx={6} ry={18} m="obliques" shade={shade} />
          <Oval cx={cx + sx * 14} cy={196} rx={11} ry={32} m="quads" shade={shade} />
        </g>
      ))}
      <rect x={cx - 12} y={94} width={24} height={54} rx={7} fill={abs.fill} fill-opacity={abs.opacity} stroke={abs.stroke} stroke-width={1.5}><title>{MUSCLES.abs}</title></rect>
    </g>
  );
}

function Back({ cx, shade }: { cx: number; shade: Shade }) {
  const traps = shade('traps');
  const low = shade('lowerback');
  return (
    <g>
      <Silhouette cx={cx} />
      <path d={`M${cx - 22} 60 Q${cx} 50 ${cx + 22} 60 L${cx} 96 Z`} fill={traps.fill} fill-opacity={traps.opacity} stroke={traps.stroke} stroke-width={1.5}><title>{MUSCLES.traps}</title></path>
      {[-1, 1].map((sx) => (
        <g key={sx}>
          <Oval cx={cx + sx * 37} cy={68} rx={10} ry={11} m="reardelts" shade={shade} />
          <Oval cx={cx + sx * 12} cy={84} rx={9} ry={10} m="upperback" shade={shade} />
          <Oval cx={cx + sx * 21} cy={112} rx={9} ry={20} m="lats" shade={shade} />
          <Oval cx={cx + sx * 46} cy={100} rx={7} ry={16} m="triceps" shade={shade} />
          <Oval cx={cx + sx * 52} cy={140} rx={5.5} ry={17} m="forearms" shade={shade} />
          <Oval cx={cx + sx * 12} cy={166} rx={12} ry={12} m="glutes" shade={shade} />
          <Oval cx={cx + sx * 14} cy={208} rx={10} ry={26} m="hamstrings" shade={shade} />
          <Oval cx={cx + sx * 15} cy={256} rx={7.5} ry={22} m="calves" shade={shade} />
        </g>
      ))}
      <rect x={cx - 9} y={130} width={18} height={20} rx={5} fill={low.fill} fill-opacity={low.opacity} stroke={low.stroke} stroke-width={1.5}><title>{MUSCLES.lowerback}</title></rect>
    </g>
  );
}

/** Shade by days worked (0, 1, 2, 3+); `full` days counts as fully shaded. */
export function dayShade(days: Map<Muscle, number>, full = 3): Shade {
  return (m) => {
    const n = days.get(m) ?? 0;
    if (!n) return { fill: 'var(--grid)', opacity: 1, stroke: 'var(--goal)' };
    return { fill: 'var(--good)', opacity: Math.min(1, 0.3 + 0.7 * (Math.min(n, full) - 1) / Math.max(1, full - 1)), stroke: 'none' };
  };
}

/** Highlights the given muscles (main ones darker), others plain. */
export function highlightShade(main: Muscle[]): Shade {
  return (m) => {
    const i = main.indexOf(m);
    if (i < 0) return { fill: 'var(--grid)', opacity: 1, stroke: 'none' };
    return { fill: 'var(--accent)', opacity: i < 2 ? 1 : 0.45, stroke: 'none' };
  };
}

export function BodyMap({ shade, label, height = 320 }: { shade: Shade; label: string; height?: number }) {
  return (
    <svg viewBox="0 0 358 320" role="img" aria-label={label} style={{ width: '100%', maxWidth: '420px', height: 'auto', maxHeight: `${height}px`, display: 'block', margin: '0 auto' }}>
      <Front cx={89} shade={shade} />
      <Back cx={269} shade={shade} />
      <text x={89} y={314} font-size={11} fill="var(--muted)" text-anchor="middle" font-weight={600}>FRONT</text>
      <text x={269} y={314} font-size={11} fill="var(--muted)" text-anchor="middle" font-weight={600}>BACK</text>
    </svg>
  );
}
