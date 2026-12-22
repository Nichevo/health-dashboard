package app.healthdash

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

/** Supplements due and what a tick writes, with made-up data and the web app's rules. */
class SuppsTest {
    private val today = LocalDate.of(2033, 6, 15) // a Wednesday

    private val plan = listOf<List<Any?>>(
        listOf("My plan"),
        listOf("", "Frequency", "Supplement", "Dose (mg)", "Pulsing/Cycle", "Timing", "My Dose per Pill"),
        listOf("", "Daily", "Alpha", "250 – 500 mg", "", "AM/PM (Split)", "250mg"),
        listOf("", "Every 3", "Beta", "5g", "", "Lunch", ""),
        listOf("", "Daily", "Gamma", "10 mg", "5 days ON / 2 days OFF", "With breakfast", ""),
        listOf("", "Monthly", "Delta", "1 Capsule", "2 days per month", "Bed", ""),
        listOf("", "Occasional", "Epsilon", "1 tablet", "", "", ""),
        listOf(""),
        listOf("", "Daily", "Not on the plan", "1 mg"),
    )
    private val list = listOf<List<Any?>>(
        listOf("Supplement", "Status", "Usual amount", "Unit", "Pill size", "How often", "Timing"),
        listOf("Zeta", "Taking", 1, "tablet", "", "Daily", "Morning"),
        listOf("Eta", "Paused", 1, "tablet", "", "Daily", "Morning"),
    )
    private val bottles = listOf<List<Any?>>(
        listOf("Bottle", "Ingredient", "Per unit", "Unit", "Counts as", "Unit is", "Usual", "Size", "Opened", "Finished", "For"),
        listOf("Mix", "Gamma salt", 5, "mg", "Gamma", "tablet", 2, 60, "2033-06-01", "", "Gamma; Zeta"),
        listOf("Mix", "Theta", 0.1, "g", "Theta", "tablet", 2, 60, "2033-06-01", "", "Gamma; Zeta"),
        listOf("Old mix", "Gamma salt", 5, "mg", "Gamma", "capsule", 1, 60, "2033-01-01", "2033-05-30", "Gamma"),
    )
    private fun log(vararg rows: List<Any?>) = listOf<List<Any?>>(Supps.LOG_COLUMNS) + rows.toList()
    private fun take(day: String, name: String, slot: String, bottle: String = ""): List<Any?> = listOf(day, "07:00", name, 1, "mg", "", slot, "", "App", "", bottle)

    private fun data(log: List<List<Any?>> = log(), x: Map<Int, Set<LocalDate>> = emptyMap(), columns: List<Pair<String, Int>> = listOf("Alpha" to 10, "Gamma" to 11), date: LocalDate = today) =
        Supps.Data(Supps.parsePlan(plan), Supps.parseList(list), Supps.parseLog(log), Supps.parseBottles(bottles), columns, x, date)

    private fun Supps.Data.names(date: LocalDate) = due(date).map { "${it.slot} ${it.name}${if (it.taken) " ✓" else ""}" }

    @Test
    fun readsDosesAndTimings() {
        assertEquals(Supps.Dose(250.0, 500.0, "mg"), Supps.dose("250 – 500 mg"))
        assertEquals(Supps.Dose(5000.0, 5000.0, "IU"), Supps.dose("5k IU / 100mcg"))
        assertEquals(Supps.Dose(1000.0, 1500.0, "mg"), Supps.dose("1,000 – 1,500 mg"))
        assertNull(Supps.dose("some"))
        assertEquals(listOf("am", "bed"), Supps.slots("AM/PM (Split)"))
        assertEquals(listOf("am"), Supps.slots("With breakfast"))
        assertEquals(listOf("fasting"), Supps.slots("While fasting"))
        assertEquals("Below", Supps.vsPlan(0.1, "g", Supps.Dose(250.0, 500.0, "mg")))
    }

    @Test
    fun listsWhatIsDueByTimeOfDay() {
        assertEquals(listOf("am Alpha", "am Gamma", "am Zeta", "lunch Beta", "bed Alpha", "bed Delta"), data().names(today))
        assertEquals(listOf("2 tablets"), data().due(today).filter { it.name == "Gamma" }.map { it.amount })
        // 5 on, 2 off: not on a Saturday.
        val sat = LocalDate.of(2033, 6, 18)
        assertTrue(data(date = sat).names(sat).none { "Gamma" in it })
        // Every 3 days, and twice a month.
        val l = log(take("2033-06-13", "Beta", "Lunch"), take("2033-06-02", "Delta", "Bed"), take("2033-06-03", "Delta", "Bed"))
        assertEquals(listOf("am Alpha", "am Gamma", "am Zeta", "bed Alpha"), data(l).names(today))
    }

    @Test
    fun knowsWhatIsTaken() {
        // Split over the day: only the slot that was ticked is done.
        assertEquals(listOf("am Alpha ✓", "bed Alpha"), data(log(take("2033-06-15", "alpha", "Morning"))).names(today).filter { "Alpha" in it })
        // An x in Tracking with no log row counts for the whole day.
        assertEquals(listOf("am Alpha ✓", "bed Alpha ✓"), data(x = mapOf(10 to setOf(today))).names(today).filter { "Alpha" in it })
        // No time of day on the row: a once-a-day supplement is done.
        assertTrue("lunch Beta ✓" in data(log(take("2033-06-15", "Beta", ""))).names(today))
    }

    @Test
    fun aTickWritesTheLogAndTheMark() {
        val w = data().writes(listOf("Alpha"), "bed", today, "21:05")
        assertEquals(listOf(listOf("2033-06-15", "21:05", "Alpha", 250.0, "mg", 1.0, "Bed", "Within", "App", "", "")), w.appends)
        assertEquals(listOf(10), w.marks)
        assertTrue(w.rows.isEmpty())
    }

    @Test
    fun aBottleTicksEverythingItCountsForOnce() {
        val w = data().writes(listOf("Alpha", "Gamma", "Zeta"), "am", today, "07:10")
        assertEquals(listOf("Alpha", "Gamma", "Theta", "Zeta").sorted(), w.appends.map { it[2] as String }.sorted())
        val gamma = w.appends.first { it[2] == "Gamma" }
        assertEquals(listOf<Any?>(10.0, "mg", 2.0, "Morning", "Within", "App", "", "Mix"), gamma.drop(3))
        assertEquals(listOf<Any?>(2.0, "tablet"), w.appends.first { it[2] == "Zeta" }.subList(3, 5))
        assertEquals(setOf(10, 11), w.marks.toSet())
    }

    @Test
    fun sendingTheSameTapTwiceAddsNothing() {
        val first = data().writes(listOf("Alpha", "Gamma", "Zeta"), "am", today, "07:10")
        val again = data(log(*first.appends.toTypedArray())).writes(listOf("Alpha", "Gamma", "Zeta"), "am", today, "07:10")
        assertTrue(again.appends.isEmpty() && again.rows.isEmpty())
        // The first send stopped before its marks: this one adds them.
        assertEquals(setOf(10, 11), again.marks.toSet())
    }

    @Test
    fun findsTheTrackingColumns() {
        val head = listOf<List<Any?>>(
            listOf("", "", "Vits", "", "Other", ""),
            listOf("", "", "Daily_AM"),
            listOf("Date", "Weight", "Alpha", "Gamma", "Steps", ""),
        )
        assertEquals(listOf("Alpha" to 2, "Gamma" to 3), Supps.columns(head, "vits"))
        assertTrue(Supps.ticked("x") && Supps.ticked(true) && Supps.ticked(1) && !Supps.ticked("") && !Supps.ticked(false) && !Supps.ticked(null) && !Supps.ticked(0))
    }

    @Test
    fun theWidgetShowsTheFirstTimeOfDayWithSomethingLeft() {
        val due = listOf(SuppDue("am", "A", "", true), SuppDue("am", "B", "", false), SuppDue("bed", "C", "", false))
        assertEquals("am", Today.supps(due, 20)!!.slot)
        val bed = Today.supps(due.map { if (it.slot == "am") it.copy(taken = true) else it }, 9)!!
        assertEquals("bed", bed.slot)
        assertTrue(!bed.ready)
        assertNull(Today.supps(due.map { it.copy(taken = true) }, 9))
        assertEquals("A, B +1", Today.names(due, 2))
    }

    @Test
    fun theWidgetOffersTheCheckInForNow() {
        val at = { h: Int -> LocalDateTime.of(2033, 6, 15, h, 30) }
        assertEquals("morning", Today.checkIn(emptyMap(), State(), at(7)))
        assertEquals("mid_morning", Today.checkIn(emptyMap(), State(), at(10)))
        assertEquals("evening", Today.checkIn(emptyMap(), State(), at(18)))
        assertEquals("evening", Today.checkIn(emptyMap(), State(), at(1)))
        assertNull(Today.checkIn(emptyMap(), State(checkDay = "2033-06-15", checkDone = setOf("evening")), at(18)))
        // Yesterday's answers don't count for today.
        assertEquals("evening", Today.checkIn(emptyMap(), State(checkDay = "2033-06-14", checkDone = setOf("evening")), at(18)))
        assertTrue(Today.bedtime(State(), at(21)))
        assertTrue(!Today.bedtime(State(bedOpen = 1.0), at(21)))
        assertTrue(!Today.bedtime(State(), at(15)))
        assertTrue(!Today.bedtime(State(lastUp = Time.toSerial(at(1))), at(3)))
    }
}
