package app.healthdash

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.UUID

/** How the last run of healthsync went, the program that fetches Oura and FatSecret: ok, warning or failed. */
data class Run(val at: String, val how: String, val notes: List<String>)

/** What the dashboard says when it's asked how things stand. */
data class Look(
    /** Your own database is the real one, and your sheet follows it. Otherwise it's the other way round. */
    val databaseLeads: Boolean,
    /** How far its log has come. Handed back the next time, that tells whether something changed in between. */
    val mark: String,
    val changed: Boolean,
    val run: Run?,
)

/** Your own database, as far as it's open to this app. */
interface Door : Cells {
    /** Asks how things stand. It also tells the dashboard that this app is still there, and whether it can show notifications. */
    suspend fun look(mark: String, version: String, shows: Boolean): Look

    /** Tells the dashboard what isn't the same there as in your sheet. */
    suspend fun check(day: LocalDate, off: List<String>)
}

/**
 * The dashboard's own database (functions/api/phone in the web app), with the key
 * that you gave this phone. That opens only what the widgets use.
 */
class OwnSheet(private val address: String, private val key: Key) : Door {
    /** A service token of Cloudflare Access: both halves go with each request. */
    data class Key(val id: String, val secret: String)

    /** Cloudflare or the dashboard doesn't take this phone's key. */
    class NotLetIn : IOException("The dashboard doesn't let this phone in")

    /** Nothing was saved, because the database and your sheet have changed places. */
    class ChangedPlaces : IOException("The other one leads now")

    private var databaseLeads = false
    private var tabs = emptyList<String>()

    private fun call(action: String, body: JSONObject, waitMs: Int = 20_000): JSONObject {
        val c = (URL("$address/api/phone/$action").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = minOf(waitMs, 15_000)
            readTimeout = waitMs
            // Cloudflare sends a request without a good key to its login page.
            instanceFollowRedirects = false
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("CF-Access-Client-Id", key.id)
            setRequestProperty("CF-Access-Client-Secret", key.secret)
            setRequestProperty("x-hd", "1")
        }
        try {
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val answer = runCatching { JSONObject(text) }.getOrNull()
            if (code == 200 && answer != null) return answer
            if (code in 300..399 || code == 401 || code == 403) throw NotLetIn()
            if (code == 409) throw ChangedPlaces()
            throw HttpError(if (code == 200) 502 else code, answer?.optString("message")?.ifEmpty { null } ?: "The dashboard answered $code")
        } finally {
            c.disconnect()
        }
    }

    override suspend fun look(mark: String, version: String, shows: Boolean): Look {
        // Your sheet can do without this, so that isn't kept waiting for long.
        val o = call("look", JSONObject().put("mark", mark).put("app", version).put("shows", shows), 8_000)
        databaseLeads = o.getString("leads") == "database"
        tabs = o.getJSONArray("tabs").strings()
        val run = o.optJSONObject("run")?.let { Run(it.getString("at"), it.getString("how"), it.getJSONArray("notes").strings()) }
        return Look(databaseLeads, o.getString("mark"), o.getBoolean("changed"), run)
    }

    override suspend fun check(day: LocalDate, off: List<String>) {
        call("check", JSONObject().put("day", Time.isoDate(day)).put("off", JSONArray(off)))
    }

    /** As they were at the last look. */
    override suspend fun titles() = tabs

    override suspend fun batchGet(ranges: List<String>, since: LocalDate?): List<List<List<Any?>>> {
        val got = call("read", JSONObject().put("ranges", JSONArray(ranges)).put("since", since?.let { Time.isoDate(it) } ?: JSONObject.NULL)).getJSONArray("values")
        return (0 until got.length()).map { rows(got.getJSONArray(it)) }
    }

    /** What a formula worked out in your sheet is a value like any other here. */
    override suspend fun formulas(range: String) = emptyList<Any?>()

    /**
     * Without an answer it may have been saved all the same. Each save has a
     * number of its own, so sending it once more doesn't save it twice.
     */
    private fun save(action: String, body: JSONObject): JSONObject {
        body.put("id", UUID.randomUUID().toString()).put("leads", if (databaseLeads) "database" else "sheet")
        return try {
            call(action, body)
        } catch (e: IOException) {
            if (e is HttpError || e is NotLetIn || e is ChangedPlaces) throw e
            call(action, body)
        }
    }

    override suspend fun append(range: String, values: List<List<Any?>>): String =
        save("add", JSONObject().put("range", range).put("values", toJson(values))).getString("range")

    override suspend fun update(updates: List<Pair<String, List<List<Any?>>>>) {
        if (updates.isEmpty()) return
        save("set", JSONObject().put("data", JSONArray(updates.map { (range, values) -> JSONObject().put("range", range).put("values", toJson(values)) })))
    }

    override suspend fun addTab(name: String) {
        save("tab", JSONObject().put("name", name))
        tabs = tabs + name
    }

    private fun JSONArray.strings() = (0 until length()).map { getString(it) }
}
