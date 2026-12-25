package app.healthdash

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.LocalDate

/** Sheets API v4 over plain HTTPS, with the phone's own Google token. */
class Sheets(private val context: Context, private val sheetId: String) : Cells {
    private val base = "https://sheets.googleapis.com/v4/spreadsheets/$sheetId"
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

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

    private suspend fun get(ranges: List<String>, render: String): List<List<List<Any?>>> {
        val q = ranges.joinToString("&") { "ranges=" + enc(it) } + "&valueRenderOption=$render&dateTimeRenderOption=SERIAL_NUMBER"
        val o = call("GET", "$base/values:batchGet?$q")
        val vr = o.optJSONArray("valueRanges") ?: JSONArray()
        return (0 until vr.length()).map { i -> rows(vr.getJSONObject(i).optJSONArray("values")) }
    }

    /** Always from the first row on: Google can't tell which rows are from after a day. */
    override suspend fun batchGet(ranges: List<String>, since: LocalDate?) = get(ranges, "UNFORMATTED_VALUE")

    override suspend fun formulas(range: String) = get(listOf(range), "FORMULA").firstOrNull()?.firstOrNull().orEmpty()

    override suspend fun titles(): List<String> {
        val o = call("GET", "$base?fields=sheets.properties.title")
        val s = o.optJSONArray("sheets") ?: JSONArray()
        return (0 until s.length()).map { s.getJSONObject(it).getJSONObject("properties").getString("title") }
    }

    override suspend fun append(range: String, values: List<List<Any?>>): String {
        val body = JSONObject().put("values", toJson(values))
        val o = call("POST", "$base/values/${enc(firstColumn(range))}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS", body)
        return o.optJSONObject("updates")?.optString("updatedRange") ?: ""
    }

    override suspend fun update(updates: List<Pair<String, List<List<Any?>>>>) {
        if (updates.isEmpty()) return
        val data = JSONArray()
        for ((range, values) in updates) data.put(JSONObject().put("range", range).put("values", toJson(values)))
        call("POST", "$base/values:batchUpdate", JSONObject().put("valueInputOption", "USER_ENTERED").put("data", data))
    }

    override suspend fun addTab(name: String) {
        val req = JSONObject().put("requests", JSONArray().put(JSONObject().put("addSheet", JSONObject().put("properties", JSONObject().put("title", name)))))
        call("POST", "$base:batchUpdate", req)
    }

    companion object {
        /**
         * "'Log'!A:K" as "'Log'!A:A". Google puts new rows under the last block of cells in
         * the range, from that block's first column. After a blank row, an empty column
         * splits a table in two and the rows would land too far to the right.
         */
        fun firstColumn(range: String) = range.replace(Regex("!([A-Z]+):[A-Z]+$"), "!$1:$1")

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
