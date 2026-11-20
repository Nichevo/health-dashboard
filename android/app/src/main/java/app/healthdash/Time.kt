package app.healthdash

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

// The sheet stores date-times as serials in local wall-clock time: days since
// 1899-12-30, with the time of day as the fraction. Same rules as the web app
// (src/data/fasts.ts).
object Time {
    private val EPOCH: LocalDateTime = LocalDateTime.of(1899, 12, 30, 0, 0)
    private val ISO: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd")
    private val HM: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    fun toSerial(t: LocalDateTime): Double = Duration.between(EPOCH, t).seconds / 86_400.0

    fun nowSerial(): Double = toSerial(LocalDateTime.now())

    fun fromSerial(s: Double): LocalDateTime = EPOCH.plusSeconds(Math.round(s * 86_400))

    fun toMillis(s: Double): Long = fromSerial(s).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

    fun isoDate(d: LocalDate): String = d.format(ISO)

    fun hm(t: LocalDateTime): String = t.format(HM)

    /** "2026-11-17 07:50", which the sheet reads as a date-time cell. */
    fun sheetDateTime(s: Double): String {
        val t = fromSerial(s + 1.0 / 2880) // round to the minute like the web app
        return "${isoDate(t.toLocalDate())} ${hm(t)}"
    }

    /** A cell holding a date-time: a serial number, "yyyy-mm-dd hh:mm" or "d/mm/yyyy hh:mm". */
    fun parseDateTime(v: Any?): Double? {
        if (v is Number) return v.toDouble().takeIf { it > 1000 }
        val s = (v as? String)?.trim() ?: return null
        Regex("""^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})""").find(s)?.let { m ->
            val (y, mo, d, h, mi) = m.destructured
            return of(y.toInt(), mo.toInt(), d.toInt(), h.toInt(), mi.toInt())
        }
        Regex("""^(\d{1,2})/(\d{1,2})/(\d{4})\s+(\d{1,2}):(\d{2})""").find(s)?.let { m ->
            val (d, mo, y, h, mi) = m.destructured
            return of(y.toInt(), mo.toInt(), d.toInt(), h.toInt(), mi.toInt())
        }
        return null
    }

    /** A cell holding a date: a serial, "yyyy-mm-dd" or "d/mm/yyyy". */
    fun parseDate(v: Any?): LocalDate? {
        if (v is Number) return if (v.toDouble() > 1000) fromSerial(Math.floor(v.toDouble())).toLocalDate() else null
        val s = (v as? String)?.trim() ?: return null
        Regex("""^(\d{4})-(\d{2})-(\d{2})""").find(s)?.let { m ->
            val (y, mo, d) = m.destructured
            return runCatching { LocalDate.of(y.toInt(), mo.toInt(), d.toInt()) }.getOrNull()
        }
        Regex("""^(\d{1,2})/(\d{1,2})/(\d{4})""").find(s)?.let { m ->
            val (d, mo, y) = m.destructured
            return runCatching { LocalDate.of(y.toInt(), mo.toInt(), d.toInt()) }.getOrNull()
        }
        return null
    }

    /** A cell holding a time of day (a fraction, a date-time serial or "hh:mm"), as minutes. */
    fun minutesOf(v: Any?): Int? {
        if (v is Number) {
            val d = v.toDouble()
            if (d < 0) return null
            return (Math.round((d - Math.floor(d)) * 1440).toInt()).coerceAtMost(1439)
        }
        val m = Regex("""(\d{1,2}):(\d{2})""").find((v as? String) ?: return null) ?: return null
        val h = m.groupValues[1].toInt()
        val mi = m.groupValues[2].toInt()
        return if (h > 23 || mi > 59) null else h * 60 + mi
    }

    private fun of(y: Int, mo: Int, d: Int, h: Int, mi: Int): Double? =
        if (h > 23 || mi > 59) null else runCatching { toSerial(LocalDateTime.of(y, mo, d, h, mi)) }.getOrNull()

    /** "12 h 05 m" */
    fun hoursMinutes(hours: Double): String {
        val total = Math.max(0, Math.floor(hours * 60).toInt())
        return "${total / 60} h ${"%02d".format(total % 60)} m"
    }
}
