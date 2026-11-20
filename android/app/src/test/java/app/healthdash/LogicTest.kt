package app.healthdash

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

class LogicTest {
    @Test
    fun serialsMatchTheSheet() {
        // 2026-11-17 07:50 in the sheet is 46343.326388...
        val s = Time.toSerial(LocalDateTime.of(2026, 11, 17, 7, 50))
        assertEquals(46343.3263889, s, 1e-6)
        assertEquals("2026-11-17 07:50", Time.sheetDateTime(s))
        assertEquals(s, Time.parseDateTime("17/11/2026 07:50")!!, 1e-9)
        assertEquals(s, Time.parseDateTime("2026-11-17 07:50")!!, 1e-9)
        assertEquals(LocalDate.of(2026, 11, 17), Time.parseDate(46343.0))
        assertNull(Time.parseDateTime("25:00"))
    }

    @Test
    fun drinksMatchTheWebApp() {
        val r = Drinks.Rules(mapOf("drink_goal_l" to "3.3", "drink_buttons" to "Water 300, Coffee 500"))
        assertEquals(3300, r.goalMl)
        assertEquals(300, r.waterMl)
        assertEquals(400, Drinks.balance("Coffee", 500))
        assertEquals(200, Drinks.caffeine("Coffee", 500, r))
        assertEquals(1.0, Drinks.stdDrinks("Wine", 100, r), 0.05)
        assertEquals(-240, Drinks.balance("Wine", 150))
    }

    @Test
    fun fastsAreReadByHeader() {
        val rows = listOf(
            listOf<Any?>("Started", "Ended", "Hours", "Target (h)"),
            listOf<Any?>("2026-11-17 20:00", "2026-11-18 12:00", 16, 16),
            listOf<Any?>(46345.8, null, null, null),
        )
        val f = Repo.parseFasts(rows)
        assertEquals(2, f.size)
        assertEquals(16.0, f[0].target!!, 0.0)
        assertNull(f[1].end)
    }

    @Test
    fun drinksSplitByRingColour() {
        assertEquals("coffee", Drinks.ringGroup("Decaf coffee"))
        assertEquals("tea", Drinks.ringGroup("Herbal tea"))
        assertEquals("water", Drinks.ringGroup("Sparkling water"))
        assertEquals("other", Drinks.ringGroup("Wine"))
        val rows = listOf(
            listOf<Any?>("Date", "Time", "Drink", "Volume (ml)"),
            listOf<Any?>("2026-11-20", "07:00", "Water", 300),
            listOf<Any?>("2026-11-20", "08:00", "Coffee", 500),
            listOf<Any?>("2026-11-20", "10:00", "Tea", "300"),
            listOf<Any?>("2026-11-19", "10:00", "Tea", 300),
        )
        val day = LocalDate.of(2026, 11, 20)
        assertEquals(mapOf("water" to 300, "coffee" to 500, "tea" to 300), Repo.drinkPartsOn(rows, day))
        assertEquals(1100, Repo.drinksOn(rows, day))
    }
}
