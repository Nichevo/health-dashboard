package app.healthdash

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the phone keeps between runs, in the app's private storage:
 * the dashboard address, the sheet ID, the key to your own database, the last
 * state read, the Settings values the widgets use, and taps waiting to be sent.
 * No health history is kept here, only today's totals and the current fast.
 */
class Store(private val p: SharedPreferences, private val vault: Vault = PhoneVault) {
    constructor(context: Context) : this(context.getSharedPreferences("healthdash", Context.MODE_PRIVATE))

    var host: String?
        get() = p.getString("host", null)
        set(v) = p.edit().putString("host", v).apply()

    var sheetId: String?
        get() = p.getString("sheet", null)
        set(v) = p.edit().putString("sheet", v).apply()

    /** What opens your own database for this phone. It's locked away: nothing outside this app has a use for what's stored. */
    var key: OwnSheet.Key?
        get() = p.getString("key", null)?.let(vault::open)?.split(' ')?.takeIf { it.size == 2 }?.let { (id, secret) -> OwnSheet.Key(id, secret) }
        set(v) = p.edit().putString("key", v?.let { vault.lock("${it.id} ${it.secret}") }).apply()

    /** Your own database leads instead of your sheet, by what the dashboard said last. */
    var databaseLeads: Boolean
        get() = p.getBoolean("database_leads", false)
        set(v) = p.edit().putBoolean("database_leads", v).apply()

    /** How far the database had come when the widgets were filled from it. Without one they're filled again. */
    var mark: String
        get() = p.getString("mark", null) ?: ""
        set(v) = p.edit().putString("mark", v).apply()

    var compared: Compared
        get() = p.getString("compared", null)?.let { runCatching { JSONObject(it) }.getOrNull() }?.let { Compared(it.getString("day"), it.getInt("hour"), it.getInt("tries"), it.getBoolean("done")) } ?: Compared()
        set(v) = p.edit().putString("compared", JSONObject().put("day", v.day).put("hour", v.hour).put("tries", v.tries).put("done", v.done).toString()).apply()

    /** The last run of healthsync that needs no more telling. */
    var runTold: String?
        get() = p.getString("run_told", null)
        set(v) = p.edit().putString("run_told", v).apply()

    val connected: Boolean get() = !host.isNullOrBlank() && !sheetId.isNullOrBlank()

    var state: State
        get() = p.getString("state", null)?.let { runCatching { State.fromJson(JSONObject(it)) }.getOrNull() } ?: State()
        set(v) = p.edit().putString("state", v.toJson().toString()).apply()

    var settings: Map<String, String>
        get() {
            val o = p.getString("settings", null)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return emptyMap()
            return o.keys().asSequence().associateWith { o.optString(it) }
        }
        set(v) = p.edit().putString("settings", JSONObject(v).toString()).apply()

    /** Ongoing fast notification while fasting (on by default). */
    var ongoingFast: Boolean
        get() = p.getBoolean("ongoing_fast", true)
        set(v) = p.edit().putBoolean("ongoing_fast", v).apply()

    /** ISO date reminders are paused for ("Pause today"). */
    var pausedOn: String?
        get() = p.getString("paused_on", null)
        set(v) = p.edit().putString("paused_on", v).apply()

    /** Start (sheet serial) of the fast whose target reminder already went off. */
    var fastReminded: Double?
        get() = if (p.contains("fast_reminded")) java.lang.Double.longBitsToDouble(p.getLong("fast_reminded", 0)) else null
        set(v) = p.edit().apply { if (v == null) remove("fast_reminded") else putLong("fast_reminded", java.lang.Double.doubleToRawLongBits(v)) }.apply()

    /** Changes a Settings value on the phone straight away; it's saved on the next sync. */
    fun setSetting(key: String, value: String) {
        settings = settings + (key to value)
        enqueue(Op.Setting(Op.newId(), key, value))
    }

    // ---------- taps waiting to be sent ----------

    @Synchronized
    fun pending(): List<Op> {
        val a = p.getString("ops", null)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: return emptyList()
        return (0 until a.length()).mapNotNull { Op.fromJson(a.getJSONObject(it)) }
    }

    @Synchronized
    fun enqueue(op: Op) {
        val a = p.getString("ops", null)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: JSONArray()
        a.put(op.toJson())
        p.edit().putString("ops", a.toString()).commit()
    }

    /** Removes the first queued op if it is still `op` (it was sent). */
    @Synchronized
    fun dequeue(op: Op) {
        val list = pending().toMutableList()
        val i = list.indexOfFirst { it.id == op.id }
        if (i >= 0) list.removeAt(i)
        p.edit().putString("ops", JSONArray(list.map { it.toJson() }).toString()).commit()
    }

    fun forget() {
        p.edit().clear().apply()
    }
}

/** A tap made on the phone, kept until it has been saved. Times are sheet serials. */
sealed class Op(val id: String) {
    class Drink(id: String, val at: Double, val name: String, val ml: Int) : Op(id)
    class FastStart(id: String, val at: Double, val target: Double?) : Op(id)
    class FastEnd(id: String, val start: Double, val at: Double, val brokeWith: String, val target: Double?) : Op(id)
    class Setting(id: String, val key: String, val value: String) : Op(id)
    /** kind is "bed", "lights" or "up"; bed is the open bed tap it belongs to, if any. */
    class Sleep(id: String, val kind: String, val bed: Double?, val at: Double) : Op(id)
    /** One part ("morning", "midday", "evening") of a day's check-in; answers by sheet column. */
    class CheckIn(id: String, val date: String, val part: String, val time: String, val answers: Map<String, Int>) : Op(id)

    /** Supplements taken at one time of day; amounts and bottles are worked out when it's sent. */
    class Supps(id: String, val date: String, val time: String, val slot: String, val names: List<String>) : Op(id)

    fun toJson(): JSONObject = JSONObject().put("id", id).apply {
        when (val o = this@Op) {
            is Drink -> put("kind", "drink").put("at", o.at).put("name", o.name).put("ml", o.ml)
            is FastStart -> put("kind", "fastStart").put("at", o.at).put("target", o.target ?: JSONObject.NULL)
            is FastEnd -> put("kind", "fastEnd").put("start", o.start).put("at", o.at).put("brokeWith", o.brokeWith).put("target", o.target ?: JSONObject.NULL)
            is Setting -> put("kind", "setting").put("key", o.key).put("value", o.value)
            is CheckIn -> put("kind", "checkin").put("date", o.date).put("part", o.part).put("time", o.time).put("answers", JSONObject(o.answers))
            is Supps -> put("kind", "supps").put("date", o.date).put("time", o.time).put("slot", o.slot).put("names", JSONArray(o.names))
            is Sleep -> put("kind", "sleep").put("sleep", o.kind).put("bed", o.bed ?: JSONObject.NULL).put("at", o.at)
        }
    }

    companion object {
        fun newId(): String = java.util.UUID.randomUUID().toString()

        fun fromJson(o: JSONObject): Op? {
            val id = o.optString("id")
            val target = if (o.isNull("target")) null else o.optDouble("target")
            return when (o.optString("kind")) {
                "drink" -> Drink(id, o.getDouble("at"), o.getString("name"), o.getInt("ml"))
                "fastStart" -> FastStart(id, o.getDouble("at"), target)
                "fastEnd" -> FastEnd(id, o.getDouble("start"), o.getDouble("at"), o.optString("brokeWith", "Food"), target)
                "setting" -> Setting(id, o.getString("key"), o.getString("value"))
                "checkin" -> CheckIn(id, o.getString("date"), o.getString("part"), o.getString("time"), o.getJSONObject("answers").let { a -> a.keys().asSequence().associateWith { a.getInt(it) } })
                "supps" -> Supps(id, o.getString("date"), o.getString("time"), o.getString("slot"), o.getJSONArray("names").let { a -> (0 until a.length()).map { a.getString(it) } })
                "sleep" -> Sleep(id, o.getString("sleep"), if (o.isNull("bed")) null else o.optDouble("bed"), o.getDouble("at"))
                else -> null
            }
        }
    }
}
