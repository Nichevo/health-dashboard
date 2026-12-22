package app.healthdash

import java.time.LocalDate
import java.time.temporal.ChronoUnit

// Which supplements are due today and what a tick writes, with the same rules
// as the web app (src/calc/supplements.ts, src/data/supplements.ts and
// src/data/bottles.ts): the Plan tab, your Supplement list, the Supplement log,
// Supplement bottles and the x columns in Tracking.
object Supps {
    const val LIST_TAB = "Supplement list"
    const val LOG_TAB = "Supplement log"
    const val BOTTLE_TAB = "Supplement bottles"
    const val PLAN_TAB = "Plan"
    val LOG_COLUMNS = listOf("Date", "Time", "Supplement", "Amount", "Unit", "Pills", "Slot", "vs plan", "Source", "Note", "Bottle")

    /** How far back Tracking and the log are read to work out what's due. */
    const val DAYS_BACK = 62L

    /** Times of day, in the order they come up. */
    val SLOTS = listOf("fasting", "am", "any", "lunch", "bed")

    fun label(slot: String) = when (slot) {
        "am" -> "Morning"
        "lunch" -> "Lunch"
        "bed" -> "Bed"
        "fasting" -> "While fasting"
        else -> "Any time"
    }

    /** Hour from which a time of day counts as now. */
    fun fromHour(slot: String) = when (slot) {
        "any", "lunch" -> 11
        "bed" -> 17
        else -> 0
    }

    fun key(s: String) = s.trim().lowercase()
    private fun str(v: Any?) = v?.toString()?.trim().orEmpty()
    private fun num(v: Any?): Double? = (v as? Number)?.toDouble() ?: str(v).replace(",", "").toDoubleOrNull()

    // ---------- amounts ----------

    fun unit(u: String): String {
        val t = u.trim().lowercase().removeSuffix(".")
        return when {
            t.isEmpty() -> ""
            t == "mg" || t.startsWith("milligram") -> "mg"
            t == "g" || t.startsWith("gram") -> "g"
            t == "mcg" || t == "µg" || t == "ug" || t.startsWith("microgram") -> "mcg"
            t == "iu" -> "IU"
            "cfu" in t -> "billion CFU"
            t.startsWith("cap") -> "capsule"
            t.startsWith("tab") -> "tablet"
            t.startsWith("serv") || t.startsWith("scoop") || t.startsWith("sachet") -> "serve"
            else -> t
        }
    }

    private val MG = mapOf("mg" to 1.0, "g" to 1000.0, "mcg" to 0.001)

    fun convert(v: Double, from: String, to: String): Double? {
        if (from == to) return v
        return v * (MG[from] ?: return null) / (MG[to] ?: return null)
    }

    data class Dose(val lo: Double, val hi: Double, val unit: String)

    private val DOSE = Regex(
        """(\d+(?:\.\d+)?)\s*(k)?\s*(?:(?:–|-|to)\s*(\d+(?:\.\d+)?)\s*(k)?)?\s*(mg|mcg|µg|g\b|iu|billion\s*cfu|cfu|capsules?|caps?\b|tablets?|tabs?\b|serves?|scoops?)?""",
        RegexOption.IGNORE_CASE,
    )

    /** The first amount in a Plan dose like "250 – 500 mg", "5g" or "1 Capsule (B-100)". */
    fun dose(text: String): Dose? {
        val g = DOSE.find(text.replace(Regex("""(\d),(\d{3})"""), "$1$2"))?.groupValues ?: return null
        fun k(v: String, kk: String) = v.toDouble() * (if (kk.isNotEmpty()) 1000 else 1)
        val lo = k(g[1], g[2])
        val hi = if (g[3].isNotEmpty()) k(g[3], g[4].ifEmpty { g[2] }) else lo
        val u = unit(g[5])
        return if (u.isEmpty()) null else Dose(minOf(lo, hi), maxOf(lo, hi), u)
    }

    fun vsPlan(v: Double?, unit: String, r: Dose?): String {
        if (v == null || r == null) return ""
        val lo = convert(r.lo, r.unit, unit) ?: return ""
        val hi = convert(r.hi, r.unit, unit) ?: return ""
        return if (v > hi + 1e-9) "Above" else if (v < lo - 1e-9) "Below" else "Within"
    }

    private fun round(v: Double, places: Int): Double = Math.pow(10.0, places.toDouble()).let { Math.round(v * it) / it }
    private fun plain(v: Double): String = round(v, 2).let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() }

    fun amountText(v: Double?, unit: String): String = when {
        v == null -> ""
        unit in setOf("capsule", "tablet", "serve", "scoop") -> "${plain(v)} $unit${if (v == 1.0) "" else "s"}"
        else -> "${plain(v)} $unit".trim()
    }

    // ---------- when it's due ----------

    /** kind: daily, weekdays, every, weekly, monthly or needed; n is its number. */
    data class Rule(val kind: String, val n: Int = 1)

    fun rule(frequency: String, cycle: String = ""): Rule {
        val f = key(frequency)
        val c = key(cycle)
        fun first(re: String, s: String) = Regex(re).find(s)?.groupValues?.get(1)?.toIntOrNull()?.coerceAtLeast(1)
        if (f.isEmpty() || Regex("need|occasional").containsMatchIn(f) || "as needed" in c) return Rule("needed")
        first("""every\s*(\d+)""", f)?.let { return Rule("every", it) }
        if ("month" in f) return Rule("monthly", first("""(\d+)\s*days?\s*(?:a|per|each)\s*month""", c) ?: first("""(\d+)\s*(?:days|x|times)""", f) ?: 1)
        if ("week" in f) return Rule("weekly", first("""(\d+)\s*(?:x|times|days)""", f) ?: 1)
        if ("day" in f || "daily" in f) return Rule(if (Regex("""5\s*(?:days?\s*)?on\s*/?\s*2\s*(?:days?\s*)?off""").containsMatchIn(c)) "weekdays" else "daily")
        return Rule("needed")
    }

    fun slots(timing: String): List<String> {
        val t = timing.lowercase().replace('_', ' ')
        if ("fast" in t.replace("breakfast", "")) return listOf("fasting")
        val out = mutableListOf<String>()
        if (Regex("""\bam\b|morning|breakfast""").containsMatchIn(t)) out += "am"
        if (Regex("lunch|midday|noon").containsMatchIn(t)) out += "lunch"
        if (Regex("""bed|\bpm\b|night|evening|dinner""").containsMatchIn(t)) out += "bed"
        return out.ifEmpty { listOf("any") }
    }

    /** due, later, needed or paused on `date`, from the rule and the days taken before it. */
    fun dueOn(rule: Rule, status: String, taken: Collection<LocalDate>, date: LocalDate): String {
        if (status == "paused") return "paused"
        if (status == "needed" || rule.kind == "needed") return "needed"
        val before = taken.filter { it < date }
        val due = when (rule.kind) {
            "weekdays" -> date.dayOfWeek.value <= 5
            "every" -> before.maxOrNull()?.let { ChronoUnit.DAYS.between(it, date) >= rule.n } ?: true
            "weekly" -> date.minusDays(date.dayOfWeek.value - 1L).let { monday -> before.count { it >= monday } < rule.n }
            "monthly" -> before.count { it.year == date.year && it.month == date.month } < rule.n
            else -> true
        }
        return if (due) "due" else "later"
    }

    // ---------- the tabs ----------

    data class PlanItem(val name: String, val frequency: String, val timing: String, val dose: String, val pill: String, val cycle: String)

    fun parsePlan(rows: List<List<Any?>>): List<PlanItem> {
        val start = rows.indexOfFirst { r -> r.any { str(it) == "Supplement" } }
        if (start < 0) return emptyList()
        val h = Repo.header(rows.drop(start))
        val out = mutableListOf<PlanItem>()
        for (r in rows.drop(start + 1)) {
            fun get(name: String) = str(Repo.cell(r, h[name]))
            val name = get("supplement")
            if (name.isEmpty()) { if (out.isNotEmpty()) break else continue } // the plan ends at the first blank row
            out += PlanItem(name, get("frequency"), get("timing"), get("dose (mg)"), get("my dose per pill"), get("pulsing/cycle"))
        }
        return out
    }

    fun status(s: String): String? {
        val t = key(s)
        return when {
            t.startsWith("tak") || t == "on" || t == "yes" -> "taking"
            t.startsWith("pause") || t.startsWith("stop") || t == "off" || t == "no" -> "paused"
            "need" in t || t.startsWith("occasional") -> "needed"
            else -> null
        }
    }

    data class Setting(val name: String, val status: String?, val usual: Double?, val unit: String, val pill: Double?, val howOften: String, val timing: String)

    fun parseList(rows: List<List<Any?>>): List<Setting> {
        val h = Repo.header(rows)
        return rows.drop(1).mapNotNull { r ->
            fun get(name: String) = Repo.cell(r, h[name])
            val name = str(get("supplement")).ifEmpty { return@mapNotNull null }
            Setting(name, status(str(get("status"))), num(get("usual amount")), unit(str(get("unit"))), num(get("pill size")), str(get("how often")), str(get("timing")))
        }
    }

    data class Take(val date: LocalDate, val name: String, val slot: String, val bottle: String, val row: Int)

    fun parseLog(rows: List<List<Any?>>): List<Take> {
        val h = Repo.header(rows)
        return rows.drop(1).mapIndexedNotNull { i, r ->
            val date = Time.parseDate(Repo.cell(r, h["date"])) ?: return@mapIndexedNotNull null
            val name = str(Repo.cell(r, h["supplement"])).ifEmpty { return@mapIndexedNotNull null } // an untick leaves a blank row
            Take(date, name, str(Repo.cell(r, h["slot"])), str(Repo.cell(r, h["bottle"])), i + 2)
        }
    }

    data class Ingredient(val amount: Double, val unit: String, val countsAs: String)

    data class Bottle(val name: String, val per: String, val usual: Double, val opened: LocalDate?, val finished: Boolean, val counts: List<String>, val ings: List<Ingredient>) {
        fun isFor(k: String) = counts.any { key(it) == k }
        val main: String get() = key(counts.firstOrNull() ?: "")
    }

    fun parseBottles(rows: List<List<Any?>>): List<Bottle> {
        val h = Repo.header(rows)
        fun get(r: List<Any?>, name: String) = Repo.cell(r, h[name])
        return rows.drop(1).filter { str(get(it, "bottle")).isNotEmpty() }
            .groupBy { key(str(get(it, "bottle"))) to Time.parseDate(get(it, "opened")) }
            .map { (id, rs) ->
                val a = rs.first()
                val name = str(get(a, "bottle"))
                val ings = rs.mapNotNull { r ->
                    val ing = str(get(r, "ingredient"))
                    val amount = num(get(r, "per unit"))
                    if (ing.isEmpty() || amount == null) null else Ingredient(amount, unit(str(get(r, "unit"))).ifEmpty { "mg" }, str(get(r, "counts as")).ifEmpty { ing })
                }
                val counts = str(get(a, "for")).split(';').map { it.trim() }.filter { it.isNotEmpty() }.distinct()
                Bottle(name, str(get(a, "unit is")).ifEmpty { "capsule" }, num(get(a, "usual")) ?: 1.0, id.second,
                    rs.any { Time.parseDate(get(it, "finished")) != null }, counts.ifEmpty { listOf(ings.firstOrNull()?.countsAs ?: name) }, ings)
            }
    }

    /** The supplement columns in Tracking (name and position), found by their group label in row 1. */
    fun columns(head: List<List<Any?>>, group: String): List<Pair<String, Int>> {
        val nameRow = head.indexOfFirst { key(str(it.getOrNull(0))) == "date" }
        if (nameRow <= 0) return emptyList()
        var g = ""
        return head[nameRow].indices.mapNotNull { i ->
            str(head[0].getOrNull(i)).takeIf { it.isNotEmpty() }?.let { g = it }
            val name = str(head[nameRow][i])
            if (key(g) == key(group) && name.isNotEmpty()) name to i else null
        }
    }

    fun ticked(v: Any?) = v == true || (v != false && key(str(v)) !in setOf("", "0", "0.0", "false", "n", "no"))

    // ---------- your supplements ----------

    data class Item(
        val name: String, val key: String, val column: Int?, val status: String, val rule: Rule, val slots: List<String>,
        val range: Dose?, val unit: String, val usual: Double?, val pill: Double?, val taken: Set<LocalDate>, val viaBottle: Boolean,
    )

    /** Everything a sync read. `xDays` holds the ticked days per Tracking column. */
    class Data(
        val plan: List<PlanItem>, val list: List<Setting>, val log: List<Take>, val bottles: List<Bottle>,
        val columns: List<Pair<String, Int>>, val xDays: Map<Int, Set<LocalDate>>, val today: LocalDate,
    ) {
        val items: List<Item> = build()

        private fun build(): List<Item> {
            val names = linkedMapOf<String, String>()
            fun add(n: String) { if (key(n).isNotEmpty()) names.putIfAbsent(key(n), n) }
            plan.forEach { add(it.name) }
            columns.forEach { add(it.first) }
            list.forEach { add(it.name) }
            val known = names.keys.toSet()
            for (b in bottles) for (g in b.ings) add(g.countsAs)
            return names.map { (k, name) ->
                val p = plan.firstOrNull { key(it.name) == k }
                val s = list.lastOrNull { key(it.name) == k }
                val col = columns.lastOrNull { key(it.first) == k }?.second
                val via = k !in known
                val r = rule(s?.howOften?.ifEmpty { null } ?: p?.frequency ?: "", p?.cycle ?: "")
                val range = p?.let { dose(it.dose) }
                val pillDose = p?.let { dose(it.pill) }
                val own = s?.unit?.ifEmpty { null } ?: range?.unit ?: pillDose?.unit ?: ""
                val pill = s?.pill ?: pillDose?.let { convert(it.lo, it.unit, own.ifEmpty { it.unit }) }
                val u = own.ifEmpty { if (via) bottles.flatMap { it.ings }.firstOrNull { key(it.countsAs) == k }?.unit ?: "" else "" }
                val taken = (log.filter { key(it.name) == k }.map { it.date } + (col?.let { xDays[it] } ?: emptySet())).filter { it <= today }.toSet()
                val st = s?.status ?: if (via) "needed" else defaultStatus(r, p != null, taken)
                Item(name, k, col, st, r, slots(s?.timing?.ifEmpty { null } ?: p?.timing ?: ""), range, u, s?.usual ?: usual(range, u, pill), pill, taken, via)
            }
        }

        private fun defaultStatus(r: Rule, onPlan: Boolean, taken: Set<LocalDate>): String {
            if (list.isNotEmpty()) return if (!onPlan || r.kind == "needed") "needed" else "taking"
            fun since(n: Long) = taken.count { it > today.minusDays(n) }
            val need = when (r.kind) { "every", "weekly" -> 2; else -> 4 }
            return when {
                !onPlan || r.kind == "needed" -> if (since(30) > 0) "needed" else "paused"
                r.kind == "monthly" -> if (since(35) > 0) "taking" else "paused"
                else -> if (since(30) >= need) "taking" else "paused"
            }
        }

        private fun usual(range: Dose?, unit: String, pill: Double?): Double? {
            val lo = range?.let { convert(it.lo, it.unit, unit) }
            return when {
                pill != null && pill > 0 -> if (lo != null) maxOf(1L, Math.round(lo / pill)) * pill else pill
                lo != null -> lo
                else -> if (unit in setOf("capsule", "tablet", "serve")) 1.0 else null
            }
        }

        fun item(name: String) = items.firstOrNull { it.key == key(name) }

        private fun xOn(it: Item, date: LocalDate) = it.column != null && date in (xDays[it.column] ?: emptySet())

        private fun slotOf(text: String): String? = SLOTS.firstOrNull { key(label(it)) == key(text) || it == key(text) }

        fun taken(it: Item, slot: String, date: LocalDate): Boolean {
            val mine = log.filter { t -> t.date == date && key(t.name) == it.key }
            if (mine.isEmpty()) return xOn(it, date)
            if (mine.any { t -> slotOf(t.slot) == slot }) return true
            // A take with no time of day belongs to a once-a-day supplement's one slot.
            return it.slots == listOf(slot) && mine.any { t -> slotOf(t.slot) == null }
        }

        /** Today's list: each supplement due, once per time of day. */
        fun due(date: LocalDate): List<SuppDue> {
            val out = mutableListOf<SuppDue>()
            for (it in items) {
                if (it.viaBottle && it.status != "taking") continue // ticked through its bottle
                val state = dueOn(it.rule, it.status, it.taken, date)
                if (state != "due" && !(state == "later" && date in it.taken)) continue
                for (s in it.slots) {
                    val b = bottle(it)
                    out += SuppDue(s, it.name, if (b != null) amountText(b.usual, b.per) else amountText(it.usual, it.unit), taken(it, s, date))
                }
            }
            return out.sortedBy { SLOTS.indexOf(it.slot) }
        }

        private fun bottlesFor(it: Item) = bottles.filter { b -> b.ings.isNotEmpty() && b.isFor(it.key) }
            .sortedWith(compareBy<Bottle>({ b -> b.finished }, { b -> b.main != it.key }).thenByDescending { b -> b.opened ?: LocalDate.MIN })

        /** The bottle a tick uses: one where this is the main supplement first, and the one used last. */
        fun bottle(it: Item): Bottle? {
            val open = bottlesFor(it).filter { b -> !b.finished }
            fun last(set: List<Bottle>): Bottle? {
                val t = log.lastOrNull { t -> t.bottle.isNotEmpty() && key(t.name) == it.key && set.any { b -> key(b.name) == key(t.bottle) } } ?: return null
                return set.firstOrNull { b -> key(b.name) == key(t.bottle) }
            }
            val main = open.filter { b -> b.main == it.key }
            return last(main) ?: main.firstOrNull() ?: last(open) ?: open.firstOrNull()
        }

        /** What the units of a bottle count as, one amount per supplement. */
        private fun split(b: Bottle): List<Triple<String, Double, String>> {
            val by = linkedMapOf<String, Triple<String, Double, String>>()
            for (g in b.ings) {
                val k = key(g.countsAs)
                val want = item(g.countsAs)?.unit?.ifEmpty { null } ?: g.unit
                val v = convert(g.amount * b.usual, g.unit, want)
                val u = if (v != null) want else g.unit
                val amount = round(v ?: (g.amount * b.usual), 3)
                val prev = by[k]
                if (prev == null) by[k] = Triple(g.countsAs, amount, u)
                else if (prev.third == u) by[k] = prev.copy(second = round(prev.second + amount, 3))
            }
            for (f in b.counts) by.putIfAbsent(key(f), Triple(f, b.usual, b.per))
            val order = b.counts.map { key(it) }
            return by.values.sortedBy { v -> order.indexOf(key(v.first)).let { if (it < 0) order.size else it } }
        }

        /**
         * The log rows and Tracking marks for taking `names` at one time of
         * day. Anything already ticked there is left alone, so sending the same
         * tap twice changes nothing.
         */
        fun writes(names: List<String>, slot: String, date: LocalDate, time: String): Writes {
            val rows = mutableMapOf<Int, List<Any?>>()
            val appends = mutableListOf<List<Any?>>()
            val marks = linkedSetOf<Int>()
            val done = mutableSetOf<String>()
            fun mark(it: Item) { if (it.column != null && !xOn(it, date)) marks += it.column }
            fun logRow(name: String, amount: Double?, unit: String, pills: Double?, vs: String, bottle: String): List<Any?> = listOf(
                Time.isoDate(date), time, Sheets.safeText(name), amount ?: "", unit, pills ?: "", label(slot), vs, "App", "", Sheets.safeText(bottle),
            )
            for (it in names.mapNotNull { n -> item(n) }) {
                if (it.key in done) continue
                if (taken(it, slot, date)) {
                    mark(it) // logged, but perhaps without its x yet
                    continue
                }
                val b = bottle(it)
                done += it.key
                mark(it)
                if (b == null) {
                    appends += logRow(it.name, it.usual, it.unit, if (it.pill != null && it.pill > 0 && it.usual != null) round(it.usual / it.pill, 2) else null, vsPlan(it.usual, it.unit, it.range), "")
                    continue
                }
                // One tick of a bottle covers everything it counts for.
                for (n in b.counts) { done += key(n); item(n)?.let { x -> mark(x) } }
                val swap = (bottlesFor(it).filter { x -> x.counts.size == 1 } + b).map { x -> key(x.name) }.toSet()
                val free = log.filter { t -> t.date == date && slotOf(t.slot) == slot && t.bottle.isNotEmpty() && key(t.bottle) in swap }.toMutableList()
                for ((name, amount, u) in split(b)) {
                    val x = item(name)
                    val r = logRow(if (key(name) == it.key) it.name else x?.name ?: name, amount, u, b.usual, vsPlan(amount, u, x?.range), b.name)
                    val old = free.firstOrNull { t -> key(t.name) == key(name) }
                    if (old != null) { free -= old; rows[old.row] = r } else appends += r
                }
                for (t in free) rows[t.row] = LOG_COLUMNS.map { "" }
            }
            return Writes(rows, appends, marks.toList())
        }
    }

    class Writes(val rows: Map<Int, List<Any?>>, val appends: List<List<Any?>>, val marks: List<Int>)
}

/** One supplement due today at one time of day, as the Today widget shows it. */
data class SuppDue(val slot: String, val name: String, val amount: String, val taken: Boolean)
