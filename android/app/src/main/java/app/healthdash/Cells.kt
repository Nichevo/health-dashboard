package app.healthdash

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.time.LocalDate

/** The other side turned a request down, or couldn't answer it. */
class HttpError(val code: Int, message: String) : IOException(message)

/**
 * Where your data is: tabs with rows and columns, by range as Google has them
 * ('My Water'!A:H). What goes into cells counts as typed, so "2026-11-17 07:50"
 * becomes a date with a time.
 */
interface Cells {
    /** Quotes a tab name for a range: 'My Water'. */
    fun tab(name: String) = "'" + name.replace("'", "''") + "'"

    suspend fun titles(): List<String>

    /**
     * Several ranges at once, as raw values (numbers stay numbers, dates come as
     * serials). In a tab that goes by day, rows from before `since` may come back
     * blank. The others are in their place.
     */
    suspend fun batchGet(ranges: List<String>, since: LocalDate? = null): List<List<List<Any?>>>

    /** What was typed in the cells of a row. For one that works itself out that's its formula. */
    suspend fun formulas(range: String): List<Any?>

    /** Appends rows; returns the updated range, e.g. "'Fasts'!A120:I120". */
    suspend fun append(range: String, values: List<List<Any?>>): String

    suspend fun update(updates: List<Pair<String, List<List<Any?>>>>)

    suspend fun addTab(name: String)
}

internal fun toJson(values: List<List<Any?>>) = JSONArray().apply {
    for (r in values) put(JSONArray().apply { for (v in r) put(v ?: "") })
}

internal fun rows(a: JSONArray?): List<List<Any?>> {
    if (a == null) return emptyList()
    return (0 until a.length()).map { i ->
        val r = a.optJSONArray(i) ?: JSONArray()
        (0 until r.length()).map { j -> r.opt(j)?.takeUnless { it == JSONObject.NULL } }
    }
}
