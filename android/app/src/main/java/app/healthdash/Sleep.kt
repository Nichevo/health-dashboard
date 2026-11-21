package app.healthdash

// Going to bed, lights out and getting up, as in the dashboard's Sleep times
// tab (src/data/sleepTimes.ts): one row per night with Bed, Up, Hours, Source,
// Note and Lights out, found by header name. Times are sheet serials.
object Sleep {
    const val TAB = "Sleep times"
    val COLUMNS = listOf("Bed", "Up", "Hours", "Source", "Note", "Lights out")

    /** A bed tap stays open waiting for "I'm up" this long (same as the web app). */
    const val OPEN_BED_H = 16.0

    /** Within this long of going to bed, the widget offers Lights out before I'm up. */
    const val LIGHTS_WINDOW_H = 3.0

    private const val ONE_MINUTE = 1.0 / 1440

    data class Night(val row: Int, val bed: Double?, val up: Double?, val lights: Double?)

    fun parse(rows: List<List<Any?>>): List<Night> {
        val h = Repo.header(rows)
        return rows.drop(1).mapIndexedNotNull { i, r ->
            val bed = Time.parseDateTime(Repo.cell(r, h["bed"]))
            var up = Time.parseDateTime(Repo.cell(r, h["up"]))
            if (bed == null && up == null) return@mapIndexedNotNull null
            if (bed != null && up != null && up <= bed) up = null
            var lights = Time.parseDateTime(Repo.cell(r, h["lights out"]))
            if (lights != null && ((bed != null && lights < bed) || (up != null && lights > up))) lights = null
            Night(i + 2, bed, up, lights)
        }.sortedBy { it.bed ?: it.up ?: 0.0 }
    }

    /** The night you're in now: a bed tap with no wake-up, from the last 16 hours. */
    fun open(nights: List<Night>, now: Double): Night? =
        nights.lastOrNull { it.bed != null && it.up == null && now - it.bed < OPEN_BED_H / 24 && it.bed <= now }

    /** The last night with both ends tapped. */
    fun last(nights: List<Night>): Night? = nights.lastOrNull { it.bed != null && it.up != null }

    /** Hours from lights out (or bed) to up. */
    fun hours(bed: Double, lights: Double?, up: Double): Double = (up - (lights ?: bed)) * 24

    fun same(a: Double, b: Double) = Math.abs(a - b) < ONE_MINUTE

    /** Hours cell like the web app: in-bed hours to 2 decimals. */
    fun hoursCell(bed: Double?, up: Double?): Any = if (bed != null && up != null) Math.round((up - bed) * 2400) / 100.0 else ""

    /** What the widget button does next. */
    enum class Next { BED, LIGHTS, UP }

    fun next(st: State, now: Double): Next {
        val bed = st.bedOpen ?: return Next.BED
        return if (st.lightsOpen == null && (now - bed) * 24 < LIGHTS_WINDOW_H) Next.LIGHTS else Next.UP
    }
}
