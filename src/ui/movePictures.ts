// Simple side-view (and a few front-view) figures for each move: where you
// start and where you finish, or for holds, the hold and what to avoid.
// Original drawings made from lines and circles. Elbows and knees are worked
// out from the limb lengths unless a pose places them.

type Pt = [number, number];

interface Pose {
  head: Pt;
  sh: Pt;
  hip: Pt;
  /** Near arm and leg (dark). */
  hand?: Pt; elbow?: Pt; eDir?: number;
  foot?: Pt; knee?: Pt; toe?: Pt; kDir?: number;
  /** Far arm and leg (pale), from sh2/hip2 when given. */
  sh2?: Pt; hip2?: Pt;
  hand2?: Pt; elbow2?: Pt; eDir2?: number;
  foot2?: Pt; knee2?: Pt; toe2?: Pt; kDir2?: number;
  /** Front view: both sides dark, a wide torso. */
  front?: boolean;
  /** Dumbbells: x, y, rotation. */
  bell?: [number, number, number][];
  bench?: [number, number, number];
  wall?: number;
  floor?: number;
  arrow?: [number, number, number, number];
  /** Second panel of a hold: what to avoid. */
  avoid?: string;
  /** Words under the picture instead of start and finish. */
  caption?: string;
}

const UA = 21, FA = 20, TH = 31, SH = 30;

function bend(a: Pt, c: Pt, l1: number, l2: number, dir = 1): Pt {
  const dx = c[0] - a[0], dy = c[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const d = Math.min(len, l1 + l2 - 0.01);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const ux = dx / len, uy = dy / len;
  return [a[0] + ux * x - dir * uy * h, a[1] + uy * x + dir * ux * h];
}

const f = (n: number) => n.toFixed(1);
const line = (a: Pt, b: Pt, w: number, c: string) => `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;

type Seg = [Pt, Pt, number];

function limbs(sh: Pt, hip: Pt, hand: Pt | undefined, elbow: Pt | undefined, eDir: number | undefined, foot: Pt | undefined, knee: Pt | undefined, toe: Pt | undefined, kDir: number | undefined): Seg[][] {
  const out: Seg[][] = [];
  if (foot) { const k = knee ?? bend(hip, foot, TH, SH, kDir ?? 1); out.push([[hip, k, 10], [k, foot, 9], ...(toe ? [[foot, toe, 7] as Seg] : [])]); }
  if (hand) { const e = elbow ?? bend(sh, hand, UA, FA, eDir ?? 1); out.push([[sh, e, 8], [e, hand, 7]]); }
  return out;
}

const INK = 'var(--ink-2)', FAR = 'var(--body-muscle)', GROUND = 'var(--line)', HALO = 'var(--card)', BELL = 'var(--accent)', ARROW = 'var(--goal)';

/** SVG markup (inside a 0 -18 200 142 viewBox) for one pose. */
export function poseMarkup(p: Pose, markerId: string): string {
  const fl = p.floor ?? 121;
  let s = `<line x1="4" y1="${fl}" x2="196" y2="${fl}" stroke="${GROUND}" stroke-width="2"/>`;
  if (p.wall != null) s += `<rect x="${p.wall - 6}" y="-4" width="6" height="${fl + 4}" fill="${GROUND}"/>`;
  if (p.bench) s += `<rect x="${p.bench[0]}" y="${p.bench[1]}" width="${p.bench[2]}" height="6" rx="2" fill="${GROUND}"/><line x1="${p.bench[0] + 6}" y1="${p.bench[1]}" x2="${p.bench[0] + 6}" y2="${fl}" stroke="${GROUND}" stroke-width="3"/><line x1="${p.bench[0] + p.bench[2] - 6}" y1="${p.bench[1]}" x2="${p.bench[0] + p.bench[2] - 6}" y2="${fl}" stroke="${GROUND}" stroke-width="3"/>`;
  const far = limbs(p.sh2 ?? p.sh, p.hip2 ?? p.hip, p.hand2, p.elbow2, p.eDir2 ?? p.eDir, p.foot2, p.knee2, p.toe2, p.kDir2 ?? p.kDir);
  const near = limbs(p.sh, p.hip, p.hand, p.elbow, p.eDir, p.foot, p.knee, p.toe, p.kDir);
  const draw = (g: Seg[], c: string, halo: boolean) => (halo ? g.map(([a, b, w]) => line(a, b, w + 4, HALO)).join('') : '') + g.map(([a, b, w]) => line(a, b, w, c)).join('');
  if (p.front) {
    const top: Pt = p.sh2 ? [(p.sh[0] + p.sh2[0]) / 2, p.sh[1]] : p.sh;
    const bot: Pt = p.hip2 ? [(p.hip[0] + p.hip2[0]) / 2, p.hip[1]] : p.hip;
    s += line(top, bot, 22, INK) + `<circle cx="${p.head[0]}" cy="${p.head[1]}" r="9" fill="${INK}"/>`;
    s += [...far, ...near].map((g) => draw(g, INK, true)).join('');
  } else {
    s += far.map((g) => draw(g, FAR, false)).join('');
    s += line(p.hip, p.sh, 15, INK) + `<circle cx="${p.head[0]}" cy="${p.head[1]}" r="9" fill="${INK}"/>`;
    s += near.map((g) => draw(g, INK, true)).join('');
  }
  for (const [x, y, r] of p.bell ?? []) s += `<rect x="${x - 3}" y="${y - 7}" width="6" height="14" rx="2" fill="${BELL}" transform="rotate(${r} ${x} ${y})"/>`;
  if (p.arrow) { const [x1, y1, x2, y2] = p.arrow; s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ARROW}" stroke-width="2.5" stroke-linecap="round" marker-end="url(#${markerId})"/>`; }
  if (p.avoid) s += `<g stroke="${ARROW}" stroke-width="3" stroke-linecap="round"><line x1="178" y1="-10" x2="190" y2="2"/><line x1="190" y1="-10" x2="178" y2="2"/></g>`;
  return `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${ARROW}"/></marker></defs>` + s;
}

const stand: Pose = { head: [101, 12], sh: [100, 28], hip: [100, 57], foot: [100, 117], toe: [113, 120], kDir: -1 };
const standFront: Pose = { front: true, head: [100, 12], sh: [90, 30], sh2: [110, 30], hip: [95, 58], hip2: [105, 58], foot: [93, 118], foot2: [107, 118], kDir: 1, kDir2: -1 };
const squatLow: Pose = { head: [113, 42], sh: [104, 55], hip: [74, 84], foot: [100, 117], toe: [113, 120], kDir: -1 };
const hinge: Pose = { head: [128, 46], sh: [114, 50], hip: [84, 60], foot: [100, 117], toe: [113, 120], kDir: -1 };
const back: Pose = { head: [26, 111], sh: [41, 112], hip: [73, 112], foot: [112, 117], toe: [124, 120], kDir: -1 };
const lungeLow: Pose = { head: [97, 30], sh: [96, 46], hip: [96, 76], knee: [84, 108], foot: [58, 113], toe: [48, 120], foot2: [126, 117], knee2: [126, 82], toe2: [139, 120] };
const fours: Pose = { head: [138, 70], sh: [122, 78], hip: [72, 80], hand: [122, 118], foot: [40, 116], knee: [72, 112], hand2: [124, 118], foot2: [42, 116], knee2: [74, 112] };

export const PICTURES: Record<string, [Pose, Pose]> = {
  pushups: [
    { head: [167, 63], sh: [152, 70], hip: [104, 84], hand: [152, 111], foot: [34, 106], toe: [26, 114], eDir: 1, kDir: 1, floor: 116, arrow: [180, 64, 180, 90] },
    { head: [167, 95], sh: [152, 100], hip: [104, 104], hand: [152, 113], elbow: [135, 99], foot: [34, 108], toe: [26, 115], kDir: 1, floor: 116, arrow: [180, 98, 180, 72] },
  ],
  squats: [{ ...stand, hand: [140, 30], eDir: -1 }, { ...squatLow, hand: [144, 58], eDir: -1, arrow: [50, 58, 50, 88] }],
  situps: [
    { head: [33, 111], sh: [48, 112], hip: [80, 112], hand: [88, 108], foot: [118, 117], toe: [130, 120], kDir: -1 },
    { head: [103, 71], sh: [96, 84], hip: [80, 112], hand: [134, 88], foot: [118, 117], toe: [130, 120], kDir: -1, arrow: [60, 92, 76, 64] },
  ],
  dumbbells: [{ ...stand, hand: [101, 68], eDir: 1, bell: [[101, 71, 90]] }, { ...stand, hand: [113, 33], elbow: [101, 49], bell: [[114, 32, 90]], arrow: [134, 64, 134, 34] }],
  plank: [
    { head: [166, 78], sh: [150, 84], hip: [100, 98], hand: [172, 114], elbow: [150, 113], foot: [32, 110], toe: [24, 116], kDir: 1, floor: 117 },
    { avoid: 'Hips sagging', head: [166, 78], sh: [150, 84], hip: [100, 106], hand: [172, 114], elbow: [150, 113], foot: [32, 110], toe: [24, 116], kDir: 1, floor: 117 },
  ],
  rows: [
    { head: [146, 58], sh: [130, 62], hip: [82, 58], hand: [132, 102], hand2: [150, 88], eDir2: -1, foot: [80, 117], knee: [88, 88], toe: [93, 120], bench: [128, 90, 60], bell: [[132, 105, 0]] },
    { head: [146, 58], sh: [130, 62], hip: [82, 58], hand: [118, 68], elbow: [110, 48], hand2: [150, 88], eDir2: -1, foot: [80, 117], knee: [88, 88], toe: [93, 120], bench: [128, 90, 60], bell: [[118, 71, 0]], arrow: [174, 72, 174, 44] },
  ],
  bridge: [{ ...back, hand: [80, 116] }, { ...back, hip: [68, 92], knee: [100, 86], hand: [80, 116], arrow: [150, 104, 150, 78] }],
  calfraise: [
    { ...stand, hand: [101, 68], eDir: 1 },
    { head: [101, 4], sh: [100, 20], hip: [100, 49], hand: [101, 60], eDir: 1, foot: [104, 110], toe: [114, 120], kDir: -1, arrow: [134, 100, 134, 74] },
  ],
  sideplank: [
    { head: [164, 64], sh: [150, 74], hip: [100, 92], elbow2: [150, 113], hand2: [168, 115], hand: [103, 84], eDir: -1, foot: [32, 112], toe: [26, 118], kDir: 1, floor: 117 },
    { avoid: 'Hips dropping', head: [164, 64], sh: [150, 74], hip: [100, 104], elbow2: [150, 113], hand2: [168, 115], hand: [103, 96], eDir: -1, foot: [32, 112], toe: [26, 118], kDir: 1, floor: 117 },
  ],
  superman: [
    { head: [148, 100], sh: [132, 106], hip: [100, 112], hand: [172, 96], foot: [40, 104], toe: [32, 104], kDir: 1 },
    { avoid: 'Looking up', head: [140, 88], sh: [132, 106], hip: [100, 112], hand: [172, 96], foot: [40, 104], toe: [32, 104], kDir: 1 },
  ],
  press: [{ ...stand, hand: [106, 24], elbow: [104, 48], bell: [[106, 22, 90]] }, { ...stand, hand: [101, -12], bell: [[101, -14, 90]], arrow: [134, 30, 134, 0] }],
  lunges: [{ ...stand, hand: [101, 68], eDir: 1 }, { ...lungeLow, hand: [98, 86], eDir: 1, arrow: [36, 52, 36, 84] }],
  // Dumbbell moves
  goblet: [
    { ...stand, hand: [110, 42], elbow: [104, 49], bell: [[113, 38, 0]] },
    { ...squatLow, hand: [118, 64], elbow: [110, 74], bell: [[121, 60, 0]], arrow: [50, 58, 50, 88] },
  ],
  rdl: [{ ...stand, hand: [101, 68], eDir: 1, bell: [[101, 71, 90]] }, { ...hinge, hand: [116, 90], eDir: 1, bell: [[116, 93, 90]], arrow: [150, 50, 150, 80] }],
  lateral: [
    { ...standFront, hand: [86, 70], hand2: [114, 70], eDir: 1, eDir2: -1, bell: [[86, 72, 0], [114, 72, 0]] },
    { ...standFront, hand: [54, 34], hand2: [146, 34], eDir: -1, eDir2: 1, bell: [[52, 34, 90], [148, 34, 90]], arrow: [36, 64, 36, 38] },
  ],
  reversefly: [
    { ...hinge, hand: [116, 90], eDir: 1, bell: [[116, 93, 90]] },
    { ...hinge, hand: [112, 36], elbow: [116, 32], bell: [[112, 38, 90]], arrow: [150, 90, 150, 60] },
  ],
  floorpress: [
    { ...back, hand: [60, 96], elbow: [58, 116], bell: [[60, 92, 90]] },
    { ...back, hand: [42, 72], bell: [[42, 68, 90]], arrow: [86, 100, 86, 74] },
  ],
  triceps: [
    { ...stand, hand: [90, 20], elbow: [104, 7], bell: [[88, 18, 0]] },
    { ...stand, hand: [101, -12], bell: [[101, -14, 90]], arrow: [134, 30, 134, 0] },
  ],
  hammer: [{ ...stand, hand: [101, 68], eDir: 1, bell: [[101, 71, 0]] }, { ...stand, hand: [113, 33], elbow: [101, 49], bell: [[114, 32, 0]], arrow: [134, 64, 134, 34] }],
  shrugs: [
    { ...standFront, hand: [86, 70], hand2: [114, 70], eDir: 1, eDir2: -1, bell: [[86, 73, 0], [114, 73, 0]] },
    { ...standFront, head: [100, 10], sh: [90, 23], sh2: [110, 23], hand: [86, 63], hand2: [114, 63], eDir: 1, eDir2: -1, bell: [[86, 66, 0], [114, 66, 0]], arrow: [136, 40, 136, 18] },
  ],
  carry: [
    { ...stand, foot: [114, 117], toe: [127, 120], foot2: [86, 117], toe2: [98, 120], kDir2: -1, hand: [101, 68], eDir: 1, bell: [[101, 71, 90]], arrow: [140, 92, 176, 92] },
    { ...standFront, avoid: 'Leaning to one side', head: [94, 13], sh: [84, 32], sh2: [104, 28], hand: [82, 72], hand2: [112, 68], eDir: 1, eDir2: -1, bell: [[82, 75, 0], [112, 71, 0]] },
  ],
  splitsquat: [
    { ...stand, hip: [96, 57], sh: [96, 28], head: [97, 12], foot: [66, 113], toe: [56, 120], kDir: 1, foot2: [126, 117], toe2: [139, 120], kDir2: -1, hand: [97, 68], eDir: 1, bell: [[97, 71, 90]] },
    { ...lungeLow, hand: [98, 86], eDir: 1, bell: [[98, 89, 90]], arrow: [36, 52, 36, 84] },
  ],
  // Body weight
  deadbug: [
    { head: [36, 111], sh: [50, 112], hip: [82, 112], hand: [52, 72], eDir: 1, knee: [82, 82], foot: [112, 84], hand2: [56, 72], knee2: [86, 82], foot2: [116, 84] },
    { head: [36, 111], sh: [50, 112], hip: [82, 112], hand: [52, 72], eDir: 1, knee: [82, 82], foot: [112, 84], hand2: [12, 106], foot2: [142, 106], knee2: [112, 109] },
  ],
  birddog: [
    { ...fours },
    { ...fours, hand: [164, 72], elbow: [143, 74], foot2: [10, 78], knee2: [41, 79] },
  ],
  fastwalk: [
    { ...stand, caption: '3 min easy', foot: [110, 117], toe: [123, 120], foot2: [90, 117], toe2: [102, 120], kDir2: -1, hand: [108, 66], eDir: 1, hand2: [92, 66], eDir2: 1, arrow: [146, 92, 164, 92] },
    { ...stand, caption: '3 min fast', head: [106, 13], sh: [104, 29], foot: [124, 116], toe: [136, 112], foot2: [74, 113], toe2: [83, 121], kDir2: -1, hand: [128, 50], elbow: [112, 48], hand2: [98, 62], elbow2: [88, 44], arrow: [146, 92, 188, 92] },
  ],
  wallsit: [
    { wall: 66, head: [74, 38], sh: [72, 54], hip: [72, 86], knee: [102, 86], foot: [102, 117], toe: [115, 120], hand: [98, 84], eDir: 1 },
    { avoid: 'Hips above knees', wall: 66, head: [74, 22], sh: [72, 38], hip: [72, 68], foot: [102, 117], toe: [115, 120], kDir: -1, hand: [94, 72], eDir: 1 },
  ],
};

export function picturesFor(key: string): [Pose, Pose] | undefined {
  return PICTURES[key];
}
