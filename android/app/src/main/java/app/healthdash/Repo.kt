package app.healthdash

import android.content.Context
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Reads what the widgets need from your sheet and writes taps to it, using the
 * same tabs and columns as the web app: Fasts (Started, Ended, Hours, Target (h),
 * Broke with, Note, Source, Check, Leave out), the drinks tab (My Water by
 * default) and Fast start / Fast end on the Tracking row of the day a fast ends.
 */
class Repo(private val context: Context) {
    private val store = Store(context)

    companion object {
        val FAST_COLUMNS = listOf("Started", "Ended", "Hours", "Target (h)", "Broke with", "Note", "Source", "Check", "Leave out")
        const val TRACKING = "Tracking"
        const val SETTINGS = "Settings"
        const val SUPP_LOG = "Supplement log"
        private const val ONE_MINUTE = 1.0 / 1440

        private fun norm(v: Any?) = (v?.toString() ?: "").trim().lowercase().replace(Regex("\\s+"), " ")

        /** Header row (first row) of a table, as name -> index. */
        fun header(rows: List<List<Any?>>): Map<String, Int> =
            rows.firstOrNull().orEmpty().mapIndexed { i, v -> norm(v) to i }.filter { it.first.isNotEmpty() }.reversed().toMap()

        fun cell(r: List<Any?>, i: Int?): Any? = if (i == null) null else r.getOrNull(i)

        fun yes(v: Any?) = v == true || norm(v) in setOf("yes", "y", "true", "1", "x")

        data class Fast(val row: Int, val start: Double, val end: Double?, val target: Double?, val leaveOut: Boolean)

        fun parseFasts(rows: List<List<Any?>>): List<Fast> {
            val h = header(rows)
            return rows.drop(1).mapIndexedNotNull { i, r ->
                val start = Time.parseDateTime(cell(r, h["started"])) ?: return@mapIndexedNotNull null
                val end = Time.parseDateTime(cell(r, h["ended"]))?.takeIf { it > start }
                val target = (cell(r, h["target (h)"]) as? Number)?.toDouble()?.takeIf { it > 0 }
                    ?: cell(r, h["target (h)"])?.toString()?.toDoubleOrNull()?.takeIf { it > 0 }
                Fast(i + 2, start, end, target, yes(cell(r, h["leave out"])))
            }.sortedBy { it.start }
        }

        fun drinksOn(rows: List<List<Any?>>, day: LocalDate): Int = drinkPartsOn(rows, day).values.sum()

        /** Today's ml by ring colour group (water, coffee, tea, other). */
        fun drinkPartsOn(rows: List<List<Any?>>, day: LocalDate): Map<String, Int> {
            val h = header(rows)
            val di = h["date"]
            val vi = h["volume (ml)"]
            val ni = h["drink"]
            val out = mutableMapOf<String, Int>()
            for (r in rows.drop(1)) {
                if (Time.parseDate(cell(r, di)) != day) continue
                val ml = (cell(r, vi) as? Number)?.toInt() ?: cell(r, vi)?.toString()?.toDoubleOrNull()?.toInt() ?: 0
                val g = Drinks.ringGroup(cell(r, ni)?.toString() ?: "")
                out[g] = (out[g] ?: 0) + ml
            }
            return out
        }

        /** Minutes of the day of each supplement tick on `day` (the Supplement log tab). */
        fun suppTimesOn(rows: List<List<Any?>>, day: LocalDate): List<Int> {
            val h = header(rows)
            return rows.drop(1).mapNotNull { r ->
                if (Time.parseDate(cell(r, h["date"])) != day) null else Time.minutesOf(cell(r, h["time"]))
            }.sorted()
        }

        fun fastRow(start: Double, end: Double?, target: Double?, brokeWith: String, source: String): List<Any?> = listOf(
            Time.sheetDateTime(start),
            end?.let { Time.sheetDateTime(it) } ?: "",
            end?.let { Math.round((it - start) * 24 * 100) / 100.0 } ?: "",
            target ?: "",
            Sheets.safeText(brokeWith),
            "",
            Sheets.safeText(source),
            "",
            "",
        )
    }

    private fun sheets(): Sheets = Sheets(context, store.sheetId ?: throw IllegalStateException("Not connected"))

    private fun tabName(settings: Map<String, String>, key: String, default: String) = settings["tab.$key"]?.takeIf { it.isNotBlank() } ?: default

    /** Sends queued taps, then reads the sheet and saves the new state. */
    suspend fun sync(): State {
        val s = sheets()
        for (op in store.pending()) {
            send(s, op)
            store.dequeue(op)
        }
        return refresh(s)
    }

    private suspend fun readSettings(s: Sheets): Map<String, String> {
        val rows = runCatching { s.batchGet(listOf("${s.tab("Settings")}!A:B"), "FORMATTED_VALUE").first() }.getOrDefault(emptyList())
        val out = mutableMapOf<String, String>()
        for (r in rows) {
            val k = r.getOrNull(0)?.toString()?.trim().orEmpty()
            if (k.isEmpty() || k.lowercase() == "key") continue
            out[k] = r.getOrNull(1)?.toString()?.trim().orEmpty()
        }
        store.settings = out
        return out
    }

    private suspend fun refresh(s: Sheets): State {
        val settings = readSettings(s)
        val fastsTab = tabName(settings, "fasts", "Fasts")
        val drinksTab = tabName(settings, "drinks", "My Water")
        val suppTab = tabName(settings, "supplement_log", SUPP_LOG)
        val titles = s.titles()
        val ranges = listOfNotNull(
            if (fastsTab in titles) "${s.tab(fastsTab)}!A:I" else null,
            if (drinksTab in titles) "${s.tab(drinksTab)}!A:H" else null,
            if (suppTab in titles) "${s.tab(suppTab)}!A:C" else null,
        )
        val got = if (ranges.isEmpty()) emptyList() else s.batchGet(ranges)
        var k = 0
        val fasts = if (fastsTab in titles) parseFasts(got[k++]) else emptyList()
        val today = LocalDate.now()
        val parts = if (drinksTab in titles) drinkPartsOn(got[k++], today) else emptyMap()
        val drinks = parts.values.sum()
        val suppTimes = if (suppTab in titles) suppTimesOn(got[k++], today) else emptyList()

        val goal = settings["fast_goal_hours"]?.toDoubleOrNull()?.takeIf { it > 0 } ?: 18.0
        val running = fasts.lastOrNull { it.end == null && !it.leaveOut }
        val last = fasts.lastOrNull { it.end != null && !it.leaveOut }
        val rules = Drinks.Rules(settings)
        val st = State(
            fastStart = running?.start,
            fastTarget = running?.target ?: goal,
            lastStart = last?.start,
            lastEnd = last?.end,
            day = Time.isoDate(today),
            drinksMl = drinks,
            drinkParts = parts,
            goalMl = rules.goalMl,
            waterMl = rules.waterMl,
            suppDay = Time.isoDate(today),
            suppTimes = suppTimes,
            needsSignIn = false,
            loadedAt = System.currentTimeMillis(),
        )
        store.state = st
        return st
    }

    // ---------- writing ----------

    private suspend fun ensureTab(s: Sheets, name: String, columns: List<String>) {
        if (name in s.titles()) return
        s.addTab(name)
        s.update(listOf("${s.tab(name)}!A1" to listOf(columns)))
    }

    private suspend fun send(s: Sheets, op: Op) {
        val settings = store.settings
        when (op) {
            is Op.Drink -> {
                val tab = tabName(settings, "drinks", "My Water")
                ensureTab(s, tab, Drinks.COLUMNS)
                val t = Time.fromSerial(op.at)
                val date = Time.isoDate(t.toLocalDate())
                val time = Time.hm(t)
                // Already there (an earlier send that lost its answer)? Don't add it twice.
                val rows = s.batchGet(listOf("${s.tab(tab)}!A:H"), "FORMATTED_VALUE").first()
                val h = header(rows)
                val dup = rows.drop(1).any { r ->
                    Time.parseDate(cell(r, h["date"])) == t.toLocalDate() && cell(r, h["time"])?.toString()?.take(5) == time &&
                        norm(cell(r, h["drink"])) == norm(op.name) && cell(r, h["volume (ml)"])?.toString()?.toDoubleOrNull()?.toInt() == op.ml &&
                        norm(cell(r, h["source"])) == "app"
                }
                if (!dup) s.append("${s.tab(tab)}!A:H", listOf(Drinks.row(date, time, op.name, op.ml, Drinks.Rules(settings))))
            }
            is Op.FastStart -> {
                val tab = tabName(settings, "fasts", "Fasts")
                ensureTab(s, tab, FAST_COLUMNS)
                val fasts = parseFasts(s.batchGet(listOf("${s.tab(tab)}!A:I")).first())
                if (fasts.any { Math.abs(it.start - op.at) < ONE_MINUTE }) return
                s.append("${s.tab(tab)}!A:I", listOf(fastRow(op.at, null, op.target, "", "App")))
            }
            is Op.FastEnd -> {
                val tab = tabName(settings, "fasts", "Fasts")
                ensureTab(s, tab, FAST_COLUMNS)
                val fasts = parseFasts(s.batchGet(listOf("${s.tab(tab)}!A:I")).first())
                val existing = fasts.firstOrNull { Math.abs(it.start - op.start) < ONE_MINUTE }
                val row = fastRow(op.start, op.at, op.target ?: existing?.target, op.brokeWith, "App")
                if (existing != null) s.update(listOf("${s.tab(tab)}!A${existing.row}:I${existing.row}" to listOf(row)))
                else s.append("${s.tab(tab)}!A:I", listOf(row))
                writeTracking(s, settings, op.start, op.at)
            }
            is Op.Setting -> {
                // Settings rows are: key | value | note.
                ensureTab(s, SETTINGS, listOf("Key", "Value", "Note"))
                val keys = s.batchGet(listOf("${s.tab(SETTINGS)}!A:A"), "FORMATTED_VALUE").first()
                val i = keys.indexOfFirst { norm(it.getOrNull(0)) == norm(op.key) }
                val value = Sheets.safeText(op.value)
                if (i >= 0) s.update(listOf("${s.tab(SETTINGS)}!B${i + 1}" to listOf(listOf<Any?>(value))))
                else s.append("${s.tab(SETTINGS)}!A:C", listOf(listOf(op.key, value, "Phone reminders")))
            }
        }
    }

    /**
     * Fills Fast start and Fast end on the Tracking row of the day the fast
     * ended, skipping formula cells. A fast of 24 h or more keeps the start's
     * date, as the sheet already does (same rules as the web app).
     */
    private suspend fun writeTracking(s: Sheets, settings: Map<String, String>, start: Double, end: Double) {
        val tracking = tabName(settings, "tracking", TRACKING)
        if (tracking !in s.titles()) return
        val endT = Time.fromSerial(end + 1.0 / 2880)
        val startT = Time.fromSerial(start + 1.0 / 2880)
        val date = endT.toLocalDate()
        val sameOrDayBefore = startT.toLocalDate() == date || startT.toLocalDate().plusDays(1) == date
        val long = (end - start) * 24 >= 24 || !sameOrDayBefore
        val fastStart = if (long) "${startT.dayOfMonth}/${"%02d".format(startT.monthValue)}/${startT.year} ${Time.hm(startT)}" else Time.hm(startT)
        val fastEnd = Time.hm(endT)

        val (head, colA) = s.batchGet(listOf("${s.tab(tracking)}!1:6", "${s.tab(tracking)}!A:A"))
        val nameRow = head.indexOfFirst { norm(it.getOrNull(0)) == "date" }
        if (nameRow < 0) return
        val names = head[nameRow]
        val cs = findColumn(names, settings["column.fastStart"], "fast start") ?: return
        val ce = findColumn(names, settings["column.fastEnd"], "fast end") ?: return
        var row = colA.indexOfFirst { Time.parseDate(it.getOrNull(0)) == date }.takeIf { it > nameRow }?.plus(1)
        var formulas: List<Any?> = emptyList()
        if (row != null) {
            formulas = s.batchGet(listOf("${s.tab(tracking)}!$row:$row"), "FORMULA").firstOrNull()?.firstOrNull().orEmpty()
        } else {
            row = Sheets.rowOf(s.append("${s.tab(tracking)}!A:A", listOf(listOf(Time.isoDate(date))))) ?: return
        }
        val isFormula = { i: Int -> formulas.getOrNull(i)?.toString()?.startsWith("=") == true }
        val writes = listOf(cs to fastStart, ce to fastEnd).filter { !isFormula(it.first) }
            .map { "${s.tab(tracking)}!${Sheets.columnLetter(it.first)}$row" to listOf(listOf<Any?>(it.second)) }
        s.update(writes)
    }

    /** A column by header name; a Settings override like "Fasting › Fast start" uses its last part. */
    private fun findColumn(names: List<Any?>, override: String?, default: String): Int? {
        val want = override?.split('›', '>')?.last()?.let { norm(it) }?.takeIf { it.isNotEmpty() } ?: default
        return names.indexOfFirst { norm(it) == want }.takeIf { it >= 0 }
    }

    // ---------- taps (update the widget straight away, send in the background) ----------

    fun addDrink(name: String, ml: Int, at: LocalDateTime = LocalDateTime.now()) {
        val op = Op.Drink(Op.newId(), Time.toSerial(at), name, ml)
        store.enqueue(op)
        val st = store.state
        if (at.toLocalDate() == LocalDate.now()) {
            val today = Time.isoDate(LocalDate.now())
            val parts = (if (st.day == today) st.drinkParts else emptyMap()).toMutableMap()
            val g = Drinks.ringGroup(name)
            parts[g] = (parts[g] ?: 0) + ml
            store.state = st.copy(day = today, drinksMl = (if (st.day == today) st.drinksMl else 0) + ml, drinkParts = parts)
        }
    }

    fun startFast(at: LocalDateTime = LocalDateTime.now()) {
        val st = store.state
        if (st.fasting) return
        val goal = store.settings["fast_goal_hours"]?.toDoubleOrNull()?.takeIf { it > 0 } ?: 18.0
        val serial = Time.toSerial(at)
        store.enqueue(Op.FastStart(Op.newId(), serial, null))
        store.state = st.copy(fastStart = serial, fastTarget = goal)
    }

    fun endFast(at: LocalDateTime = LocalDateTime.now(), brokeWith: String = "Food") {
        val st = store.state
        val start = st.fastStart ?: return
        val serial = Math.max(Time.toSerial(at), start + ONE_MINUTE)
        store.enqueue(Op.FastEnd(Op.newId(), start, serial, brokeWith, null))
        store.state = st.copy(fastStart = null, lastStart = start, lastEnd = serial)
    }
}
