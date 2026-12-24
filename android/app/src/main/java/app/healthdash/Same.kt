package app.healthdash

import java.time.LocalDateTime

/** How far the daily look at both places has come: the day, the hour of the last try, and how many there were. */
data class Compared(val day: String = "", val hour: Int = 0, val tries: Int = 0, val done: Boolean = false) {
    companion object {
        /** After this many tries a difference isn't just something that's still on its way. */
        const val MOST = 6
        private const val FROM_HOUR = 12
    }

    fun due(now: LocalDateTime) = now.hour >= FROM_HOUR && (day != Time.isoDate(now.toLocalDate()) || !done && tries < MOST && hour != now.hour)

    fun next(now: LocalDateTime) = Time.isoDate(now.toLocalDate()).let { Compared(it, now.hour, if (it == day) tries + 1 else 1) }
}

/** Whether the widgets and reminders get the same from your sheet and from your own database. */
object Same {
    /** What comes out of one of the two. */
    class Seen(val settings: Map<String, String>, val state: State)

    /** What the state is about, in the words the dashboard shows. */
    val PARTS = mapOf(
        "fasts" to listOf("fastStart", "fastTarget", "lastStart", "lastEnd", "eatSince", "shortHours"),
        "drinks" to listOf("day", "drinksMl", "drinkParts", "drinkSeq", "recentDrinks", "goalMl", "waterMl"),
        "sleep" to listOf("bedOpen", "lightsOpen", "lastBed", "lastLights", "lastUp", "sleepGoal"),
        "check-ins" to listOf("checkDay", "checkDone"),
        "supplements" to listOf("suppDay", "suppTimes", "suppDue"),
    )

    /** The settings that aren't in the state, as the app uses them. */
    private val SETTINGS = mapOf<String, (Map<String, String>) -> Any>(
        "drinks" to { s -> Drinks.Rules(s).let { listOf(it.buttons, it.caffeine, it.abv) } },
        "check-ins" to { s -> CheckIns.items(s["checkin_items"]) to CheckIns.parseWhen(s["checkin_when"]) },
        "reminders" to { s -> Reminders.config(s) },
    )

    /** Times that were worked out in two ways can differ in the last digit. */
    private fun same(a: Any?, b: Any?) = if (a is Number && b is Number) Math.abs(a.toDouble() - b.toDouble()) < 1e-6 else a.toString() == b.toString()

    /** The parts that aren't the same. */
    fun off(a: Seen, b: Seen): List<String> {
        val (x, y) = a.state.toJson() to b.state.toJson()
        val parts = PARTS.filterValues { keys -> keys.any { !same(x.opt(it), y.opt(it)) } }.keys
        return (parts + SETTINGS.filterValues { it(a.settings) != it(b.settings) }.keys).toList()
    }
}
