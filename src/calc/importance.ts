import type { FindingGroup, FindingRecord } from '../data/findings';
import { keyParts } from './categories';
import { kindOfKey } from './findings';
import { chosenGoals, type GoalKind } from './goals';

// How much a test or finding matters, so Today and Insights only show the
// important ones. Worked out from how sure and how big it is, whether it is
// about one of your goals or a main measure, and whether it's something you
// can change; your own say ("Matters to me" / "Not important") wins.

export type Importance = 'high' | 'medium' | 'low';
export const IMPORTANCE_LABEL: Record<Importance, string> = { high: 'High', medium: 'Medium', low: 'Low' };
export const IMPORTANCE_RANK: Record<Importance, number> = { high: 0, medium: 1, low: 2 };

/** Main measures: sleep, heart, weight, blood pressure, readiness. */
const MAIN = /^(sleep_score|sleep_hours|hrv|lowest_hr|readiness|weight_change|bp_)/;

const GOAL_OUTCOMES: Record<GoalKind, RegExp> = {
  weight: /^weight_/,
  walking: /^(walk|steps)_/,
  steps: /^steps_/,
  sleep: /^sleep_/,
  fast: /^fast_/,
  strength: /^ex_/,
  carbs: /^(net_carbs|carbs)_/,
};

/** Things you can't simply choose: weekdays, day tags, your body's own readings, life events, how you felt. */
export function canChange(source: string): boolean {
  if (/^(dow:|tag\.|field:tag\.|event:|field:check\.|field:glucose\.)/.test(source)) return false;
  if (source.startsWith('field:oura.')) return /oura\.(bedEve|wakeOffMin|steps|walkMin)/.test(source);
  return true;
}

export interface Why {
  sureBig: string;
  goal: boolean;
  main: boolean;
  change: boolean;
}

export function outcomeWhy(outcome: string, goals: GoalKind[]): { goal: boolean; main: boolean } {
  const base = outcome.replace(/^check_|_next$/g, '');
  return { goal: goals.some((g) => GOAL_OUTCOMES[g]?.test(outcome) || GOAL_OUTCOMES[g]?.test(base)), main: MAIN.test(outcome) };
}

const GROUP_TEXT: Record<FindingGroup | '', string> = { confirmed: 'Worth acting on', building: 'Building', small: 'Real but small', focus: 'Focused test', faded: 'Faded', '': '–' };

/** A finding's importance and why, from its key and group (and your own say). */
export function findingImportance(key: string, group: FindingGroup | '', own: FindingRecord['importance'] | undefined, settings: { goals?: string }): { level: Importance; why: Why; own: boolean } {
  const { sources, outcome } = keyParts(key.replace(/~(build|event|lag\d)>/, '>'));
  const goals = chosenGoals(settings as Parameters<typeof chosenGoals>[0]);
  const { goal, main } = outcomeWhy(outcome, goals);
  const change = kindOfKey(key) !== 'event' && kindOfKey(key) !== 'body' && sources.every(canChange);
  const why: Why = { sureBig: GROUP_TEXT[group], goal, main: main || goal, change };
  if (own === 'mine') return { level: 'high', why, own: true };
  if (own === 'low') return { level: 'low', why, own: true };
  const key2 = main || goal;
  let level: Importance = 'low';
  if (group === 'confirmed') level = key2 && change ? 'high' : key2 || change ? 'medium' : 'low';
  else if (group === 'building') level = key2 && change ? 'medium' : 'low';
  return { level, why, own: false };
}

/** Early warnings: rising is high, maybe is medium. */
export const alertImportance = (state: string): Importance => (state === 'rising' ? 'high' : state === 'maybe' ? 'medium' : 'low');

/** Running focused tests and experiments: a clear answer is high, otherwise medium. */
export const testImportance = (verdict: string): Importance => (verdict === 'clear' ? 'high' : 'medium');
