package app.healthdash

import java.time.LocalDateTime

// What the Today widget's two lines say, worked out from the saved state.
object Today {
    /** The supplements to show now: the first time of day with something left, and whether its time has come. */
    data class Now(val slot: String, val left: List<SuppDue>, val ready: Boolean)

    fun supps(due: List<SuppDue>, hour: Int): Now? {
        val slot = Supps.SLOTS.firstOrNull { s -> due.any { it.slot == s && !it.taken } } ?: return null
        return Now(slot, due.filter { it.slot == slot && !it.taken }, hour >= Supps.fromHour(slot))
    }

    /** "Magnesium, Zinc +2" */
    fun names(l: List<SuppDue>, max: Int = 3) = l.take(max).joinToString(", ") { it.name } + if (l.size > max) " +${l.size - max}" else ""

    private val FROM = mapOf("morning" to 4, "mid_morning" to 9, "midday" to 11, "evening" to 17)

    /** The check-in for this time of day if it asks anything and isn't saved yet. */
    fun checkIn(settings: Map<String, String>, st: State, at: LocalDateTime): String? {
        val items = CheckIns.items(settings["checkin_items"])
        val w = CheckIns.parseWhen(settings["checkin_when"])
        // After midnight it's still the evening before.
        val hour = if (at.hour < 4) 24 else at.hour
        val part = CheckIns.PARTS.lastOrNull { hour >= FROM.getValue(it) && CheckIns.itemsFor(items, w, it).isNotEmpty() } ?: return null
        val done = st.checkDay == Time.isoDate(CheckIns.dayFor(at)) && part in st.checkDone
        return part.takeUnless { done }
    }

    /** From 20:00 the last line offers Going to bed, unless you got up in the last few hours. */
    fun bedtime(st: State, at: LocalDateTime): Boolean =
        (at.hour >= 20 || at.hour < 4) && st.bedOpen == null && (st.lastUp == null || Time.toSerial(at) - st.lastUp > 6.0 / 24)
}
