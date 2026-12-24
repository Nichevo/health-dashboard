package app.healthdash

import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Reads what the widgets need from your tabs and writes taps to them, using the
 * same tabs and columns as the web app: Fasts (Started, Ended, Hours, Target (h),
 * Broke with, Note, Source, Check, Leave out), the drinks tab (My Water by
 * default) and Fast start / Fast end on the Tracking row of the day a fast ends.
 * It's the same in your Google sheet and in your own database.
 */
class Tabs(private val s: Cells, private val settings: Map<String, String>) {
    companion object {
        const val TRACKING = "Tracking"
        const val SETTINGS = "Settings"
        val FAST_COLUMNS = listOf("Started", "Ended", "Hours", "Target (h)", "Broke with", "Note", "Source", "Check", "Leave out")

        /** The Settings tab, as key and value. */
        suspend fun settings(s: Cells): Map<String, String> {
            val rows = try {
                s.batchGet(listOf("${s.tab(SETTINGS)}!A:B")).first()
            } catch (e: HttpError) {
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
            return out
        }
    }

    private fun tabName(key: String, default: String) = settings["tab.$key"]?.takeIf { it.isNotBlank() } ?: default
    private val fastsTab = tabName("fasts", "Fasts")
    private val drinksTab = tabName("drinks", "My Water")
    private val suppTab = tabName("supplement_log", Supps.LOG_TAB)
    private val sleepTab = tabName("sleep_times", Sleep.TAB)
    private val checkTab = tabName("checkins", CheckIns.TAB)
    private val tracking = tabName("tracking", TRACKING)

    /** What the widgets show. `withSupps` is for the Today widget: which supplements are due takes a few more tabs. */
    suspend fun read(now: LocalDateTime, withSupps: Boolean): State {
        val today = now.toLocalDate()
        val titles = s.titles()
        val ranges = listOf(fastsTab to "A:I", drinksTab to "A:H", suppTab to if (withSupps) "A:K" else "A:C", sleepTab to "A:F", checkTab to "A:A").filter { it.first in titles }
        val got = if (ranges.isEmpty()) emptyList() else s.batchGet(ranges.map { (t, r) -> "${s.tab(t)}!$r" }, today.minusDays(Supps.DAYS_BACK))
        fun rows(tab: String) = ranges.indexOfFirst { it.first == tab }.let { if (it < 0) emptyList() else got[it] }
        val fasts = Repo.parseFasts(rows(fastsTab))
        val parts = Repo.drinkPartsOn(rows(drinksTab), today)
        val nights = Sleep.parse(rows(sleepTab))
        // Which check-in parts are saved for today: find today's row from column A, then read it.
        val checkDay = CheckIns.dayFor(now)
        var checkDone = emptySet<String>()
        val r = rows(checkTab).indexOfLast { Time.parseDate(it.getOrNull(0)) == checkDay }
        if (r > 0) {
            val (head, row) = s.batchGet(listOf("${s.tab(checkTab)}!1:1", "${s.tab(checkTab)}!${r + 1}:${r + 1}"))
            checkDone = CheckIns.doneParts(head + row, checkDay)
        }
        val suppDue = if (withSupps) loadSupps(titles, today, rows(suppTab)).data.due(today) else emptyList()
        val openNight = Sleep.open(nights, Time.toSerial(now))
        val lastNight = Sleep.last(nights)

        val goal = settings["fast_goal_hours"]?.toDoubleOrNull()?.takeIf { it > 0 } ?: 18.0
        val running = fasts.lastOrNull { it.end == null && !it.leaveOut }
        val shortH = Repo.shortHours(settings)
        // "Last fast" skips short fasts; "since" counts from the last end of any fast.
        val ended = fasts.lastOrNull { it.end != null && !it.leaveOut }
        val last = fasts.lastOrNull { it.end != null && !it.leaveOut && !it.short(shortH) }
        val rules = Drinks.Rules(settings)
        return State(
            fastStart = running?.start,
            fastTarget = running?.target ?: goal,
            lastStart = last?.start,
            lastEnd = last?.end,
            eatSince = ended?.end,
            shortHours = ended?.takeIf { it.short(shortH) }?.let { (it.end!! - it.start) * 24 },
            day = Time.isoDate(today),
            drinksMl = parts.values.sum(),
            drinkParts = parts,
            drinkSeq = Repo.drinkSeqOn(rows(drinksTab), today),
            recentDrinks = Repo.recentDrinks(rows(drinksTab), today),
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
            suppTimes = Repo.suppTimesOn(rows(suppTab), today),
            suppDue = suppDue,
            needsSignIn = false,
            loadedAt = System.currentTimeMillis(),
        )
    }

    // ---------- writing ----------

    private suspend fun ensureTab(name: String, columns: List<String>) {
        if (name in s.titles()) return
        s.addTab(name)
        s.update(listOf("${s.tab(name)}!A1" to listOf(columns)))
    }

    /** Saves a tap. One that's there already (an earlier send that lost its answer) isn't added twice. */
    suspend fun send(op: Op) {
        when (op) {
            is Op.Drink -> sendDrink(op)
            is Op.FastStart -> {
                ensureTab(fastsTab, FAST_COLUMNS)
                if (fastsSince(op.at).any { Repo.sameMinute(it.start, op.at) }) return
                s.append("${s.tab(fastsTab)}!A:I", listOf(Repo.fastRow(op.at, null, op.target, "", "App")))
            }
            is Op.FastEnd -> sendFastEnd(op)
            is Op.Sleep -> sendSleep(op)
            is Op.CheckIn -> sendCheckIn(op)
            is Op.Supps -> sendSupps(op)
            is Op.Setting -> {
                // Settings rows are: key | value | note.
                ensureTab(SETTINGS, listOf("Key", "Value", "Note"))
                val keys = s.batchGet(listOf("${s.tab(SETTINGS)}!A:A")).first()
                val i = keys.indexOfFirst { Repo.norm(it.getOrNull(0)) == Repo.norm(op.key) }
                val value = Sheets.safeText(op.value)
                if (i >= 0) s.update(listOf("${s.tab(SETTINGS)}!B${i + 1}" to listOf(listOf<Any?>(value))))
                else s.append("${s.tab(SETTINGS)}!A:C", listOf(listOf(op.key, value, "Phone reminders")))
            }
        }
    }

    private suspend fun sendDrink(op: Op.Drink) {
        ensureTab(drinksTab, Drinks.COLUMNS)
        val t = Time.fromSerial(op.at)
        val rows = s.batchGet(listOf("${s.tab(drinksTab)}!A:H"), t.toLocalDate()).first()
        val h = Repo.header(rows)
        val there = rows.drop(1).any { r ->
            fun get(name: String) = Repo.cell(r, h[name])
            Time.parseDate(get("date")) == t.toLocalDate() && Time.minutesOf(get("time")) == t.hour * 60 + t.minute &&
                Repo.norm(get("drink")) == Repo.norm(op.name) && get("volume (ml)")?.toString()?.toDoubleOrNull()?.toInt() == op.ml &&
                Repo.norm(get("source")) == "app"
        }
        if (!there) s.append("${s.tab(drinksTab)}!A:H", listOf(Drinks.row(Time.isoDate(t.toLocalDate()), Time.hm(t), op.name, op.ml, Drinks.Rules(settings))))
    }

    private suspend fun fastsSince(start: Double) = Repo.parseFasts(s.batchGet(listOf("${s.tab(fastsTab)}!A:I"), Time.fromSerial(start).toLocalDate()).first())

    private suspend fun sendFastEnd(op: Op.FastEnd) {
        ensureTab(fastsTab, FAST_COLUMNS)
        val matches = fastsSince(op.start).filter { Repo.sameMinute(it.start, op.start) }
        // A start saved twice: end the running copy, not one already ended.
        val existing = matches.firstOrNull { it.end == null } ?: matches.firstOrNull()
        val countAnyway = existing?.countAnyway == true
        val row = Repo.fastRow(op.start, op.at, op.target ?: existing?.target, op.brokeWith, "App", leaveOut = if (countAnyway) "no" else "")
        val updates = mutableListOf<Pair<String, List<List<Any?>>>>()
        if (existing != null) updates += "${s.tab(fastsTab)}!A${existing.row}:I${existing.row}" to listOf(row)
        // Other running copies are left out so none keeps a fast going from the old start.
        for (d in matches.filter { it !== existing && it.end == null && !it.leaveOut }) {
            updates += "${s.tab(fastsTab)}!A${d.row}:I${d.row}" to listOf(Repo.fastRow(d.start, null, d.target, "", "App", "Start saved twice", "yes"))
        }
        if (updates.isNotEmpty()) s.update(updates)
        if (existing == null) s.append("${s.tab(fastsTab)}!A:I", listOf(row))
        // A short fast never replaces the day's real fast in Tracking.
        if (!Repo.isShort(op.start, op.at, countAnyway, Repo.shortHours(settings))) writeTracking(op.start, op.at)
    }

    private class SuppSheet(val data: Supps.Data, val trackingRow: Int?, val logHead: List<String>)

    /** Reads what's needed to say which supplements are due on `date` and what a tick writes. `log` is the Supplement log, when that has been read. */
    private suspend fun loadSupps(titles: List<String>, date: LocalDate, log: List<List<Any?>>? = null): SuppSheet {
        val from = date.minusDays(Supps.DAYS_BACK)
        val want = listOf(
            tabName("plan", Supps.PLAN_TAB) to "A1:Z200",
            tabName("supplement_list", Supps.LIST_TAB) to "A:I",
            suppTab to "A:K",
            tabName("supplement_bottles", Supps.BOTTLE_TAB) to "A:N",
            tracking to "1:6",
            tracking to "A:A",
        )
        val there = want.filter { it.first in titles && (log == null || it.first != suppTab) }
        val got = if (there.isEmpty()) emptyList() else s.batchGet(there.map { (t, r) -> "${s.tab(t)}!$r" }, from)
        fun rows(i: Int) = there.indexOf(want[i]).let { if (it < 0) emptyList() else got[it] }
        val logRows = log ?: rows(2)
        val columns = Supps.columns(rows(4), settings["supplement_group"]?.takeIf { it.isNotBlank() } ?: "Vits")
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
        // The same days of the log as of Tracking, however much of it was read.
        val takes = Supps.parseLog(logRows).filter { it.date >= from }
        val data = Supps.Data(Supps.parsePlan(rows(0)), Supps.parseList(rows(1)), takes, Supps.parseBottles(rows(3)), columns, xDays, date)
        return SuppSheet(data, dated.lastOrNull { it.second == date }?.first, logRows.firstOrNull().orEmpty().map { Repo.norm(it) })
    }

    /** Ticks supplements: rows in the Supplement log and an x in Tracking, as the web app does. */
    private suspend fun sendSupps(op: Op.Supps) {
        ensureTab(suppTab, Supps.LOG_COLUMNS)
        val sheet = loadSupps(s.titles(), LocalDate.parse(op.date))
        val w = sheet.data.writes(op.names, op.slot, LocalDate.parse(op.date), op.time)
        val updates = w.rows.map { (row, cells) -> "${s.tab(suppTab)}!A$row:K$row" to listOf(cells) }.toMutableList()
        // Logs from before bottles existed have no Bottle header yet.
        if (sheet.logHead.isNotEmpty() && "bottle" !in sheet.logHead) updates += "${s.tab(suppTab)}!K1" to listOf(listOf<Any?>("Bottle"))
        if (w.marks.isNotEmpty()) {
            val row = sheet.trackingRow ?: Sheets.rowOf(s.append("${s.tab(tracking)}!A:A", listOf(listOf(op.date))))
            if (row != null) updates += w.marks.map { "${s.tab(tracking)}!${Sheets.columnLetter(it)}$row" to listOf(listOf<Any?>("x")) }
        }
        // Log rows go first: if this stops half way, the next try sees them, adds none twice and fills in the marks.
        if (w.appends.isNotEmpty()) s.append("${s.tab(suppTab)}!A:K", w.appends)
        s.update(updates)
    }

    /** Writes one part of a day's check-in into its row, adding any missing columns at the end (as the web app does). */
    private suspend fun sendCheckIn(op: Op.CheckIn) {
        val timeCol = CheckIns.timeHeader(op.part)
        val need = op.answers.keys.toList() + timeCol
        ensureTab(checkTab, listOf("Date", "Time") + need.filter { it != "Time" } + listOf("Tags", "Note"))
        val day = LocalDate.parse(op.date)
        val (headRows, colA) = s.batchGet(listOf("${s.tab(checkTab)}!1:1", "${s.tab(checkTab)}!A:A"), day)
        val head = headRows.firstOrNull().orEmpty().map { it?.toString()?.trim().orEmpty() }.toMutableList()
        val before = head.size
        for (h in listOf("Date", "Time") + need) if (h !in head) head.add(h)
        if (head.size != before) s.update(listOf("${s.tab(checkTab)}!A1:${Sheets.columnLetter(head.size - 1)}1" to listOf(head.map { it as Any? })))
        val found = colA.indexOfLast { Time.parseDate(it.getOrNull(0)) == day }
        val row = if (found > 0) found + 1 else Sheets.rowOf(s.append("${s.tab(checkTab)}!A:A", listOf(listOf(op.date)))) ?: return
        val cells = op.answers.entries.map { it.key to it.value as Any? } + (timeCol to op.time)
        s.update(cells.map { (h, v) -> "${s.tab(checkTab)}!${Sheets.columnLetter(head.indexOf(h))}$row" to listOf(listOf(v)) })
    }

    /** Same rules as the web app's sendSleepOp, writing only the cells it changes. */
    private suspend fun sendSleep(op: Op.Sleep) {
        val tab = sleepTab
        ensureTab(tab, Sleep.COLUMNS)
        var rows = s.batchGet(listOf("${s.tab(tab)}!A:F"), Time.fromSerial(op.bed ?: op.at).toLocalDate()).first()
        // Tabs made before Lights out get its header in F, if F is free.
        val head = rows.firstOrNull().orEmpty().map { it?.toString()?.trim().orEmpty() }
        if (head.isNotEmpty() && "Lights out" !in head && head.size <= 5) {
            s.update(listOf("${s.tab(tab)}!F1" to listOf(listOf<Any?>("Lights out"))))
            rows = listOf(head.take(5) + List(5 - head.size.coerceAtMost(5)) { "" } + "Lights out") + rows.drop(1)
        }
        val h = Repo.header(rows)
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
    private suspend fun writeTracking(start: Double, end: Double) {
        if (tracking !in s.titles()) return
        val endT = Time.fromSerial(end + 1.0 / 2880)
        val startT = Time.fromSerial(start + 1.0 / 2880)
        val date = endT.toLocalDate()
        val sameOrDayBefore = startT.toLocalDate() == date || startT.toLocalDate().plusDays(1) == date
        val long = (end - start) * 24 >= 24 || !sameOrDayBefore
        val fastStart = if (long) Time.sheetDateTime(start) else Time.hm(startT)
        val fastEnd = Time.hm(endT)

        val (head, colA) = s.batchGet(listOf("${s.tab(tracking)}!1:6", "${s.tab(tracking)}!A:A"), date)
        val nameRow = head.indexOfFirst { Repo.norm(it.getOrNull(0)) == "date" }
        if (nameRow < 0) return
        val names = head[nameRow]
        val cs = findColumn(names, settings["column.fastStart"], "fast start") ?: return
        val ce = findColumn(names, settings["column.fastEnd"], "fast end") ?: return
        var row = colA.indexOfFirst { Time.parseDate(it.getOrNull(0)) == date }.takeIf { it > nameRow }?.plus(1)
        var formulas: List<Any?> = emptyList()
        if (row != null) formulas = s.formulas("${s.tab(tracking)}!$row:$row")
        else row = Sheets.rowOf(s.append("${s.tab(tracking)}!A:A", listOf(listOf(Time.isoDate(date))))) ?: return
        val isFormula = { i: Int -> formulas.getOrNull(i)?.toString()?.startsWith("=") == true }
        val writes = listOf(cs to fastStart, ce to fastEnd).filter { !isFormula(it.first) }
            .map { "${s.tab(tracking)}!${Sheets.columnLetter(it.first)}$row" to listOf(listOf<Any?>(it.second)) }
        s.update(writes)
    }

    /** A column by header name; a Settings override like "Fasting › Fast start" uses its last part. */
    private fun findColumn(names: List<Any?>, override: String?, default: String): Int? {
        val want = override?.split('›', '>')?.last()?.let { Repo.norm(it) }?.takeIf { it.isNotEmpty() } ?: default
        return names.indexOfFirst { Repo.norm(it) == want }.takeIf { it >= 0 }
    }
}
