package app.healthdash

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
    fun shortFastsAreKeptButNotCounted() {
        val rows = listOf(
            listOf<Any?>("Started", "Ended", "Hours", "Target (h)", "Broke with", "Note", "Source", "Check", "Leave out"),
            listOf<Any?>("2026-11-17 17:00", "2026-11-17 19:20", 2.33, null, "Food", "", "App", "", ""),
            listOf<Any?>("2026-11-18 17:00", "2026-11-18 19:20", 2.33, null, "Food", "", "App", "", "no"),
            listOf<Any?>("2026-11-18 20:00", "2026-11-19 12:00", 16, null, "Food", "", "App", "", ""),
        )
        val f = Repo.parseFasts(rows)
        assertTrue(f[0].short(Repo.SHORT_FAST_H))
        assertTrue(!f[1].short(Repo.SHORT_FAST_H))
        assertTrue(f[1].countAnyway)
        assertTrue(!f[2].short(Repo.SHORT_FAST_H))
        assertTrue(!f[0].short(2.0))
        assertEquals(4.0, Repo.shortHours(mapOf("fast_short_hours" to "4")), 0.0)
        assertEquals(Repo.SHORT_FAST_H, Repo.shortHours(emptyMap()), 0.0)
        assertEquals("yes", Repo.fastRow(1000.0, null, null, "", "App", "Start saved twice", "yes")[8])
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
    fun drinkPopUpShowsYourDrinksAndFittingSizes() {
        val today = LocalDate.of(2026, 11, 28)
        val rows = listOf<List<Any?>>(
            listOf("Date", "Time", "Drink", "Volume (ml)"),
            listOf("2026-11-27", "08:00", "Coffee", 500),
            listOf("2026-11-27", "09:00", "Water", 300),
            listOf("2026-11-27", "10:00", "water", 300),
            listOf("2026-11-26", "19:00", "Wine", 150),
            listOf("2026-08-01", "19:00", "Beer", 330), // too long ago
        )
        assertEquals(listOf("Water", "Coffee", "Wine"), Repo.recentDrinks(rows, today))
        assertEquals(150, Drinks.sizesFor("Wine").let { it.first[it.second].ml })
        assertEquals(330, Drinks.sizesFor("Cider").let { it.first[it.second].ml })
        assertEquals(30, Drinks.sizesFor("Strong alcohol").let { it.first[it.second].ml })
        assertEquals(300, Drinks.sizesFor("Kombucha").let { it.first[it.second].ml })
        assertEquals(listOf("Wine"), Drinks.suggest("wi", listOf("Water")))
        assertEquals("Beer", Drinks.suggest("be", emptyList()).first())
        assertTrue(Drinks.suggest("", emptyList()).isEmpty())
        // Ginger ale and rum-free drinks aren't alcohol.
        assertEquals(0.0, Drinks.stdDrinks("Ginger ale", 330, Drinks.Rules(emptyMap())), 0.0)
        assertTrue(Drinks.stdDrinks("Gin and tonic", 200, Drinks.Rules(emptyMap())) > 0)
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

    @Test
    fun drinksInTheOrderYouHadThem() {
        val rows = listOf(
            listOf<Any?>("Date", "Time", "Drink", "Volume (ml)"),
            listOf<Any?>("2026-11-20", "10:00", "Water", 300),
            listOf<Any?>("2026-11-20", "07:00", "Coffee", 500),
            listOf<Any?>("2026-11-20", "11:00", "Water", 300),
            listOf<Any?>("2026-11-20", "13:00", "Tea", 300),
        )
        assertEquals(listOf("coffee" to 500, "water" to 600, "tea" to 300), Repo.drinkSeqOn(rows, LocalDate.of(2026, 11, 20)))
    }

    @Test
    fun sleepTapsMatchTheWebApp() {
        val rows = listOf(
            listOf<Any?>("Bed", "Up", "Hours", "Source", "Note", "Lights out"),
            listOf<Any?>("2026-11-19 22:30", "2026-11-20 06:30", 8, "App", "", "2026-11-19 23:00"),
            listOf<Any?>("2026-11-20 22:15", "", "", "App", "", ""),
        )
        val nights = Sleep.parse(rows)
        assertEquals(2, nights.size)
        val now = Time.toSerial(LocalDateTime.of(2026, 11, 20, 23, 0))
        val open = Sleep.open(nights, now)!!
        assertEquals(3, open.row)
        val last = Sleep.last(nights)!!
        assertEquals(7.5, Sleep.hours(last.bed!!, last.lights, last.up!!), 1e-6)
        assertEquals(8.0, Sleep.hoursCell(last.bed, last.up))
        // 45 min after going to bed with no lights out yet: offer Lights out; later: I'm up.
        val st = State(bedOpen = open.bed)
        assertEquals(Sleep.Next.LIGHTS, Sleep.next(st, now))
        assertEquals(Sleep.Next.UP, Sleep.next(st, now + 4.0 / 24))
        assertEquals(Sleep.Next.BED, Sleep.next(State(), now))
        // A bed tap older than 16 h is no longer open.
        assertEquals(null, Sleep.open(nights, now + 1.0))
    }

    @Test
    fun checkInsMatchTheWebApp() {
        val items = CheckIns.items(null)
        assertEquals(14, items.size)
        val w = CheckIns.parseWhen(null)
        assertEquals(listOf("mood", "sleep_felt", "night_water"), CheckIns.itemsFor(items, w, "morning").map { it.key })
        assertEquals(listOf("headache", "allergy"), CheckIns.itemsFor(items, w, "mid_morning").map { it.key })
        assertEquals("Headache mid-morning", CheckIns.header(items.first { it.key == "headache" }, "mid_morning"))
        assertEquals("Mid-morning time", CheckIns.timeHeader("mid_morning"))
        assertEquals("Wake up", CheckIns.label("morning"))
        // An old setting naming morning keeps it there; "wake up" reads as morning.
        assertEquals(listOf("morning"), CheckIns.parseWhen("Headache: morning").items["headache"])
        assertEquals(listOf("morning", "mid_morning"), CheckIns.parseWhen("Mood: wake up + mid-morning").items["mood"])
        assertEquals(listOf("stool"), CheckIns.itemsFor(items, w, "midday").map { it.key })
        assertTrue(CheckIns.itemsFor(items, w, "evening").any { it.key == "mood" })
        // Allergy is asked twice, also with lists and settings from before it existed, unless it's off.
        assertTrue(CheckIns.itemsFor(CheckIns.items("Mood, Energy"), CheckIns.parseWhen("Everything else: morning"), "evening").any { it.key == "allergy" })
        assertTrue(CheckIns.itemsFor(items, CheckIns.parseWhen("Allergy: off"), "evening").none { it.key == "allergy" })
        // Night water is asked at wake up, also with lists and settings from before it existed, unless it's off.
        assertEquals(listOf("night_water"), CheckIns.itemsFor(CheckIns.items("Mood"), CheckIns.parseWhen("Everything else: evening"), "morning").map { it.key })
        assertTrue(CheckIns.itemsFor(items, CheckIns.parseWhen("Night water: off"), "morning").none { it.key == "night_water" })
        assertEquals("'Log'!A:A", Sheets.firstColumn("'Log'!A:K"))
        assertEquals("'Log'!A:A", Sheets.firstColumn("'Log'!A:A"))
        val stool = items.first { it.key == "stool" }
        assertEquals("Stool (Bristol)", CheckIns.header(stool, "morning"))
        assertEquals("Stool midday", CheckIns.header(stool, "midday"))
        assertEquals("Mood evening", CheckIns.header(items.first { it.key == "mood" }, "evening"))
        val rows = listOf(
            listOf<Any?>("Date", "Time", "Mood", "Mood evening", "Evening time"),
            listOf<Any?>("2026-11-22", "06:50", 4, "", ""),
        )
        assertEquals(setOf("morning"), CheckIns.doneParts(rows, LocalDate.of(2026, 11, 22)))
        assertEquals(LocalDate.of(2026, 11, 21), CheckIns.dayFor(LocalDateTime.of(2026, 11, 22, 0, 30)))
    }

    @Test
    fun onlyARefusedTapIsSkipped() {
        assertTrue(Repo.refused(400))
        // Sign-in, access, timeouts and "too busy" stop the whole sync instead, so every tap stays queued.
        for (code in listOf(401, 403, 408, 429, 500, 503)) assertTrue("$code", !Repo.refused(code))
    }
}
