package app.healthdash

import android.content.SharedPreferences
import java.time.LocalDate
import java.time.LocalDateTime

// Stand-ins for what the app talks to. Everything in them is made up.

/** Tabs in memory, with the ways of Google Sheets that the app relies on. */
open class FakeSheet(vararg tabs: Pair<String, List<List<Any?>>>) : Cells {
    val tabs = linkedMapOf(*tabs.map { (name, rows) -> name to rows.map { it.toMutableList() }.toMutableList() }.toTypedArray())

    /** Thrown instead of an answer: the app is offline, or it's told to go away. */
    var down: Exception? = null

    /** Gets each change before it's made. */
    var before: (String) -> Unit = {}
    var reads = 0

    private class Place(val tab: String, val left: Int, val right: Int, val top: Int, val bottom: Int)

    private fun place(range: String): Place {
        val m = Regex("""^'((?:[^']|'')+)'!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$""").find(range) ?: throw HttpError(400, "Unable to parse range: $range")
        val (name, a, top, b, bottom) = m.destructured
        val one = ':' !in range.substringAfterLast('!')
        fun column(s: String) = s.fold(0) { n, c -> n * 26 + (c - 'A' + 1) } - 1
        val from = top.toIntOrNull() ?: 1
        val tab = name.replace("''", "'")
        if (tab !in tabs) throw HttpError(400, "Unable to parse range: $range")
        return Place(tab, if (a.isEmpty()) 0 else column(a), if (one) column(a) else if (b.isEmpty()) 999 else column(b), from - 1, if (one) from else bottom.toIntOrNull() ?: Int.MAX_VALUE)
    }

    private fun blank(v: Any?) = v == null || v == ""

    /** What the sheet makes of what you type. */
    private fun typed(v: Any?): Any? {
        val s = v as? String ?: return v
        if (s.startsWith("'")) return s.drop(1)
        Regex("""^\d{4}-\d\d-\d\d$""").find(s)?.let { return Math.round(Time.toSerial(LocalDate.parse(s).atStartOfDay())) }
        if (Regex("""^\d\d:\d\d$""").matches(s)) return Time.minutesOf(s)!! / 1440.0
        return Time.parseDateTime(s) ?: s
    }

    private fun put(tab: String, row: Int, left: Int, cells: List<Any?>) {
        val rows = tabs.getValue(tab)
        while (rows.size <= row) rows += mutableListOf<Any?>()
        cells.forEachIndexed { i, v ->
            while (rows[row].size <= left + i) rows[row] += ""
            rows[row][left + i] = typed(v)
        }
    }

    private fun check(what: String? = null) {
        down?.let { throw it }
        if (what != null) before(what)
    }

    override suspend fun titles(): List<String> = check().let { tabs.keys.toList() }

    override suspend fun batchGet(ranges: List<String>, since: LocalDate?): List<List<List<Any?>>> {
        check()
        reads++
        return ranges.map { range ->
            val p = place(range)
            tabs.getValue(p.tab).drop(p.top).take(p.bottom - p.top)
                .map { r -> r.drop(p.left).take(p.right - p.left + 1).dropLastWhile(::blank) }
                .dropLastWhile { it.isEmpty() }
        }
    }

    override suspend fun formulas(range: String) = batchGet(listOf(range)).first().firstOrNull().orEmpty()

    override suspend fun append(range: String, values: List<List<Any?>>): String {
        check("append $range")
        val p = place(range)
        val at = tabs.getValue(p.tab).indexOfLast { r -> r.drop(p.left).take(p.right - p.left + 1).any { !blank(it) } } + 1
        values.forEachIndexed { i, r -> put(p.tab, at + i, p.left, r) }
        // Without quotes when the name can do without, as Google does.
        val name = if (Regex("[A-Za-z0-9]+").matches(p.tab)) p.tab else tab(p.tab)
        return "$name!${Sheets.columnLetter(p.left)}${at + 1}:${Sheets.columnLetter(p.left + values[0].size - 1)}${at + values.size}"
    }

    override suspend fun update(updates: List<Pair<String, List<List<Any?>>>>) {
        check("update ${updates.map { it.first }}")
        for ((range, values) in updates) place(range).let { p -> values.forEachIndexed { i, r -> put(p.tab, p.top + i, p.left, r) } }
    }

    override suspend fun addTab(name: String) {
        check("addTab $name")
        tabs[name] = mutableListOf()
    }

    /** The rows of a tab, without what's blank at their ends. */
    fun rows(tab: String): List<List<Any?>> = tabs[tab].orEmpty().map { r -> r.dropLastWhile(::blank) }
}

/** The same behind the dashboard's door. */
class FakeDatabase(vararg tabs: Pair<String, List<List<Any?>>>) : FakeSheet(*tabs), Door {
    var leads = false
    var log = 0
    var run: Run? = null
    val looks = mutableListOf<String>()
    val checks = mutableListOf<Pair<LocalDate, List<String>>>()

    init {
        before = { log++ }
    }

    override suspend fun look(mark: String, version: String, shows: Boolean): Look {
        down?.let { throw it }
        looks += "$mark $version $shows"
        return Look(leads, "$log", mark != "$log", run)
    }

    override suspend fun check(day: LocalDate, off: List<String>) {
        down?.let { throw it }
        checks += day to off
    }
}

/** A phone with a clock that stands still. */
class FakePhone(private val sheet: FakeSheet, private val database: FakeDatabase, var now: LocalDateTime) : Repo.Phone {
    override val version = "1.0.30"
    override var shows = true
    override var hasToday = true
    var asked: OwnSheet.Key? = null
    val runs = mutableListOf<Run>()

    override fun sheet(id: String) = sheet
    override fun database(host: String, key: OwnSheet.Key): Door {
        asked = key
        return database
    }
    override fun ran(run: Run) { runs += run }
    override fun now() = now
}

/** What the app keeps, in memory. */
class FakePrefs : SharedPreferences, SharedPreferences.Editor {
    private val all = mutableMapOf<String, Any?>()

    override fun getAll() = all
    override fun contains(key: String) = key in all
    override fun edit() = this
    override fun getString(key: String, d: String?) = all[key] as String? ?: d
    override fun getBoolean(key: String, d: Boolean) = all[key] as Boolean? ?: d
    override fun getLong(key: String, d: Long) = all[key] as Long? ?: d
    override fun getInt(key: String, d: Int) = all[key] as Int? ?: d
    override fun getFloat(key: String, d: Float) = all[key] as Float? ?: d
    override fun getStringSet(key: String, d: MutableSet<String>?) = d
    override fun registerOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) {}
    override fun unregisterOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) {}

    private fun put(key: String, v: Any?) = apply { if (v == null) all.remove(key) else all[key] = v }
    override fun putString(key: String, v: String?) = put(key, v)
    override fun putStringSet(key: String, v: MutableSet<String>?) = put(key, v)
    override fun putBoolean(key: String, v: Boolean) = put(key, v)
    override fun putLong(key: String, v: Long) = put(key, v)
    override fun putInt(key: String, v: Int) = put(key, v)
    override fun putFloat(key: String, v: Float) = put(key, v)
    override fun remove(key: String) = put(key, null)
    override fun clear() = apply { all.clear() }
    override fun commit() = true
    override fun apply() {}
}

/** Turns the text round, so a test sees that it isn't stored as it is. */
object FakeVault : Vault {
    override fun lock(text: String) = text.reversed()
    override fun open(locked: String): String? = locked.reversed()
}

fun fakeStore(database: Boolean = true) = Store(FakePrefs(), FakeVault).apply {
    host = "health.example.com"
    sheetId = "made-up-sheet-made-up"
    if (database) key = OwnSheet.Key("made-up.access", "made-up-secret")
}
