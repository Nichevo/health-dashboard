package app.healthdash

import android.content.Context
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
        private const val ONE_MINUTE = 1.0 / 1440

        /** One sync at a time in this app, so a queued tap is never sent twice. */
        private val syncLock = Mutex()

        /** Fasts under this many hours are short: kept, but not counted (Settings fast_short_hours). */
        const val SHORT_FAST_H = 6.0

        fun shortHours(settings: Map<String, String>) = settings["fast_short_hours"]?.toDoubleOrNull()?.takeIf { it >= 0 } ?: SHORT_FAST_H

        /** A finished fast under the cut-off that wasn't marked to count anyway ("no" in Leave out). */
        fun isShort(start: Double, end: Double?, countAnyway: Boolean, shortH: Double) =
            end != null && !countAnyway && (end - start) * 24 < shortH

        /** The sheet turned this one request down; trying it again as it is won't help. Sign-in, access and "too busy" answers are for the whole sync. */
        fun refused(code: Int) = code in 400..499 && code !in setOf(401, 403, 408, 429)

        private fun norm(v: Any?) = (v?.toString() ?: "").trim().lowercase().replace(Regex("\\s+"), " ")

        /** Header row (first row) of a table, as name -> index. */
        fun header(rows: List<List<Any?>>): Map<String, Int> =
            rows.firstOrNull().orEmpty().mapIndexed { i, v -> norm(v) to i }.filter { it.first.isNotEmpty() }.reversed().toMap()

        fun cell(r: List<Any?>, i: Int?): Any? = if (i == null) null else r.getOrNull(i)

        fun yes(v: Any?) = v == true || norm(v) in setOf("yes", "y", "true", "1", "x")
        fun no(v: Any?) = norm(v) in setOf("no", "n", "false", "0", "count")

        data class Fast(val row: Int, val start: Double, val end: Double?, val target: Double?, val leaveOut: Boolean, val countAnyway: Boolean = false) {
            fun short(shortH: Double) = isShort(start, end, countAnyway, shortH)
        }

        fun parseFasts(rows: List<List<Any?>>): List<Fast> {
            val h = header(rows)
            return rows.drop(1).mapIndexedNotNull { i, r ->
                val start = Time.parseDateTime(cell(r, h["started"])) ?: return@mapIndexedNotNull null
                val end = Time.parseDateTime(cell(r, h["ended"]))?.takeIf { it > start }
                val target = (cell(r, h["target (h)"]) as? Number)?.toDouble()?.takeIf { it > 0 }
                    ?: cell(r, h["target (h)"])?.toString()?.toDoubleOrNull()?.takeIf { it > 0 }
                Fast(i + 2, start, end, target, yes(cell(r, h["leave out"])), no(cell(r, h["leave out"])))
            }.sortedBy { it.start }
        }

        /** Today's drinks in time order as (group, ml), merging next drinks of the same group. */
        fun drinkSeqOn(rows: List<List<Any?>>, day: LocalDate): List<Pair<String, Int>> {
            val h = header(rows)
            val list = rows.drop(1).mapNotNull { r ->
                if (Time.parseDate(cell(r, h["date"])) != day) return@mapNotNull null
                val v = cell(r, h["volume (ml)"])
                val ml = (v as? Number)?.toInt() ?: v?.toString()?.toDoubleOrNull()?.toInt() ?: 0
                Triple(Time.minutesOf(cell(r, h["time"])) ?: 0, Drinks.ringGroup(cell(r, h["drink"])?.toString() ?: ""), ml)
            }.sortedBy { it.first }
            return mergeSeq(list.map { it.second to it.third })
        }

        fun mergeSeq(items: List<Pair<String, Int>>): List<Pair<String, Int>> {
            val out = mutableListOf<Pair<String, Int>>()
            for ((g, ml) in items) {
                if (ml <= 0) continue
                if (out.isNotEmpty() && out.last().first == g) out[out.size - 1] = g to out.last().second + ml else out.add(g to ml)
            }
            return out
        }

        /** Drinks had in the `days` before `today`, most used first (usual spelling, else the latest row). */
        fun recentDrinks(rows: List<List<Any?>>, today: LocalDate, days: Long = 60, max: Int = 6): List<String> {
            val h = header(rows)
            val from = today.minusDays(days)
            val count = linkedMapOf<String, Pair<String, Int>>()
            for (r in rows.drop(1)) {
                val d = Time.parseDate(cell(r, h["date"])) ?: continue
                if (d.isBefore(from) || d.isAfter(today)) continue
                val name = cell(r, h["drink"])?.toString()?.trim().orEmpty()
                if (name.isEmpty()) continue
                val k = Drinks.key(name)
                count[k] = (Drinks.kind(name)?.name ?: name) to ((count[k]?.second ?: 0) + 1)
            }
            return count.values.sortedByDescending { it.second }.map { it.first }.take(max)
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

        fun fastRow(start: Double, end: Double?, target: Double?, brokeWith: String, source: String, note: String = "", leaveOut: String = ""): List<Any?> = listOf(
            Time.sheetDateTime(start),
            end?.let { Time.sheetDateTime(it) } ?: "",
            end?.let { Math.round((it - start) * 24 * 100) / 100.0 } ?: "",
            target ?: "",
            Sheets.safeText(brokeWith),
            Sheets.safeText(note),
            Sheets.safeText(source),
            "",
            leaveOut,
        )
    }

    private fun sheets(): Sheets = Sheets(context, store.sheetId ?: throw IllegalStateException("Not connected"))

    private fun tabName(settings: Map<String, String>, key: String, default: String) = settings["tab.$key"]?.takeIf { it.isNotBlank() } ?: default

    /**
     * Sends queued taps, then reads the sheet and saves the new state. A tap
     * the sheet refuses stays queued without holding up the others. A tap made
     * while this was running goes too, so the state read back includes it.
     */
    suspend fun sync(): State = syncLock.withLock {
        val s = sheets()
        val stuck = mutableSetOf<String>()
        fun waiting() = store.pending().filter { it.id !in stuck }
        var state: State
        var rounds = 0
        do {
            for (op in waiting()) {
                try {
                    send(s, op)
                    store.dequeue(op)
                } catch (e: Sheets.HttpError) {
                    if (!refused(e.code)) throw e
                    stuck += op.id
                }
            }
            state = refresh(s)
        } while (++rounds < 3 && waiting().isNotEmpty())
        state
    }

    private suspend fun readSettings(s: Sheets): Map<String, String> {
        val rows = try {
            s.batchGet(listOf("${s.tab(SETTINGS)}!A:B"), "FORMATTED_VALUE").first()
        } catch (e: Sheets.HttpError) {
            // No Settings tab yet. Anything else (no signal, too busy) must not
            // put your reminders, quiet hours and goals back to the defaults.
            if (e.code == 400) emptyList() else throw e
        }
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
        val suppTab = tabName(settings, "supplement_log", Supps.LOG_TAB)
        val sleepTab = tabName(settings, "sleep_times", Sleep.TAB)
        val checkTab = tabName(settings, "checkins", CheckIns.TAB)
        val titles = s.titles()
        val ranges = listOfNotNull(
            if (fastsTab in titles) "${s.tab(fastsTab)}!A:I" else null,
            if (drinksTab in titles) "${s.tab(drinksTab)}!A:H" else null,
            if (suppTab in titles) "${s.tab(suppTab)}!A:C" else null,
            if (sleepTab in titles) "${s.tab(sleepTab)}!A:F" else null,
            if (checkTab in titles) "${s.tab(checkTab)}!A:A" else null,
        )
        val got = if (ranges.isEmpty()) emptyList() else s.batchGet(ranges)
        var k = 0
        val fasts = if (fastsTab in titles) parseFasts(got[k++]) else emptyList()
        val today = LocalDate.now()
        val drinkRows = if (drinksTab in titles) got[k++] else emptyList()
        val parts = drinkPartsOn(drinkRows, today)
        val seq = drinkSeqOn(drinkRows, today)
        val drinks = parts.values.sum()
        val suppTimes = if (suppTab in titles) suppTimesOn(got[k++], today) else emptyList()
        val nights = if (sleepTab in titles) Sleep.parse(got[k++]) else emptyList()
        // Which check-in parts are saved for today: find today's row from column A, then read it.
        val checkDay = CheckIns.dayFor(LocalDateTime.now())
        var checkDone = emptySet<String>()
        if (checkTab in titles) {
            val colA = got[k++]
            val r = colA.indexOfLast { Time.parseDate(it.getOrNull(0)) == checkDay }
            if (r > 0) {
                val (head, row) = s.batchGet(listOf("${s.tab(checkTab)}!1:1", "${s.tab(checkTab)}!${r + 1}:${r + 1}"))
                checkDone = CheckIns.doneParts(head + row, checkDay)
            }
        }
        // Which supplements are due takes reading a few more tabs, so only when the Today widget is there to show it.
        val suppDue = if (Widgets.hasToday(context)) loadSupps(s, settings, titles, today).data.due(today) else emptyList()
        val openNight = Sleep.open(nights, Time.nowSerial())
        val lastNight = Sleep.last(nights)

        val goal = settings["fast_goal_hours"]?.toDoubleOrNull()?.takeIf { it > 0 } ?: 18.0
        val running = fasts.lastOrNull { it.end == null && !it.leaveOut }
        val shortH = shortHours(settings)
        // "Last fast" skips short fasts; "since" counts from the last end of any fast.
        val ended = fasts.lastOrNull { it.end != null && !it.leaveOut }
        val last = fasts.lastOrNull { it.end != null && !it.leaveOut && !it.short(shortH) }
        val rules = Drinks.Rules(settings)
        val st = State(
            fastStart = running?.start,
            fastTarget = running?.target ?: goal,
            lastStart = last?.start,
            lastEnd = last?.end,
            eatSince = ended?.end,
            shortHours = ended?.takeIf { it.short(shortH) }?.let { (it.end!! - it.start) * 24 },
            day = Time.isoDate(today),
            drinksMl = drinks,
            drinkParts = parts,
            drinkSeq = seq,
            recentDrinks = recentDrinks(drinkRows, today),
            bedOpen = openNight?.bed,
            lightsOpen = openNight?.lights,
            lastBed = lastNight?.bed,
            lastLights = lastNight?.lights,
            lastUp = lastNight?.up,
            sleepGoal = settings["sleep_goal_hours"]?.toDoubleOrNull()?.takeIf { it > 0 } ?: 7.0,
            checkDay = Time.isoDate(checkDay),
            checkDone = checkDone,
            goalMl = rules.goalMl,
            waterMl = rules.waterMl,
            suppDay = Time.isoDate(today),
            suppTimes = suppTimes,
            suppDue = suppDue,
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
                val matches = fasts.filter { Math.abs(it.start - op.start) < ONE_MINUTE }
                // A start saved twice: end the running copy, not one already ended.
                val existing = matches.firstOrNull { it.end == null } ?: matches.firstOrNull()
                val countAnyway = existing?.countAnyway == true
                val row = fastRow(op.start, op.at, op.target ?: existing?.target, op.brokeWith, "App", leaveOut = if (countAnyway) "no" else "")
                val updates = mutableListOf<Pair<String, List<List<Any?>>>>()
                if (existing != null) updates += "${s.tab(tab)}!A${existing.row}:I${existing.row}" to listOf(row)
                // Other running copies are left out so none keeps a fast going from the old start.
                for (d in matches.filter { it !== existing && it.end == null && !it.leaveOut }) {
                    updates += "${s.tab(tab)}!A${d.row}:I${d.row}" to listOf(fastRow(d.start, null, d.target, "", "App", "Start saved twice", "yes"))
                }
                if (updates.isNotEmpty()) s.update(updates)
                if (existing == null) s.append("${s.tab(tab)}!A:I", listOf(row))
                // A short fast never replaces the day's real fast in Tracking.
                if (!isShort(op.start, op.at, countAnyway, shortHours(settings))) writeTracking(s, settings, op.start, op.at)
            }
            is Op.Sleep -> sendSleep(s, settings, op)
            is Op.CheckIn -> sendCheckIn(s, settings, op)
            is Op.Supps -> sendSupps(s, settings, op)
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

    private class SuppSheet(val data: Supps.Data, val trackingRow: Int?, val logHead: List<String>)

    /** Reads what's needed to say which supplements are due on `date` and what a tick writes. */
    private suspend fun loadSupps(s: Sheets, settings: Map<String, String>, titles: List<String>, date: LocalDate): SuppSheet {
        val tracking = tabName(settings, "tracking", TRACKING)
        val want = listOf(
            tabName(settings, "plan", Supps.PLAN_TAB) to "A1:Z200",
            tabName(settings, "supplement_list", Supps.LIST_TAB) to "A:I",
            tabName(settings, "supplement_log", Supps.LOG_TAB) to "A:K",
            tabName(settings, "supplement_bottles", Supps.BOTTLE_TAB) to "A:N",
            tracking to "1:6",
            tracking to "A:A",
        )
        val there = want.filter { it.first in titles }
        val got = if (there.isEmpty()) emptyList() else s.batchGet(there.map { (t, r) -> "${s.tab(t)}!$r" })
        fun rows(i: Int) = there.indexOf(want[i]).let { if (it < 0) emptyList() else got[it] }
        val columns = Supps.columns(rows(4), settings["supplement_group"]?.takeIf { it.isNotBlank() } ?: "Vits")
        val from = date.minusDays(Supps.DAYS_BACK)
        val dated = rows(5).mapIndexedNotNull { i, r -> Time.parseDate(r.getOrNull(0))?.takeIf { it in from..date }?.let { i + 1 to it } }
        val xDays = mutableMapOf<Int, MutableSet<LocalDate>>()
        if (columns.isNotEmpty() && dated.isNotEmpty()) {
            val first = dated.first().first
            val left = columns.minOf { it.second }
            val x = s.batchGet(listOf("${s.tab(tracking)}!${Sheets.columnLetter(left)}$first:${Sheets.columnLetter(columns.maxOf { it.second })}${dated.last().first}")).first()
            for ((row, day) in dated) for ((_, col) in columns) {
                if (Supps.ticked(x.getOrNull(row - first)?.getOrNull(col - left))) xDays.getOrPut(col) { mutableSetOf() } += day
            }
        }
        val data = Supps.Data(Supps.parsePlan(rows(0)), Supps.parseList(rows(1)), Supps.parseLog(rows(2)), Supps.parseBottles(rows(3)), columns, xDays, date)
        return SuppSheet(data, dated.lastOrNull { it.second == date }?.first, rows(2).firstOrNull().orEmpty().map { norm(it) })
    }

    /** Ticks supplements: rows in the Supplement log and an x in Tracking, as the web app does. */
    private suspend fun sendSupps(s: Sheets, settings: Map<String, String>, op: Op.Supps) {
        val tab = tabName(settings, "supplement_log", Supps.LOG_TAB)
        ensureTab(s, tab, Supps.LOG_COLUMNS)
        val sheet = loadSupps(s, settings, s.titles(), LocalDate.parse(op.date))
        val w = sheet.data.writes(op.names, op.slot, LocalDate.parse(op.date), op.time)
        val updates = w.rows.map { (row, cells) -> "${s.tab(tab)}!A$row:K$row" to listOf(cells) }.toMutableList()
        // Logs from before bottles existed have no Bottle header yet.
        if (sheet.logHead.isNotEmpty() && "bottle" !in sheet.logHead) updates += "${s.tab(tab)}!K1" to listOf(listOf<Any?>("Bottle"))
        val tracking = tabName(settings, "tracking", TRACKING)
        if (w.marks.isNotEmpty()) {
            val row = sheet.trackingRow ?: Sheets.rowOf(s.append("${s.tab(tracking)}!A:A", listOf(listOf(op.date))))
            if (row != null) updates += w.marks.map { "${s.tab(tracking)}!${Sheets.columnLetter(it)}$row" to listOf(listOf<Any?>("x")) }
        }
        // Log rows go first: if this stops half way, the next try sees them, adds none twice and fills in the marks.
        if (w.appends.isNotEmpty()) s.append("${s.tab(tab)}!A:K", w.appends)
        s.update(updates)
    }

    fun takeSupps(slot: String, names: List<String>, at: LocalDateTime = LocalDateTime.now()) {
        if (names.isEmpty()) return
        val today = Time.isoDate(at.toLocalDate())
        store.enqueue(Op.Supps(Op.newId(), today, Time.hm(at), slot, names))
        val st = store.state
        if (st.suppDay != today) return
        store.state = st.copy(
            suppDue = st.suppDue.map { if (it.slot == slot && it.name in names) it.copy(taken = true) else it },
            suppTimes = (st.suppTimes + (at.hour * 60 + at.minute)).sorted(),
        )
    }

    /** Writes one part of a day's check-in into its row, adding any missing columns at the end (as the web app does). */
    private suspend fun sendCheckIn(s: Sheets, settings: Map<String, String>, op: Op.CheckIn) {
        val tab = tabName(settings, "checkins", CheckIns.TAB)
        val timeCol = CheckIns.timeHeader(op.part)
        val need = op.answers.keys.toList() + timeCol
        if (tab !in s.titles()) {
            s.addTab(tab)
            s.update(listOf("${s.tab(tab)}!A1" to listOf(listOf("Date", "Time") + need.filter { it != "Time" } + listOf("Tags", "Note"))))
        }
        val (headRows, colA) = s.batchGet(listOf("${s.tab(tab)}!1:1", "${s.tab(tab)}!A:A"), "FORMATTED_VALUE")
        val head = headRows.firstOrNull().orEmpty().map { it?.toString()?.trim().orEmpty() }.toMutableList()
        val before = head.size
        for (h in listOf("Date", "Time") + need) if (h !in head) head.add(h)
        if (head.size != before) s.update(listOf("${s.tab(tab)}!A1:${Sheets.columnLetter(head.size - 1)}1" to listOf(head.map { it as Any? })))
        val day = java.time.LocalDate.parse(op.date)
        val found = colA.indexOfLast { Time.parseDate(it.getOrNull(0)) == day }
        val row = if (found > 0) found + 1 else Sheets.rowOf(s.append("${s.tab(tab)}!A:A", listOf(listOf(op.date)))) ?: return
        val cells = op.answers.entries.map { it.key to it.value as Any? } + (timeCol to op.time)
        s.update(cells.map { (h, v) -> "${s.tab(tab)}!${Sheets.columnLetter(head.indexOf(h))}$row" to listOf(listOf(v)) })
    }

    fun checkIn(part: String, answers: Map<String, Int>, at: LocalDateTime = LocalDateTime.now()) {
        if (answers.isEmpty()) return
        val day = CheckIns.dayFor(at)
        store.enqueue(Op.CheckIn(Op.newId(), Time.isoDate(day), part, Time.hm(at), answers))
        val st = store.state
        val iso = Time.isoDate(day)
        store.state = st.copy(checkDay = iso, checkDone = (if (st.checkDay == iso) st.checkDone else emptySet()) + part)
    }

    /** Same rules as the web app's sendSleepOp, writing only the cells it changes. */
    private suspend fun sendSleep(s: Sheets, settings: Map<String, String>, op: Op.Sleep) {
        val tab = tabName(settings, "sleep_times", Sleep.TAB)
        ensureTab(s, tab, Sleep.COLUMNS)
        var rows = s.batchGet(listOf("${s.tab(tab)}!A:F")).first()
        // Tabs made before Lights out get its header in F, if F is free.
        val head = rows.firstOrNull().orEmpty().map { it?.toString()?.trim().orEmpty() }
        if (head.isNotEmpty() && "Lights out" !in head && head.size <= 5) {
            s.update(listOf("${s.tab(tab)}!F1" to listOf(listOf<Any?>("Lights out"))))
            rows = listOf(head.take(5) + List(5 - head.size.coerceAtMost(5)) { "" } + "Lights out") + rows.drop(1)
        }
        val h = header(rows)
        val nights = Sleep.parse(rows)
        val col = { name: String, fallback: Int -> Sheets.columnLetter(h[name] ?: fallback) }
        fun newRow(bed: Double?, up: Double?, lights: Double?): List<Any?> = listOf(
            bed?.let { Time.sheetDateTime(it) } ?: "", up?.let { Time.sheetDateTime(it) } ?: "", Sleep.hoursCell(bed, up), "App", "", lights?.let { Time.sheetDateTime(it) } ?: "",
        )
        val bedNight = op.bed?.let { b -> nights.firstOrNull { it.bed != null && Sleep.same(it.bed, b) } }
        when (op.kind) {
            "bed" -> {
                if (nights.any { it.bed != null && Sleep.same(it.bed, op.at) }) return
                s.append("${s.tab(tab)}!A:F", listOf(newRow(op.at, null, null)))
            }
            "lights" -> {
                if (bedNight != null) s.update(listOf("${s.tab(tab)}!${col("lights out", 5)}${bedNight.row}" to listOf(listOf<Any?>(Time.sheetDateTime(op.at)))))
                else if (nights.none { it.bed != null && Sleep.same(it.bed, op.at) }) s.append("${s.tab(tab)}!A:F", listOf(newRow(op.at, null, op.at)))
            }
            else -> {
                if (bedNight != null) s.update(listOf(
                    "${s.tab(tab)}!${col("up", 1)}${bedNight.row}" to listOf(listOf<Any?>(Time.sheetDateTime(op.at))),
                    "${s.tab(tab)}!${col("hours", 2)}${bedNight.row}" to listOf(listOf(Sleep.hoursCell(bedNight.bed, op.at))),
                ))
                else s.append("${s.tab(tab)}!A:F", listOf(newRow(op.bed, op.at, null)))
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
            val seq = mergeSeq((if (st.day == today) st.drinkSeq else emptyList()) + (g to ml))
            store.state = st.copy(day = today, drinksMl = (if (st.day == today) st.drinksMl else 0) + ml, drinkParts = parts, drinkSeq = seq)
        }
        // A new drink joins "Your drinks" straight away; the next sync puts the list in order.
        val recent = store.state.recentDrinks
        if (recent.none { Drinks.key(it) == Drinks.key(name) }) store.state = store.state.copy(recentDrinks = (recent.take(5) + name))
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
        store.state = if (isShort(start, serial, false, shortHours(store.settings)))
            st.copy(fastStart = null, eatSince = serial, shortHours = (serial - start) * 24)
        else st.copy(fastStart = null, lastStart = start, lastEnd = serial, eatSince = serial, shortHours = null)
    }

    // ---------- sleep taps ----------

    fun goToBed(at: LocalDateTime = LocalDateTime.now()) {
        val serial = Time.toSerial(at)
        store.enqueue(Op.Sleep(Op.newId(), "bed", null, serial))
        store.state = store.state.copy(bedOpen = serial, lightsOpen = null)
    }

    fun lightsOut(at: LocalDateTime = LocalDateTime.now()) {
        val st = store.state
        val serial = Time.toSerial(at).let { if (st.bedOpen != null) Math.max(it, st.bedOpen) else it }
        store.enqueue(Op.Sleep(Op.newId(), "lights", st.bedOpen, serial))
        store.state = st.copy(bedOpen = st.bedOpen ?: serial, lightsOpen = serial)
    }

    fun getUp(at: LocalDateTime = LocalDateTime.now()) {
        val st = store.state
        val bed = st.bedOpen
        val serial = Time.toSerial(at).let { if (bed != null) Math.max(it, bed + ONE_MINUTE) else it }
        store.enqueue(Op.Sleep(Op.newId(), "up", bed, serial))
        store.state = if (bed != null) st.copy(bedOpen = null, lightsOpen = null, lastBed = bed, lastLights = st.lightsOpen, lastUp = serial)
        else st.copy(bedOpen = null, lightsOpen = null)
    }
}
