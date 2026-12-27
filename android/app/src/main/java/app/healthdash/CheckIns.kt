package app.healthdash

// The Check-ins tab, as in the web app (src/data/checkins.ts): one row per day,
// a column per question and part of the day ("Mood" at wake up, "Headache
// mid-morning" or "Mood evening" later), plus Time / Mid-morning time / Midday
// time / Evening time, Tags and Note. "morning" is the wake-up check-in.
// Which questions are asked comes from checkin_items and checkin_when.
object CheckIns {
    const val TAB = "Check-ins"
    const val MM_TIME = "Mid-morning time"
    const val MID_TIME = "Midday time"
    const val EVE_TIME = "Evening time"

    data class Item(val key: String, val label: String, val min: Int, val max: Int, val low: String, val high: String, val skip: String? = null)

    val ITEMS = listOf(
        Item("mood", "Mood", 1, 5, "Low", "Great"),
        Item("energy", "Energy", 1, 5, "Drained", "Full of it"),
        Item("hunger", "Hunger", 1, 5, "None", "Starving"),
        Item("digestion", "Digestion", 1, 5, "Bloated, sore", "Comfortable"),
        Item("sleep_felt", "Sleep felt", 1, 5, "Awful", "Great"),
        Item("night_water", "Night water", 0, 3, "None", "2+ glasses"),
        Item("eczema", "Eczema", 0, 4, "Clear", "Bad flare"),
        Item("stool", "Stool (Bristol)", 1, 7, "Hard", "Watery", skip = "None"),
        Item("focus", "Focus", 1, 5, "Foggy", "Sharp"),
        Item("cravings", "Cravings", 1, 5, "None", "Strong"),
        Item("aches", "Aches", 1, 5, "None", "Sore"),
        Item("libido", "Libido", 1, 5, "Low", "High"),
        Item("headache", "Headache", 1, 5, "None", "Bad"),
        Item("allergy", "Allergy", 0, 3, "None", "Bad"),
    )

    const val DEFAULT_WHEN = "Sleep felt: wake up; Night water: wake up; Mood: wake up + evening; Headache: mid-morning; Allergy: mid-morning + evening; Stool: midday; Day tags: evening; Everything else: evening"

    fun slug(s: String) = s.lowercase().replace(Regex("""\(.*?\)"""), "").trim().replace(Regex("[^a-z0-9]+"), "_").trim('_')

    /** The questions to ask, from checkin_items: known ones keep their scale, others are 1-5. */
    fun items(setting: String?): List<Item> {
        val src = setting?.takeIf { it.isNotBlank() } ?: ITEMS.joinToString(", ") { it.label.replace(" (Bristol)", "") }
        val out = mutableListOf<Item>()
        for (n in src.split(',').map { it.trim() }.filter { it.isNotEmpty() }) {
            val k = slug(n)
            if (k.isEmpty() || out.any { it.key == k }) continue
            out.add(ITEMS.firstOrNull { it.key == k || slug(it.label) == k } ?: Item(k, n, 1, 5, "Low", "High"))
        }
        // Asked even when the list was saved before they existed, as in the web app; "Allergy: off" stops one.
        for (k in listOf("allergy", "night_water")) if (out.none { it.key == k }) out.add(ITEMS.first { it.key == k })
        return out
    }

    val PARTS = listOf("morning", "mid_morning", "midday", "evening")

    /** What each part is called on screen. */
    fun label(part: String) = when (part) {
        "morning" -> "Wake up"
        "mid_morning" -> "Mid-morning"
        "midday" -> "Midday"
        else -> "Evening"
    }

    private fun partWord(w: String): String? {
        val t = w.trim().lowercase()
        return when {
            Regex("^(mid[- ]?morning|late morning|morning tea)").containsMatchIn(t) -> "mid_morning"
            Regex("^(morning|am|wake|waking|up\\b|early)").containsMatchIn(t) -> "morning"
            Regex("^(midday|mid-day|noon|lunch|middle|day)").containsMatchIn(t) -> "midday"
            Regex("^(evening|pm|night|bed|end)").containsMatchIn(t) -> "evening"
            else -> null
        }
    }

    data class When(val items: Map<String, List<String>>, val rest: List<String>)

    fun parseWhen(setting: String?): When {
        val items = mutableMapOf<String, List<String>>()
        var rest = listOf("evening")
        for (part in (setting?.takeIf { it.isNotBlank() } ?: DEFAULT_WHEN).split(';', '\n')) {
            val i = part.indexOf(':')
            if (i < 0) continue
            val name = part.substring(0, i).trim().lowercase()
            if (Regex("^(off|never|no|none)$").matches(part.substring(i + 1).trim().lowercase())) {
                items[slug(name)] = listOf()
                continue
            }
            val parts = part.substring(i + 1).split(Regex("""\+|,|&|\band\b""")).mapNotNull { partWord(it) }.distinct().sortedBy { PARTS.indexOf(it) }
            if (parts.isEmpty()) continue
            when {
                Regex("^(everything else|everything|the rest|rest|others|other)$").matches(name) -> rest = parts
                Regex("^(day tags|tags|note|tags and note)$").matches(name) -> {}
                else -> items[slug(name)] = parts
            }
        }
        // A setting saved before these existed doesn't name them.
        items.getOrPut("allergy") { listOf("mid_morning", "evening") }
        items.getOrPut("night_water") { listOf("morning") }
        return When(items, rest)
    }

    fun itemsFor(items: List<Item>, w: When, part: String) = items.filter { (w.items[it.key] ?: w.rest).contains(part) }

    /** Sheet column: the label at wake up, "Headache mid-morning" or "Mood evening" later. */
    fun header(it: Item, part: String) = if (part == "morning") it.label else "${it.label.replace(Regex("""\s*\(.*?\)"""), "")} ${part.replace('_', '-')}"

    fun timeHeader(part: String) = when (part) {
        "mid_morning" -> MM_TIME
        "midday" -> MID_TIME
        "evening" -> EVE_TIME
        else -> "Time"
    }

    /** Which parts of `day` are already saved, from the tab's rows. */
    fun doneParts(rows: List<List<Any?>>, day: java.time.LocalDate): Set<String> {
        val h = Repo.header(rows)
        val r = rows.drop(1).lastOrNull { Time.parseDate(Repo.cell(it, h["date"])) == day } ?: return emptySet()
        return PARTS.filter { p -> Repo.cell(r, h[timeHeader(p).lowercase()])?.toString()?.isNotBlank() == true }.toSet()
    }

    /** The check-in day: just after midnight still counts as the evening before. */
    fun dayFor(t: java.time.LocalDateTime): java.time.LocalDate = if (t.hour < 4) t.toLocalDate().minusDays(1) else t.toLocalDate()
}
