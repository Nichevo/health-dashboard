package app.healthdash

import org.json.JSONObject

/** What the widgets show: the current or last fast, and today's drinks. */
data class State(
    /** Running fast's start (sheet serial), or null when eating. */
    val fastStart: Double? = null,
    /** Target hours for the running fast (its own or the Settings goal). */
    val fastTarget: Double = 18.0,
    /** The last finished fast, for "Last fast 16 h 40". */
    val lastStart: Double? = null,
    val lastEnd: Double? = null,
    /** When the last fast of any length ended (eating since). */
    val eatSince: Double? = null,
    /** Length of that fast when it was a short one (not counted), else null. */
    val shortHours: Double? = null,
    /** ISO date the drink totals belong to. */
    val day: String = "",
    val drinksMl: Int = 0,
    /** Today's ml by ring colour group (water, coffee, tea, other). */
    val drinkParts: Map<String, Int> = emptyMap(),
    /** Today's drinks in the order you had them, as (group, ml); next drinks of the same group are merged. */
    val drinkSeq: List<Pair<String, Int>> = emptyList(),
    /** Drinks you've had in the last 60 days, most used first (at most 6). */
    val recentDrinks: List<String> = emptyList(),
    /** Tonight's bed tap (sheet serial) while still in bed, and its lights out. */
    val bedOpen: Double? = null,
    val lightsOpen: Double? = null,
    /** The last night with bed and up tapped. */
    val lastBed: Double? = null,
    val lastLights: Double? = null,
    val lastUp: Double? = null,
    val sleepGoal: Double = 7.0,
    /** The check-in day (ISO) and which parts of it are saved. */
    val checkDay: String = "",
    val checkDone: Set<String> = emptySet(),
    val goalMl: Int = 3300,
    val waterMl: Int = 300,
    /** ISO date of `suppTimes`: when supplements were ticked that day (minutes of the day). */
    val suppDay: String = "",
    val suppTimes: List<Int> = emptyList(),
    /** Supplements due on `suppDay`, for the Today widget (empty when it isn't on the home screen). */
    val suppDue: List<SuppDue> = emptyList(),
    /** Set when Google needs you to sign in again on the phone. */
    val needsSignIn: Boolean = false,
    /** When the sheet was last read (epoch ms). */
    val loadedAt: Long = 0,
) {
    val fasting: Boolean get() = fastStart != null

    fun fastHours(now: Double = Time.nowSerial()): Double = fastStart?.let { (now - it) * 24 } ?: 0.0

    fun toJson(): JSONObject = JSONObject()
        .put("fastStart", fastStart ?: JSONObject.NULL)
        .put("fastTarget", fastTarget)
        .put("lastStart", lastStart ?: JSONObject.NULL)
        .put("lastEnd", lastEnd ?: JSONObject.NULL)
        .put("eatSince", eatSince ?: JSONObject.NULL)
        .put("shortHours", shortHours ?: JSONObject.NULL)
        .put("day", day)
        .put("drinksMl", drinksMl)
        .put("drinkParts", JSONObject(drinkParts))
        .put("drinkSeq", org.json.JSONArray(drinkSeq.map { org.json.JSONArray().put(it.first).put(it.second) }))
        .put("recentDrinks", org.json.JSONArray(recentDrinks))
        .put("bedOpen", bedOpen ?: JSONObject.NULL)
        .put("lightsOpen", lightsOpen ?: JSONObject.NULL)
        .put("lastBed", lastBed ?: JSONObject.NULL)
        .put("lastLights", lastLights ?: JSONObject.NULL)
        .put("lastUp", lastUp ?: JSONObject.NULL)
        .put("sleepGoal", sleepGoal)
        .put("checkDay", checkDay)
        .put("checkDone", org.json.JSONArray(checkDone.toList()))
        .put("goalMl", goalMl)
        .put("waterMl", waterMl)
        .put("suppDay", suppDay)
        .put("suppTimes", org.json.JSONArray(suppTimes))
        .put("suppDue", org.json.JSONArray(suppDue.map { org.json.JSONArray().put(it.slot).put(it.name).put(it.amount).put(it.taken) }))
        .put("needsSignIn", needsSignIn)
        .put("loadedAt", loadedAt)

    companion object {
        private fun JSONObject.dbl(k: String): Double? = if (isNull(k) || !has(k)) null else optDouble(k)

        fun fromJson(o: JSONObject) = State(
            fastStart = o.dbl("fastStart"),
            fastTarget = o.optDouble("fastTarget", 18.0),
            lastStart = o.dbl("lastStart"),
            lastEnd = o.dbl("lastEnd"),
            eatSince = o.dbl("eatSince"),
            shortHours = o.dbl("shortHours"),
            day = o.optString("day"),
            drinksMl = o.optInt("drinksMl"),
            drinkParts = o.optJSONObject("drinkParts")?.let { p -> p.keys().asSequence().associateWith { p.optInt(it) } } ?: emptyMap(),
            drinkSeq = o.optJSONArray("drinkSeq")?.let { a -> (0 until a.length()).map { a.getJSONArray(it).let { p -> p.getString(0) to p.getInt(1) } } } ?: emptyList(),
            recentDrinks = o.optJSONArray("recentDrinks")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList(),
            bedOpen = o.dbl("bedOpen"),
            lightsOpen = o.dbl("lightsOpen"),
            lastBed = o.dbl("lastBed"),
            lastLights = o.dbl("lastLights"),
            lastUp = o.dbl("lastUp"),
            sleepGoal = o.optDouble("sleepGoal", 7.0),
            checkDay = o.optString("checkDay"),
            checkDone = o.optJSONArray("checkDone")?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet(),
            goalMl = o.optInt("goalMl", 3300),
            waterMl = o.optInt("waterMl", 300),
            suppDay = o.optString("suppDay"),
            suppTimes = o.optJSONArray("suppTimes")?.let { a -> (0 until a.length()).map { a.getInt(it) } } ?: emptyList(),
            suppDue = o.optJSONArray("suppDue")?.let { a -> (0 until a.length()).map { a.getJSONArray(it).let { d -> SuppDue(d.getString(0), d.getString(1), d.getString(2), d.getBoolean(3)) } } } ?: emptyList(),
            needsSignIn = o.optBoolean("needsSignIn"),
            loadedAt = o.optLong("loadedAt"),
        )
    }
}
