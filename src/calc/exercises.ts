// The exercise catalogue: what each move works, how to do it well, and how its
// level steps up. Built-in moves log into the Tracking tab's Target/Actual
// columns; added moves log into the Exercise log tab. Walking and steps are
// levels too, read from Oura.

export const MUSCLES = {
  chest: 'Chest',
  shoulders: 'Shoulders',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  abs: 'Abs',
  obliques: 'Sides of the core',
  quads: 'Front of thighs',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  traps: 'Upper back (traps)',
  upperback: 'Upper back',
  lats: 'Lats',
  reardelts: 'Back of shoulders',
  lowerback: 'Lower back',
} as const;
export type Muscle = keyof typeof MUSCLES;

export type Area = 'Chest' | 'Core' | 'Legs' | 'Arms' | 'Back';

export interface MoveInfo {
  key: string;
  name: string;
  area: Area;
  /** Main muscles first. */
  muscles: Muscle[];
  works: string;
  unit: 'reps' | 'min';
  /** Done against the clock (the timer saves straight into it). */
  timed?: boolean;
  cues: string[];
  watch: string[];
  easier: string;
  harder: string;
  /** Uses dumbbells, so a weight ladder makes sense. */
  weighted?: boolean;
  /** Default step and max. */
  step: number;
  max: number;
  /** Lowest level. */
  min: number;
  /** The amount that is one session of training load, when that isn't your level. */
  session?: number;
  /** How much − and + change the amount (default 1 rep or 0.25 min). */
  tap?: number;
}

export const MOVES: MoveInfo[] = [
  {
    key: 'pushups', name: 'Pushups', area: 'Chest', muscles: ['chest', 'shoulders', 'triceps', 'abs'], works: 'Chest, shoulders, back of arms', unit: 'reps',
    cues: ['Hands just wider than shoulders, fingers forward.', 'Body in one straight line from head to heels: squeeze glutes and brace.', 'Lower until your chest is a fist from the floor, elbows about 45° from your sides.', 'Push the floor away and breathe out on the way up.'],
    watch: ['Hips sagging or piking up: drop to the knees version.', 'Elbows flared straight out: tuck them in.'],
    easier: 'Hands on a bench or wall, or from the knees.', harder: 'Slow 3-second lowering, feet on a step, or a pause at the bottom.',
    step: 5, max: 50, min: 5,
  },
  {
    key: 'squats', name: 'Squats', area: 'Legs', muscles: ['quads', 'glutes', 'hamstrings', 'lowerback'], works: 'Front of thighs, glutes', unit: 'reps',
    cues: ['Feet shoulder width, toes turned out a little.', 'Sit back and down as if onto a chair, chest up.', 'Knees follow the line of your toes.', 'Down to thighs level with the floor (or as low as comfortable), then drive up through the heels.'],
    watch: ['Knees caving inwards: push them out.', 'Heels lifting: sit back more, or widen the stance.'],
    easier: 'Squat to a chair and stand back up.', harder: 'Hold a dumbbell at your chest (goblet squat), or a 3-second pause at the bottom.',
    step: 5, max: 60, min: 5,
  },
  {
    key: 'situps', name: 'Situps', area: 'Core', muscles: ['abs'], works: 'Front of core, hip flexors', unit: 'reps',
    cues: ['Knees bent, feet flat.', 'Hands across your chest or lightly by your ears, never pulling the head.', 'Curl up one vertebra at a time, breathe out on the way up.', 'Lower slowly under control.'],
    watch: ['Yanking the neck forward.', 'Using momentum to swing up.'],
    easier: 'Crunches: lift only the shoulders off the floor.', harder: 'Hold a light dumbbell at the chest, or slow 3-second lowering.',
    step: 5, max: 40, min: 5,
  },
  {
    key: 'dumbbells', name: 'Dumbbell curls', area: 'Arms', muscles: ['biceps', 'forearms'], works: 'Front of upper arm (biceps), forearms', unit: 'reps', weighted: true,
    cues: ['Stand tall, slight bend in the knees.', 'Elbows pinned to your sides: only the forearm moves.', 'Up in about 1 second, down in 2 to 3. No swinging.', 'Breathe out on the way up, in on the way down.'],
    watch: ['Leaning back to swing the weight up: the weight is too heavy.', 'Elbows drifting forward: shorten the range or go lighter.'],
    easier: 'One arm at a time, seated, or a lighter weight.', harder: 'Slow 3-second lowering, or hammer grip (thumbs up) for the forearms.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'plank', name: 'Plank', area: 'Core', muscles: ['abs', 'obliques', 'shoulders', 'lowerback'], works: 'Whole core, shoulders', unit: 'min', timed: true,
    cues: ['Elbows under shoulders, forearms flat.', 'Straight line from head to heels, eyes on the floor.', 'Squeeze glutes and pull the belly button in.', 'Breathe steadily; stop when the hips start to drop.'],
    watch: ['Hips sagging: it loads the lower back.', 'Hips piked high: lower them into line.'],
    easier: 'From the knees, or hands on a bench.', harder: 'Lift one foot, or reach one arm forward and swap.',
    step: 0.25, max: 3, min: 0.5,
  },
  // Suggested moves that fill gaps.
  {
    key: 'rows', name: 'Dumbbell rows', area: 'Back', muscles: ['upperback', 'lats', 'reardelts', 'biceps'], works: 'Upper back, lats, back of shoulders', unit: 'reps', weighted: true,
    cues: ['One hand and knee on a bench (or hand on a chair), back flat.', 'Let the dumbbell hang straight down.', 'Pull the elbow back towards your hip, squeezing the shoulder blade.', 'Lower slowly. Count reps per arm.'],
    watch: ['Twisting the body to heave it up.', 'Rounding the back.'],
    easier: 'Lighter weight, or a resistance band.', harder: 'Pause 1 second at the top.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'bridge', name: 'Glute bridge', area: 'Legs', muscles: ['glutes', 'hamstrings', 'lowerback'], works: 'Glutes, hamstrings, lower back', unit: 'reps',
    cues: ['Lie on your back, knees bent, feet flat and hip width.', 'Press through the heels and lift the hips until knees, hips and shoulders line up.', 'Squeeze the glutes at the top for a second.', 'Lower slowly.'],
    watch: ['Arching the lower back at the top: stop when you are in a straight line.'],
    easier: 'Smaller range.', harder: 'One leg at a time, or a dumbbell on the hips.',
    step: 5, max: 40, min: 10,
  },
  {
    key: 'calfraise', name: 'Calf raises', area: 'Legs', muscles: ['calves'], works: 'Calves', unit: 'reps',
    cues: ['Balls of the feet on a step, heels hanging off, hold something for balance.', 'Rise up as high as you can.', 'Lower slowly until the heels drop just below the step.'],
    watch: ['Bouncing at the bottom.'],
    easier: 'On flat floor.', harder: 'One leg at a time, or hold a dumbbell.',
    step: 5, max: 50, min: 10,
  },
  {
    key: 'sideplank', name: 'Side plank', area: 'Core', muscles: ['obliques', 'abs', 'shoulders'], works: 'Sides of the core', unit: 'min', timed: true,
    cues: ['On your side, elbow under the shoulder, feet stacked.', 'Lift the hips so the body is a straight line.', 'Hold, then swap sides. The time is per side.'],
    watch: ['Hips dropping towards the floor.'],
    easier: 'Bottom knee on the floor.', harder: 'Lift the top leg.',
    step: 0.25, max: 2, min: 0.25,
  },
  {
    key: 'superman', name: 'Superman hold', area: 'Back', muscles: ['lowerback', 'glutes', 'upperback'], works: 'Lower back, glutes', unit: 'min', timed: true,
    cues: ['Lie face down, arms reaching forward.', 'Lift arms, chest and legs a few centimetres off the floor.', 'Keep the neck long, eyes down. Breathe.'],
    watch: ['Cranking the head up.'],
    easier: 'Lift only the arms, or only the legs.', harder: 'Longer holds.',
    step: 0.25, max: 2, min: 0.25,
  },
  {
    key: 'press', name: 'Shoulder press', area: 'Arms', muscles: ['shoulders', 'triceps', 'traps'], works: 'Shoulders, back of arms', unit: 'reps', weighted: true,
    cues: ['Seated or standing, dumbbells at shoulder height, palms forward.', 'Brace the core and press straight up without arching.', 'Lower to shoulder height under control.'],
    watch: ['Leaning back to push.'],
    easier: 'One arm at a time, lighter weight.', harder: 'Standing, slower lowering.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'lunges', name: 'Reverse lunges', area: 'Legs', muscles: ['quads', 'glutes', 'hamstrings'], works: 'Thighs, glutes, balance', unit: 'reps',
    cues: ['Step one foot back and lower until both knees are near 90°.', 'Front knee over the ankle, torso upright.', 'Push through the front heel to stand. Count reps per leg.'],
    watch: ['Front knee shooting past the toes.'],
    easier: 'Hold a chair for balance, shorter range.', harder: 'Hold dumbbells.',
    step: 2, max: 20, min: 6,
  },
  // More dumbbell moves.
  {
    key: 'goblet', name: 'Goblet squat', area: 'Legs', muscles: ['quads', 'glutes', 'abs'], works: 'Front of thighs, glutes, core', unit: 'reps', weighted: true,
    cues: ['Hold one dumbbell upright against your chest, elbows down.', 'Feet a bit wider than hips, toes slightly out.', 'Sit down between your heels, chest up, until thighs are level.', 'Push through the whole foot to stand.'],
    watch: ['Heels lifting.', 'Knees caving in.'],
    easier: 'Squat to a chair.', harder: 'Pause 2 seconds at the bottom.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'rdl', name: 'Romanian deadlift', area: 'Legs', muscles: ['hamstrings', 'glutes', 'lowerback'], works: 'Hamstrings, glutes, lower back', unit: 'reps', weighted: true,
    cues: ['Stand tall, dumbbells in front of the thighs, knees soft.', 'Push the hips back and slide the weights down the legs, back flat.', 'Stop when you feel the hamstrings stretch (around the knees or shins).', 'Squeeze the glutes to stand back up.'],
    watch: ['Rounding the back.', 'Turning it into a squat: the hips go back, not down.'],
    easier: 'Lighter weights, shorter range.', harder: 'One leg at a time.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'lateral', name: 'Lateral raise', area: 'Arms', muscles: ['shoulders', 'traps'], works: 'Sides of the shoulders', unit: 'reps', weighted: true,
    cues: ['Stand tall, light dumbbells at your sides, elbows slightly bent.', 'Raise the arms out to the sides up to shoulder height.', 'Lower slowly over 2 to 3 seconds.'],
    watch: ['Swinging or shrugging the weights up.', 'Going above shoulder height.'],
    easier: 'One arm at a time, or no weight.', harder: 'Pause at the top.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'reversefly', name: 'Reverse fly', area: 'Back', muscles: ['reardelts', 'upperback', 'traps'], works: 'Back of shoulders, upper back', unit: 'reps', weighted: true,
    cues: ['Hinge forward with a flat back, light dumbbells hanging below the chest.', 'Elbows slightly bent, open the arms out to the sides.', 'Squeeze the shoulder blades together, then lower slowly.'],
    watch: ['Using momentum.', 'Rounding the back.'],
    easier: 'Lighter weights, or seated leaning on your thighs.', harder: 'Pause 1 second at the top.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'floorpress', name: 'Floor press', area: 'Chest', muscles: ['chest', 'triceps', 'shoulders'], works: 'Chest, back of arms', unit: 'reps', weighted: true,
    cues: ['Lie on your back, knees bent, a dumbbell in each hand.', 'Upper arms on the floor at about 45° from the body.', 'Press the weights up over the chest until the arms are straight.', 'Lower until the elbows touch the floor lightly.'],
    watch: ['Elbows flaring straight out to the sides.', 'Bouncing the elbows off the floor.'],
    easier: 'Lighter weights.', harder: 'Slower lowering, 3 seconds.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'triceps', name: 'Overhead triceps extension', area: 'Arms', muscles: ['triceps'], works: 'Back of upper arm (triceps)', unit: 'reps', weighted: true,
    cues: ['Hold one dumbbell with both hands overhead.', 'Keep the elbows pointing up and close to the head.', 'Lower the weight behind the head, then straighten the arms.'],
    watch: ['Elbows flaring out.', 'Arching the lower back: brace the core.'],
    easier: 'Seated, lighter weight.', harder: 'Slower lowering.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'hammer', name: 'Hammer curls', area: 'Arms', muscles: ['biceps', 'forearms'], works: 'Biceps and forearms', unit: 'reps', weighted: true,
    cues: ['Stand tall, dumbbells at your sides, palms facing in.', 'Keep the elbows at your sides and curl up, palms still facing in.', 'Lower slowly all the way.'],
    watch: ['Swinging the body.', 'Elbows drifting forward.'],
    easier: 'One arm at a time.', harder: 'Pause at the top.',
    step: 2, max: 15, min: 6,
  },
  {
    key: 'shrugs', name: 'Shrugs', area: 'Back', muscles: ['traps', 'forearms'], works: 'Upper traps, grip', unit: 'reps', weighted: true,
    cues: ['Stand tall, heavy dumbbells at your sides.', 'Lift the shoulders straight up towards the ears.', 'Hold a moment, then lower all the way.'],
    watch: ['Rolling the shoulders round.', 'Bending the elbows.'],
    easier: 'Lighter weights.', harder: 'Hold 2 seconds at the top.',
    step: 2, max: 20, min: 8,
  },
  {
    key: 'carry', name: "Farmer's carry", area: 'Core', muscles: ['forearms', 'traps', 'obliques', 'abs'], works: 'Grip, upper back, core', unit: 'min', timed: true, weighted: true,
    cues: ['Pick up a heavy dumbbell in each hand.', 'Stand tall, shoulders down and back.', 'Walk with short, steady steps for the time.'],
    watch: ['Leaning to one side.', 'Shoulders creeping up.'],
    easier: 'Lighter weights, shorter time.', harder: 'One dumbbell only: the core works harder.',
    step: 0.25, max: 3, min: 0.5,
  },
  {
    key: 'splitsquat', name: 'Split squat', area: 'Legs', muscles: ['quads', 'glutes', 'hamstrings'], works: 'Thighs, glutes, balance', unit: 'reps', weighted: true,
    cues: ['Stand in a long stride, back heel up, dumbbells at your sides.', 'Drop the back knee straight down towards the floor.', 'Front shin stays fairly upright. Push up through the front heel.', 'Count reps per leg.'],
    watch: ['Front heel lifting.', 'Leaning forward.'],
    easier: 'No weights, hold a chair.', harder: 'Back foot up on a step or bench.',
    step: 2, max: 15, min: 6,
  },
  // More body-weight moves.
  {
    key: 'deadbug', name: 'Dead bug', area: 'Core', muscles: ['abs', 'obliques'], works: 'Deep core, lower back friendly', unit: 'reps',
    cues: ['Lie on your back, arms up, knees bent at 90° over the hips.', 'Press the lower back into the floor.', 'Slowly lower the opposite arm and leg towards the floor.', 'Return and swap sides. Count each side as one rep.'],
    watch: ['Lower back lifting off the floor.', 'Rushing.'],
    easier: 'Move only the legs.', harder: 'Hold a light dumbbell in the hands.',
    step: 2, max: 20, min: 6,
  },
  {
    key: 'birddog', name: 'Bird dog', area: 'Back', muscles: ['lowerback', 'glutes', 'abs'], works: 'Lower back, glutes, balance', unit: 'reps',
    cues: ['On hands and knees, hands under shoulders, knees under hips.', 'Reach one arm forward and the opposite leg back, level with the body.', 'Hold a moment, return and swap. Count each side as one rep.'],
    watch: ['Hips twisting.', 'Arching the lower back.'],
    easier: 'Only the leg, or only the arm.', harder: 'Hold 5 seconds each rep.',
    step: 2, max: 20, min: 6,
  },
  {
    key: 'wallsit', name: 'Wall sit', area: 'Legs', muscles: ['quads', 'glutes'], works: 'Front of thighs', unit: 'min', timed: true,
    cues: ['Back flat against a wall, slide down until thighs are level.', 'Knees over the ankles, feet hip width.', 'Hold and breathe.'],
    watch: ['Hips higher than the knees (too easy) or knees past the toes.'],
    easier: 'Sit less deep.', harder: 'Hold a dumbbell on the thighs.',
    step: 0.25, max: 3, min: 0.5,
  },
  {
    // Normal walking hardly makes legs stronger; 5 x 3 fast minutes on 4+ days a week did
    // (Nemoto 2007, Mayo Clin Proc). Counting that as one session is our own choice.
    key: 'fastwalk', name: 'Fast-interval walk', area: 'Legs', muscles: ['quads', 'hamstrings', 'glutes', 'calves'], works: 'Front and back of thighs, glutes, calves', unit: 'min',
    cues: ['Walk 3 minutes fast, then 3 minutes easy. Do that 5 times.', 'Fast means too out of breath to talk in full sentences.', 'Take quick, long steps and swing your arms.', 'Log only the fast minutes: 5 times 3 is 15.'],
    watch: ['Logging the whole walk instead of the fast part.', 'A fast part that still feels comfortable: speed up or find a hill.'],
    easier: 'Fewer fast parts, or 1 to 2 minutes each.', harder: 'More fast parts, or do them uphill.',
    step: 3, max: 30, min: 15, session: 15, tap: 3,
  },
];

export const BUILT_IN = ['pushups', 'situps', 'squats', 'dumbbells', 'plank'];

export function moveInfo(key: string): MoveInfo | undefined {
  return MOVES.find((m) => m.key === key);
}

export interface LevelConfig {
  key: string;
  name: string;
  unit: 'reps' | 'min' | 'steps';
  step: number;
  max: number;
  min: number;
  /** Days a week at the level for a good week. */
  goodDays: number;
  /** Dumbbell weights in kg, lightest first (empty: no ladder). */
  weights: number[];
  /** Reps after moving up to a heavier weight. */
  resetReps: number;
}

const num = (v: string | undefined): number | undefined => {
  if (v == null || v.trim() === '') return undefined;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export function parseWeights(v: string | undefined): number[] {
  return [...new Set((v ?? '').split(/[,;\s]+/).map((x) => Number(x.replace(/kg/i, ''))).filter((x) => Number.isFinite(x) && x > 0))].sort((a, b) => a - b);
}

export const WEEKS_TO_STEP = 3;

/** Settings keys for one exercise's level rules. */
export const levelKey = (key: string, what: 'step' | 'max' | 'weights' | 'reset') => `ex.${key}.${what}`;

/** Added moves are listed in Settings › exercise_extra. */
export function extraMoves(raw: Record<string, string>): string[] {
  return (raw.exercise_extra ?? '').split(/[,;]/).map((x) => x.trim()).filter((k) => !!moveInfo(k) && !BUILT_IN.includes(k));
}

/** Level rules for every exercise in your routine, plus walking and steps. */
export function levelConfigs(raw: Record<string, string>, strengthGoodDays = 3): LevelConfig[] {
  const keys = [...BUILT_IN, ...extraMoves(raw)];
  const out: LevelConfig[] = keys.map((k) => {
    const m = moveInfo(k)!;
    return {
      key: k, name: m.name, unit: m.unit,
      step: num(raw[levelKey(k, 'step')]) ?? m.step,
      max: num(raw[levelKey(k, 'max')]) ?? m.max,
      min: m.min,
      goodDays: strengthGoodDays,
      // Any move can take a weight (e.g. squats holding a dumbbell); dumbbell moves also fall back to the kg you've logged.
      weights: parseWeights(raw[levelKey(k, 'weights')]),
      resetReps: num(raw[levelKey(k, 'reset')]) ?? 8,
    };
  });
  out.push(
    { key: 'walk', name: 'Walking', unit: 'min', step: num(raw[levelKey('walk', 'step')]) ?? 5, max: num(raw[levelKey('walk', 'max')]) ?? 60, min: 10, goodDays: 5, weights: [], resetReps: 0 },
    { key: 'steps', name: 'Steps', unit: 'steps', step: num(raw[levelKey('steps', 'step')]) ?? 500, max: num(raw[levelKey('steps', 'max')]) ?? 12000, min: 3000, goodDays: 5, weights: [], resetReps: 0 },
  );
  return out;
}
