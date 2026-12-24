package app.healthdash

import android.content.Context
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Keeps what the widgets show up to date and sends your taps (Tabs.kt), to
 * whichever leads: your Google sheet or your own database. The dashboard says
 * which one that is, once you have given this phone a key to the database.
 */
class Repo(private val store: Store, private val phone: Phone) {
    constructor(context: Context) : this(Store(context), ThisPhone(context))

    /** What a sync needs from the phone around it. */
    interface Phone {
        /** Of this app, e.g. "1.0.22". */
        val version: String

        /** You'd see it if a run of healthsync went wrong. */
        val shows: Boolean

        /** The Today widget is on the home screen, so the supplements due are worth reading. */
        val hasToday: Boolean

        fun sheet(id: String): Cells
        fun database(host: String, key: OwnSheet.Key): Door
        fun ran(run: Run)
        fun now(): LocalDateTime = LocalDateTime.now()
    }

    private class ThisPhone(private val context: Context) : Phone {
        override val version: String get() = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
        override val shows get() = Notifier.showsRuns(context)
        override val hasToday get() = Widgets.hasToday(context)
        override fun sheet(id: String) = Sheets(context, id)
        override fun database(host: String, key: OwnSheet.Key) = OwnSheet("https://$host", key)
        override fun ran(run: Run) = Notifier.ran(context, run)
    }

    companion object {
        private const val ONE_MINUTE = 1.0 / 1440

        /** The widgets are filled again after this long, also when nothing seems to have changed. */
        private const val FILL_AGAIN_MS = 3 * 3_600_000L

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

        fun norm(v: Any?) = (v?.toString() ?: "").trim().lowercase().replace(Regex("\\s+"), " ")

        /** Header row (first row) of a table, as name -> index. */
        fun header(rows: List<List<Any?>>): Map<String, Int> =
            rows.firstOrNull().orEmpty().mapIndexed { i, v -> norm(v) to i }.filter { it.first.isNotEmpty() }.reversed().toMap()

        fun cell(r: List<Any?>, i: Int?): Any? = if (i == null) null else r.getOrNull(i)

        fun yes(v: Any?) = v == true || norm(v) in setOf("yes", "y", "true", "1", "x")
        fun no(v: Any?) = norm(v) in setOf("no", "n", "false", "0", "count")

        fun sameMinute(a: Double, b: Double) = Math.abs(a - b) < ONE_MINUTE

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

    private fun sheet(): Cells = phone.sheet(store.sheetId ?: throw IllegalStateException("Not connected"))

    /** Your own database, when this phone has a key to it. */
    private fun database(): Door? = store.host?.let { host -> store.key?.let { phone.database(host, it) } }

    /** Asks the dashboard how things stand, above all which of the two leads. */
    private suspend fun look(database: Door): Look = database.look(store.mark, phone.version, phone.shows).also {
        store.databaseLeads = it.databaseLeads
        it.run?.let(phone::ran)
    }

    /** Whether the key to the database opens it. */
    suspend fun tryKey(): Look = syncLock.withLock { look(database() ?: throw OwnSheet.NotLetIn()) }

    /** Where to read and save now, and how the database stands when that has been asked. */
    private class Place(val cells: Cells, val look: Look?)

    /**
     * Your sheet carries on without the database, whatever is the matter with that.
     * While the database leads nothing goes past it: your taps wait on this phone.
     */
    private suspend fun place(): Place {
        val database = database()
        if (store.databaseLeads && database == null) throw OwnSheet.NotLetIn()
        val look = try {
            database?.let { look(it) }
        } catch (e: IOException) {
            if (store.databaseLeads) throw e else null
        }
        if (database == null || look == null) return Place(sheet(), null)
        return Place(if (look.databaseLeads) database else Both(sheet(), database), look)
    }

    /**
     * Sends queued taps, then reads your data and saves the new state. A tap
     * that is refused stays queued without holding up the others. A tap made
     * while this was running goes too, so the state read back includes it.
     */
    suspend fun sync(): State = syncLock.withLock {
        val stuck = mutableSetOf<String>()
        fun waiting() = store.pending().filter { it.id !in stuck }
        var rounds = 0
        do {
            val at = place()
            var sent = false
            try {
                for (op in waiting()) {
                    try {
                        Tabs(at.cells, store.settings).send(op)
                        store.dequeue(op)
                        sent = true
                    } catch (e: HttpError) {
                        if (!refused(e.code)) throw e
                        stuck += op.id
                    }
                }
            } catch (e: OwnSheet.ChangedPlaces) {
                continue // this one and the rest go to the other one
            }
            // A tap that was refused isn't in your data, so it goes from the widgets too.
            if (sent || stuck.isNotEmpty() || !upToDate(at.look)) fill(at, sent)
        } while (++rounds < 3 && waiting().isNotEmpty())
        store.state
    }

    /** Nothing that the widgets show has changed in the database since they were filled, and it's still the same day. */
    private fun upToDate(look: Look?): Boolean {
        if (look == null || !look.databaseLeads || look.changed) return false
        val st = store.state
        val now = phone.now()
        return !st.needsSignIn && st.day == Time.isoDate(now.toLocalDate()) && st.checkDay == Time.isoDate(CheckIns.dayFor(now)) &&
            System.currentTimeMillis() - st.loadedAt in 0..FILL_AGAIN_MS
    }

    private suspend fun fill(at: Place, sent: Boolean) {
        // How far the database had come before it was read, with your own taps: those aren't news the next time.
        val mark = (at.cells as? Door)?.let { if (sent) look(it).mark else at.look?.mark }
        val settings = Tabs.settings(at.cells)
        val state = Tabs(at.cells, settings).read(phone.now(), phone.hasToday)
        store.settings = settings
        store.state = state
        store.mark = mark ?: ""
    }

    /**
     * Once a day while your sheet leads, from midday on: whether the widgets and
     * reminders would get the same from the database. What changed in the sheet
     * itself only gets there by way of the dashboard. So when something differs it
     * looks again in the next hours, before it tells the dashboard.
     */
    suspend fun compareIfDue() = syncLock.withLock {
        val now = phone.now()
        val before = store.compared
        if (store.databaseLeads || !before.due(now)) return
        val database = database() ?: return
        // It counts as a try, also when it comes to nothing.
        val mine = before.next(now)
        store.compared = mine
        if (look(database).databaseLeads) return
        val (there, here) = listOf(sheet(), database).map { cells ->
            val settings = Tabs.settings(cells)
            Same.Seen(settings, Tabs(cells, settings).read(now, phone.hasToday))
        }
        val off = Same.off(there, here)
        if (off.isNotEmpty() && mine.tries < Compared.MOST) return
        database.check(now.toLocalDate(), off)
        store.compared = mine.copy(done = true)
    }

    // ---------- taps (update the widget straight away, send in the background) ----------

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

    fun checkIn(part: String, answers: Map<String, Int>, at: LocalDateTime = LocalDateTime.now()) {
        if (answers.isEmpty()) return
        val day = CheckIns.dayFor(at)
        store.enqueue(Op.CheckIn(Op.newId(), Time.isoDate(day), part, Time.hm(at), answers))
        val st = store.state
        val iso = Time.isoDate(day)
        store.state = st.copy(checkDay = iso, checkDone = (if (st.checkDay == iso) st.checkDone else emptySet()) + part)
    }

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
