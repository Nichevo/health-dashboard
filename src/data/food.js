import { readTable, toDate, toNum, toTime } from './oura';
// Reads the food tabs the FatSecret, food-score and My Water syncs write into
// the sheet. Columns are found by header name. Tab names can be changed from
// the Settings tab (tab.fatsecret_daily, tab.fatsecret_entries, tab.drinks,
// tab.portions, tab.food_feed, tab.plan).
const str = (v) => String(v ?? '').trim();
const byDate = (xs) => xs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
export function parseFoodDaily(rows) {
    const t = readTable(rows);
    const out = [];
    for (const get of t.rows) {
        const date = toDate(get('Date'));
        if (!date)
            continue;
        const n = (h) => toNum(get(h));
        const carbs = n('Carbs (g)');
        const fibre = n('Fibre (g)');
        out.push({
            date,
            entries: n('Entries'),
            kcal: n('kcal'),
            carbs,
            fibre,
            netCarbs: n('Net carbs (g)') ?? (carbs != null ? carbs - (fibre ?? 0) : null),
            sugar: n('Sugar (g)'),
            protein: n('Protein (g)'),
            fat: n('Fat (g)'),
            satFat: n('Sat fat (g)'),
            sodium: n('Sodium (mg)'),
            potassium: n('Potassium (mg)'),
        });
    }
    return byDate(out);
}
export function parseFoodEntries(rows) {
    const t = readTable(rows);
    const out = [];
    for (const get of t.rows) {
        const date = toDate(get('Date'));
        const food = str(get('Food'));
        if (!date || !food)
            continue;
        out.push({ date, meal: str(get('Meal')), food, kcal: toNum(get('kcal')) ?? 0, carbs: toNum(get('Carbs (g)')) ?? 0, fibre: toNum(get('Fibre (g)')) ?? 0 });
    }
    return out;
}
export function parseScoreFeed(rows) {
    // The header is the first row that has a "Date" cell.
    const start = rows.findIndex((r) => (r ?? []).some((c) => str(c).toLowerCase() === 'date'));
    if (start < 0)
        return [];
    const t = readTable(rows.slice(start));
    const out = [];
    for (const get of t.rows) {
        const date = toDate(get('Date'));
        const group = str(get('Group'));
        if (!date || !group)
            continue;
        out.push({ date, group, hist: toNum(get('Hist')) ?? 0, fodmap: toNum(get('FODMAP')) ?? 0, entries: toNum(get('Entries')) ?? 1 });
    }
    return out;
}
export function parsePortionFeed(rows) {
    const t = readTable(rows);
    const days = [];
    const patterns = [];
    for (const get of t.rows) {
        const date = toDate(get('Date'));
        const food = str(get('Food')).toLowerCase();
        if (date && food)
            days.push({ date, food, entries: toNum(get('Entries')) ?? 1, kcal: toNum(get('kcal')) ?? 0 });
        const pattern = str(get('Pattern'));
        const group = str(get('Group'));
        if (pattern && group) {
            try {
                patterns.push({ re: new RegExp(pattern, 'i'), group });
            }
            catch {
                // A pattern JavaScript can't read is skipped rather than breaking the page.
            }
        }
    }
    return { days: byDate(days), patterns };
}
export const groupOf = (food, patterns) => patterns.find((p) => p.re.test(food))?.group ?? 'Other';
export function parseDrinks(rows) {
    const t = readTable(rows);
    const out = [];
    t.rows.forEach((get, i) => {
        const date = toDate(get('Date'));
        const ml = toNum(get('Volume (ml)'));
        if (!date || ml == null)
            return;
        const name = str(get('Drink'));
        const kind = name === 'Water' || name === 'Coffee' || name === 'Tea' ? name : 'Other';
        out.push({ date, time: toTime(get('Time')), kind, ml, name, row: i + 2, caffeine: toNum(get('Caffeine (mg)')), alcohol: toNum(get('Alcohol (std drinks)')), source: str(get('Source')) });
    });
    return byDate(out);
}
const GOALS = ['Sexual', 'Long Life', 'Stress', 'Fat Loss / Muscle'];
export function parsePlan(rows) {
    const start = rows.findIndex((r) => (r ?? []).some((c) => str(c) === 'Supplement'));
    if (start < 0)
        return [];
    const head = (rows[start] ?? []).map(str);
    // Short upper-case codes after "Why it works" head the interaction grid; the
    // n-th code is the n-th supplement on the plan (its own cell is blank).
    const why = head.indexOf('Why it works');
    const grid = [];
    head.forEach((h, i) => { if (i > why && why >= 0 && /^[A-Z0-9]{2,5}$/.test(h))
        grid.push(i); });
    const t = readTable(rows.slice(start));
    const items = [];
    const marks = [];
    for (let i = 0; i < t.rows.length; i++) {
        const get = t.rows[i];
        const name = str(get('Supplement'));
        if (!name) {
            if (items.length)
                break; // the plan table ends at the first blank row
            continue;
        }
        const row = rows[start + 1 + i] ?? [];
        marks.push(Object.fromEntries(grid.map((g, j) => [String(j), str(row[g])])));
        items.push({
            name, frequency: str(get('Frequency')), timing: str(get('Timing')), dose: str(get('Dose (mg)')), benefit: str(get('Main Benefit')),
            pill: str(get('My Dose per Pill')), cycle: str(get('Pulsing/Cycle')), trouble: str(get('Signs of Trouble')), food: str(get('Food Alternative')),
            goals: GOALS.filter((g) => /x/i.test(str(get(g)))), pairs: {},
        });
    }
    items.forEach((it, r) => {
        for (const [j, m] of Object.entries(marks[r] ?? {})) {
            const other = items[Number(j)];
            if (!other || other === it || (m !== 'S' && m !== 'C' && m !== '!'))
                continue;
            it.pairs[other.name] = m;
            if (!other.pairs[it.name] || m === '!')
                other.pairs[it.name] = m;
        }
    });
    return items;
}
