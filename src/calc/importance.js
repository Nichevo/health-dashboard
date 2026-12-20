import { keyParts } from './categories';
import { kindOfKey } from './findings';
import { chosenGoals } from './goals';
export const IMPORTANCE_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };
export const IMPORTANCE_RANK = { high: 0, medium: 1, low: 2 };
/** Main measures: sleep, heart, weight, blood pressure, readiness. */
const MAIN = /^(sleep_score|sleep_hours|hrv|lowest_hr|readiness|weight_change|bp_)/;
const GOAL_OUTCOMES = {
    weight: /^weight_/,
    walking: /^(walk|steps)_/,
    steps: /^steps_/,
    sleep: /^sleep_/,
    fast: /^fast_/,
    strength: /^ex_/,
    carbs: /^(net_carbs|carbs)_/,
};
/** Things you can't simply choose: weekdays, day tags, your body's own readings, life events, how you felt. */
export function canChange(source) {
    if (/^(dow:|tag\.|field:tag\.|event:|field:check\.|field:glucose\.)/.test(source))
        return false;
    if (source.startsWith('field:oura.'))
        return /oura\.(bedEve|wakeOffMin|steps|walkMin)/.test(source);
    return true;
}
export function outcomeWhy(outcome, goals) {
    const base = outcome.replace(/^check_|_next$/g, '');
    return { goal: goals.some((g) => GOAL_OUTCOMES[g]?.test(outcome) || GOAL_OUTCOMES[g]?.test(base)), main: MAIN.test(outcome) };
}
const GROUP_TEXT = { confirmed: 'Worth acting on', building: 'Building', small: 'Real but small', focus: 'Focused test', faded: 'Faded', '': '–' };
/** A finding's importance and why, from its key and group (and your own say). */
export function findingImportance(key, group, own, settings) {
    const { sources, outcome } = keyParts(key.replace(/~(build|event|lag\d)>/, '>'));
    const goals = chosenGoals(settings);
    const { goal, main } = outcomeWhy(outcome, goals);
    const change = kindOfKey(key) !== 'event' && kindOfKey(key) !== 'body' && sources.every(canChange);
    const why = { sureBig: GROUP_TEXT[group], goal, main: main || goal, change };
    if (own === 'mine')
        return { level: 'high', why, own: true };
    if (own === 'low')
        return { level: 'low', why, own: true };
    const key2 = main || goal;
    let level = 'low';
    if (group === 'confirmed')
        level = key2 && change ? 'high' : key2 || change ? 'medium' : 'low';
    else if (group === 'building')
        level = key2 && change ? 'medium' : 'low';
    return { level, why, own: false };
}
/** Early warnings: rising is high, maybe is medium. */
export const alertImportance = (state) => (state === 'rising' ? 'high' : state === 'maybe' ? 'medium' : 'low');
/** Running focused tests and experiments: a clear answer is high, otherwise medium. */
export const testImportance = (verdict) => (verdict === 'clear' ? 'high' : 'medium');
