import { keyOf } from './supplements';
export function recentTakes(log, days) {
    const want = new Set(days);
    const groups = [];
    const byKey = new Map();
    for (const t of log) {
        if (!want.has(t.date))
            continue;
        const bottle = t.bottle ?? '';
        if (bottle) {
            // Rows of one bottle tick; a second copy of an ingredient starts a second group (logged twice).
            const base = `${t.date}|${t.time}|${t.slot}|${keyOf(bottle)}`;
            let n = 0;
            let g = byKey.get(`${base}|${n}`);
            while (g && g.rows.some((r) => keyOf(r.name) === keyOf(t.name)))
                g = byKey.get(`${base}|${++n}`);
            if (!g) {
                g = { title: bottle, date: t.date, time: t.time, slot: t.slot, bottle, pills: t.pills, rows: [], twice: false, alsoBottle: false };
                byKey.set(`${base}|${n}`, g);
                groups.push(g);
            }
            g.rows.push(t);
        }
        else {
            groups.push({ title: t.name, date: t.date, time: t.time, slot: t.slot, bottle: '', pills: t.pills, rows: [t], twice: false, alsoBottle: false });
        }
    }
    const sig = (g) => `${g.date}|${g.time}|${g.slot}|${keyOf(g.bottle)}|${g.rows.map((r) => `${keyOf(r.name)}:${r.amount ?? ''}`).sort().join(',')}`;
    const seen = new Map();
    for (const g of groups)
        seen.set(sig(g), (seen.get(sig(g)) ?? 0) + 1);
    for (const g of groups) {
        g.twice = (seen.get(sig(g)) ?? 0) > 1;
        if (!g.bottle) {
            const name = keyOf(g.rows[0].name);
            g.alsoBottle = groups.some((o) => o.bottle && o.date === g.date && o.slot === g.slot && o.rows.some((r) => keyOf(r.name) === name));
        }
    }
    // Newest first: by day, then time (the order rows were written breaks ties).
    return groups
        .map((g, i) => ({ g, i }))
        .sort((a, b) => (a.g.date === b.g.date ? (a.g.time === b.g.time ? b.i - a.i : b.g.time.localeCompare(a.g.time)) : b.g.date.localeCompare(a.g.date)))
        .map((x) => x.g);
}
