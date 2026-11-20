package app.healthdash

// Drink kinds and the numbers that go with them. Same values as the web app
// (src/data/drinks.ts) so a drink logged here gets the same water balance,
// caffeine and alcohol.

data class DrinkKind(val name: String, val water: Double, val caffeine: Double, val abv: Double, val alcohol: Boolean = false)

object Drinks {
    val KINDS = listOf(
        DrinkKind("Water", 1.0, 0.0, 0.0),
        DrinkKind("Coffee", 0.8, 40.0, 0.0),
        DrinkKind("Tea", 0.85, 17.0, 0.0),
        DrinkKind("Decaf coffee", 0.9, 1.0, 0.0),
        DrinkKind("Herbal tea", 1.0, 0.0, 0.0),
        DrinkKind("Sparkling water", 1.0, 0.0, 0.0),
        DrinkKind("Electrolytes", 1.0, 0.0, 0.0),
        DrinkKind("Milk", 0.78, 0.0, 0.0),
        DrinkKind("Bone broth", 0.9, 0.0, 0.0),
        DrinkKind("Hot chocolate", 0.4, 2.0, 0.0),
        DrinkKind("Juice", 0.55, 0.0, 0.0),
        DrinkKind("Smoothie", 0.33, 0.0, 0.0),
        DrinkKind("Soft drink", 0.9, 10.0, 0.0),
        DrinkKind("Energy drink", 0.8, 32.0, 0.0),
        DrinkKind("Beer", -0.6, 0.0, 5.0, true),
        DrinkKind("Wine", -1.6, 0.0, 13.0, true),
        DrinkKind("Cocktail", -1.6, 0.0, 12.0, true),
        DrinkKind("Strong alcohol", -3.5, 0.0, 40.0, true),
    )

    const val DEFAULT_CAFFEINE = "Coffee 40, Tea 17, Decaf coffee 1, Hot chocolate 2, Soft drink 10, Energy drink 32"
    const val DEFAULT_ABV = "Beer 5, Wine 13, Cocktail 12, Strong alcohol 40"
    const val DEFAULT_BUTTONS = "Water 300, Coffee 500, Tea 300, Water 750"

    val COLUMNS = listOf("Date", "Time", "Drink", "Volume (ml)", "Water balance (ml)", "Caffeine (mg)", "Alcohol (std drinks)", "Source")

    fun key(s: String) = s.trim().lowercase()

    fun kind(name: String): DrinkKind? = KINDS.firstOrNull { key(it.name) == key(name) }

    /** "Coffee 40, Tea 17" -> {coffee: 40, tea: 17} */
    fun parseAmounts(v: String?): Map<String, Double> {
        val out = mutableMapOf<String, Double>()
        for (part in (v ?: "").split(',', ';')) {
            val m = Regex("""^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:mg|%)?$""", RegexOption.IGNORE_CASE).find(part.trim()) ?: continue
            out[key(m.groupValues[1])] = m.groupValues[2].replace(',', '.').toDouble()
        }
        return out
    }

    data class Button(val name: String, val ml: Int)

    fun parseButtons(v: String?): List<Button> {
        val src = if (v.isNullOrBlank()) DEFAULT_BUTTONS else v
        return src.split(',', ';').mapNotNull { part ->
            Regex("""^(.+?)\s+(\d+)\s*(?:ml)?$""", RegexOption.IGNORE_CASE).find(part.trim())?.let { Button(it.groupValues[1].trim(), it.groupValues[2].toInt()) }
        }.take(6)
    }

    class Rules(settings: Map<String, String>) {
        val goalMl: Int = settings["drink_goal_l"]?.toDoubleOrNull()?.takeIf { it > 0 }?.let { Math.round(it * 1000).toInt() } ?: 3300
        val buttons: List<Button> = parseButtons(settings["drink_buttons"])
        val caffeine: Map<String, Double> = parseAmounts(DEFAULT_CAFFEINE) + parseAmounts(settings["drink_caffeine"])
        val abv: Map<String, Double> = parseAmounts(DEFAULT_ABV) + parseAmounts(settings["drink_abv"])

        /** The one-tap water amount: the first water button, else 300 ml. */
        val waterMl: Int = buttons.firstOrNull { key(it.name) == "water" }?.ml ?: 300
    }

    private fun isAlcohol(name: String) = kind(name)?.alcohol ?: Regex("wine|beer|cider|spirit|whisk|vodka|gin|rum|alcohol|cocktail", RegexOption.IGNORE_CASE).containsMatchIn(name)

    fun balance(name: String, ml: Int): Int = Math.round((kind(name)?.water ?: if (isAlcohol(name)) -1.6 else 1.0) * ml).toInt()

    fun caffeine(name: String, ml: Int, r: Rules): Int = Math.round((r.caffeine[key(name)] ?: 0.0) * ml / 100).toInt()

    /** Standard drinks (10 g of alcohol). */
    fun stdDrinks(name: String, ml: Int, r: Rules): Double {
        val abv = r.abv[key(name)] ?: if (isAlcohol(name)) 12.0 else 0.0
        return Math.round(ml * abv / 100 * 0.789 / 10 * 10) / 10.0
    }

    fun row(date: String, time: String, name: String, ml: Int, r: Rules): List<Any> =
        listOf(date, time, name, ml, balance(name, ml), caffeine(name, ml, r), stdDrinks(name, ml, r), "App")

    /** Colour group on the water ring: water, coffee, tea or other. */
    fun ringGroup(name: String): String {
        val k = key(name)
        return when {
            "coffee" in k -> "coffee"
            "tea" in k -> "tea"
            k == "water" || "sparkling" in k || "electrolyte" in k -> "water"
            else -> "other"
        }
    }

    val RING_ORDER = listOf("water", "coffee", "tea", "other")

    /** How far through the day's goal you'd usually be by now (07:00 to 21:00). */
    fun paceShare(minutes: Int, from: Int = 7 * 60, to: Int = 21 * 60): Double =
        ((minutes - from).toDouble() / (to - from)).coerceIn(0.0, 1.0)
}
