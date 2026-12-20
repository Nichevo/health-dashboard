import { addDays, weekStart } from '../data/dates';
import { WEEKS_TO_STEP } from './exercises';
const r2 = (x) => Math.round(x * 100) / 100;
function median(xs) {
    if (!xs.length)
        return null;
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** A typical day's amount rounded down to the step, kept between min and max. */
export function startLevel(values, cfg) {
    const m = median(values.filter((v) => v > 0));
    if (m == null)
        return cfg.min;
    const down = Math.floor(r2(m / cfg.step)) * cfg.step;
    return r2(Math.min(cfg.max, Math.max(cfg.min, down)));
}
export function levelUnit(cfg) {
    return cfg.unit;
}
/** "15 reps", "0.75 min", "9,000 steps", "10 × 12 kg". */
export function levelText(level, cfg, kg) {
    if (cfg.unit === 'steps')
        return `${Math.round(level).toLocaleString('en-NZ')} steps`;
    if (kg)
        return `${level} × ${kg} kg`;
    return `${level} ${cfg.unit}`;
}
/**
 * Works out an exercise's level. `days` holds the logged days (for walking and
 * steps every day Oura has, zeros included); `rows` its Exercise levels rows.
 */
export function levelState(cfg, days, rows, today) {
    const mine = rows.filter((r) => r.exercise === cfg.key && r.date <= today);
    const changes = [];
    const history = mine.map((r) => ({ date: r.date, level: r.level, kg: r.kg, why: r.why }));
    const lastKg = () => {
        const ds = [...days.keys()].filter((d) => d < today).sort();
        for (let i = ds.length - 1; i >= 0; i--) {
            const k = days.get(ds[i]).kg;
            if (k)
                return k;
        }
        return cfg.weights[0] ?? null;
    };
    let level;
    let kg;
    let since;
    let why;
    const anchor = mine[mine.length - 1];
    if (anchor) {
        level = anchor.level;
        kg = cfg.weights.length ? anchor.kg ?? lastKg() : null;
        since = anchor.date;
        why = anchor.why;
    }
    else {
        const recent = [];
        for (let d = addDays(today, -28); d < today; d = addDays(d, 1)) {
            const a = days.get(d);
            if (a)
                recent.push(a.v);
        }
        level = startLevel(recent, cfg);
        kg = cfg.weights.length ? lastKg() : null;
        since = today;
        why = 'Start';
        const c = { date: today, exercise: cfg.key, level, unit: cfg.unit, kg, why: 'Start' };
        changes.push(c);
        history.push({ date: today, level, kg, why: 'Start' });
    }
    const set = (date, lv, k, w) => {
        level = r2(lv);
        kg = k;
        since = date;
        why = w;
        changes.push({ date, exercise: cfg.key, level, unit: cfg.unit, kg, why: w });
        history.push({ date, level, kg, why: w });
    };
    const weeks = [];
    let good = 0, short = 0, away = 0;
    let w = weekStart(since);
    if (w !== since)
        w = addDays(w, 7);
    for (; addDays(w, 6) < today; w = addDays(w, 7)) {
        let logged = 0, hit = 0;
        const vals = [];
        for (let i = 0; i < 7; i++) {
            const a = days.get(addDays(w, i));
            if (!a)
                continue;
            logged++;
            vals.push(a.v);
            const kgOk = kg == null || a.kg == null || a.kg >= kg;
            if (a.v >= level - 1e-9 && kgOk)
                hit++;
        }
        const wk = { week: w, level, kg, logged, hit, result: logged === 0 ? 'away' : hit >= cfg.goodDays ? 'good' : 'short' };
        weeks.push(wk);
        const next = addDays(w, 7);
        if (logged === 0) {
            away++;
            good = 0;
            short = 0;
            continue;
        }
        if (away >= 2) {
            away = 0;
            good = 0;
            short = 0;
            const back = startLevel(vals, cfg);
            if (back < level) {
                set(next, back, kg, 'Restart');
                wk.change = 'Restart';
            }
            continue;
        }
        away = 0;
        if (wk.result === 'good') {
            short = 0;
            good++;
            if (good >= WEEKS_TO_STEP) {
                good = 0;
                const up = stepUp(cfg, level, kg);
                if (up) {
                    set(next, up.level, up.kg, up.why);
                    wk.change = up.why;
                }
            }
        }
        else if (hit * 2 < cfg.goodDays) {
            // Well under: fewer than half the days needed at the level.
            good = 0;
            short++;
            if (short >= WEEKS_TO_STEP) {
                short = 0;
                const down = r2(Math.max(cfg.min, level - cfg.step));
                if (down < level) {
                    set(next, down, kg, 'Ease back');
                    wk.change = 'Ease back';
                }
            }
        }
        else {
            // Close but not a good week: the count starts again, nothing eases.
            good = 0;
            short = 0;
        }
    }
    // This week so far.
    let hitNow = 0, loggedNow = 0;
    for (let d = weekStart(today); d <= today; d = addDays(d, 1)) {
        const a = days.get(d);
        if (!a)
            continue;
        loggedNow++;
        if (a.v >= level - 1e-9 && (kg == null || a.kg == null || a.kg >= kg))
            hitNow++;
    }
    const up = stepUp(cfg, level, kg);
    const atMax = !up;
    const next = atMax ? 'at your max' : good === WEEKS_TO_STEP - 1 ? `${levelText(up.level, cfg, up.kg)} after this week if it's good` : `${levelText(up.level, cfg, up.kg)} after ${WEEKS_TO_STEP - good} good weeks`;
    return { key: cfg.key, level, kg, since, why, good, thisWeek: { hit: hitNow, logged: loggedNow, need: cfg.goodDays }, atMax, weeks, changes, history, next };
}
/** The next level up, or null at the max (and the heaviest weight). */
export function stepUp(cfg, level, kg) {
    const target = r2(level + cfg.step);
    if (target <= cfg.max + 1e-9)
        return { level: target, kg, why: 'Step up' };
    if (cfg.weights.length) {
        const i = kg == null ? -1 : cfg.weights.findIndex((x) => x > kg);
        const nextKg = kg == null ? cfg.weights[0] : i >= 0 ? cfg.weights[i] : null;
        if (nextKg != null && nextKg !== kg)
            return { level: Math.min(cfg.resetReps, cfg.max), kg: nextKg, why: 'Heavier' };
    }
    if (level < cfg.max - 1e-9)
        return { level: cfg.max, kg, why: 'Step up' };
    return null;
}
/** Level on a date from the history (for charts). */
export function levelOn(history, date) {
    let v = null;
    for (const h of history) {
        if (h.date <= date)
            v = h.level;
        else
            break;
    }
    return v;
}
