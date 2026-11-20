package app.healthdash

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Sheets API v4 over plain HTTPS, with the phone's own Google token. */
class Sheets(private val context: Context, private val sheetId: String) {
    class HttpError(val code: Int, message: String) : IOException(message)

    private val base = "https://sheets.googleapis.com/v4/spreadsheets/$sheetId"
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    /** Quotes a tab name for A1 notation: 'My Water'. */
    fun tab(name: String) = "'" + name.replace("'", "''") + "'"

    private suspend fun call(method: String, url: String, body: JSONObject? = null, retry: Boolean = true): JSONObject {
        val token = Google.token(context)
        val c = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 20_000
            setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) c.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = c.responseCode
            if (code == 401 && retry) {
                Google.forget(context, token)
                return call(method, url, body, false)
            }
            val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                val msg = runCatching { JSONObject(text).getJSONObject("error").getString("message") }.getOrDefault("Google Sheets error $code")
                throw HttpError(code, msg)
            }
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            c.disconnect()
        }
    }

    /** Several ranges at once, as raw values (numbers stay numbers, dates come as serials). */
    suspend fun batchGet(ranges: List<String>, render: String = "UNFORMATTED_VALUE"): List<List<List<Any?>>> {
        val q = ranges.joinToString("&") { "ranges=" + enc(it) } + "&valueRenderOption=$render&dateTimeRenderOption=SERIAL_NUMBER"
        val o = call("GET", "$base/values:batchGet?$q")
        val vr = o.optJSONArray("valueRanges") ?: JSONArray()
        return (0 until vr.length()).map { i -> rows(vr.getJSONObject(i).optJSONArray("values")) }
    }

    suspend fun titles(): List<String> {
        val o = call("GET", "$base?fields=sheets.properties.title")
        val s = o.optJSONArray("sheets") ?: JSONArray()
        return (0 until s.length()).map { s.getJSONObject(it).getJSONObject("properties").getString("title") }
    }

    /** Appends rows; returns the updated range, e.g. "'Fasts'!A120:I120". */
    suspend fun append(range: String, values: List<List<Any?>>): String {
        val body = JSONObject().put("values", toJson(values))
        val o = call("POST", "$base/values/${enc(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS", body)
        return o.optJSONObject("updates")?.optString("updatedRange") ?: ""
    }

    suspend fun update(updates: List<Pair<String, List<List<Any?>>>>) {
        if (updates.isEmpty()) return
        val data = JSONArray()
        for ((range, values) in updates) data.put(JSONObject().put("range", range).put("values", toJson(values)))
        call("POST", "$base/values:batchUpdate", JSONObject().put("valueInputOption", "USER_ENTERED").put("data", data))
    }

    suspend fun addTab(name: String) {
        val req = JSONObject().put("requests", JSONArray().put(JSONObject().put("addSheet", JSONObject().put("properties", JSONObject().put("title", name)))))
        call("POST", "$base:batchUpdate", req)
    }

    private fun toJson(values: List<List<Any?>>) = JSONArray().apply {
        for (r in values) put(JSONArray().apply { for (v in r) put(v ?: "") })
    }

    private fun rows(a: JSONArray?): List<List<Any?>> {
        if (a == null) return emptyList()
        return (0 until a.length()).map { i ->
            val r = a.optJSONArray(i) ?: JSONArray()
            (0 until r.length()).map { j -> r.opt(j)?.takeUnless { it == JSONObject.NULL } }
        }
    }

    companion object {
        /** Row number from an updated range like "'Fasts'!A120:I120". */
        fun rowOf(range: String): Int? = Regex("""![A-Z]+(\d+)""").find(range)?.groupValues?.get(1)?.toInt()

        fun columnLetter(index: Int): String {
            var n = index + 1
            var s = ""
            while (n > 0) {
                val r = (n - 1) % 26
                s = ('A' + r) + s
                n = (n - 1) / 26
            }
            return s
        }

        /** Text that would start a formula is written as plain text. */
        fun safeText(s: String): String = if (s.isNotEmpty() && s[0] in "=+-@") "'$s" else s
    }
}
