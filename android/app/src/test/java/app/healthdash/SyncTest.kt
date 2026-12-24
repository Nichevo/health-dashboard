package app.healthdash

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.time.LocalDate
import java.time.LocalDateTime

/** Where your taps go and what the widgets show, with your sheet, your own database, or both. All data is made up. */
class SyncTest {
    private val now = LocalDateTime.of(2026, 3, 5, 20, 0)
    private fun day(back: Long) = Math.round(Time.toSerial(now.toLocalDate().minusDays(back).atStartOfDay()))

    private fun tabs(): Array<Pair<String, List<List<Any?>>>> = arrayOf(
        "Settings" to listOf(listOf("Key", "Value", "Note"), listOf("fast_goal_hours", 16), listOf("remind_water", "on 11:00"), listOf("quiet_hours", "off")),
        "Tracking" to listOf(
            listOf("Body", "", "Fasting", "", "Vits"), listOf(), listOf("Date", "Weight (Kg)", "Fast start", "Fast end", "Zinc", "Iron"),
            listOf(day(2), 80.2, 0.75, 0.5, "x"), listOf(day(1), 80.1), listOf(day(0), 80.0),
        ),
        "Fasts" to listOf(Tabs.FAST_COLUMNS, listOf(day(3) + 0.75, day(2) + 0.5, 18, "", "Food", "", "App")),
        "My Water" to listOf(Drinks.COLUMNS, listOf(day(1), 0.5, "Tea", 200, 170, 34, 0, "App"), listOf(day(0), 0.375, "Water", 300, 300, 0, 0, "App")),
        "Sleep times" to listOf(Sleep.COLUMNS, listOf(day(1) + 0.9375, day(0) + 0.25, 7.5, "App")),
        "Check-ins" to listOf(listOf("Date", "Time", "Mood", "Tags", "Note"), listOf(day(1), 0.3, 4)),
        "Supplement log" to listOf(Supps.LOG_COLUMNS, listOf(day(2), 0.34, "Zinc", 15, "mg", 1, "Morning", "Within", "App")),
        "Plan" to listOf(listOf("My plan"), listOf("Supplement", "Frequency", "Timing", "Dose (mg)", "My dose per pill"), listOf("Zinc", "Daily", "AM", "15 mg", "15 mg"), listOf("Iron", "Daily", "AM", "20 mg", "20 mg")),
        "Supplement list" to listOf(listOf("Supplement", "Status"), listOf("Zinc", "taking"), listOf("Iron", "taking")),
    )

    private inner class World(connect: Boolean = true, leads: Boolean = false) {
        val sheet = FakeSheet(*tabs())
        val database = FakeDatabase(*tabs()).also { it.leads = leads }
        val phone = FakePhone(sheet, database, now)
        val store = fakeStore(connect).also { it.databaseLeads = leads }
        val repo = Repo(store, phone)
        fun sync() = runBlocking { repo.sync() }
        fun compare() = runBlocking { repo.compareIfDue() }

        /** A day of tapping everything that the widgets have. */
        fun tapAll() {
            repo.addDrink("Coffee", 500, now.withHour(10))
            store.state = store.state.copy(fastStart = null)
            repo.startFast(now.minusDays(1).withHour(19))
            repo.endFast(now.withHour(13).withMinute(5))
            repo.startFast(now.minusMinutes(30))
            repo.goToBed(now.minusDays(1).withHour(22))
            repo.lightsOut(now.minusDays(1).withHour(22).withMinute(20))
            repo.getUp(now.withHour(6).withMinute(10))
            repo.checkIn("morning", mapOf("Mood" to 5), now.withHour(7))
            repo.checkIn("evening", mapOf("Headache evening" to 2), now)
            repo.takeSupps("am", listOf("Zinc", "Iron"), now.withHour(8))
            store.setSetting("remind_water", "off")
            store.setSetting("remind_bed", "on 21:30")
        }
    }

    @Test
    fun whateverLeadsTheSameGoesIn() {
        val alone = World(connect = false).apply { tapAll(); sync() }
        val both = World().apply { tapAll(); sync() }
        val database = World(leads = true).apply { tapAll(); sync() }
        for (tab in alone.sheet.tabs.keys) {
            assertEquals(tab, alone.sheet.rows(tab), both.sheet.rows(tab))
            assertEquals(tab, alone.sheet.rows(tab), both.database.rows(tab))
            assertEquals(tab, alone.sheet.rows(tab), database.database.rows(tab))
        }
        // Without a key nothing goes to the dashboard, and once that leads nothing goes to Google.
        assertEquals(emptyList<String>(), alone.database.looks)
        assertEquals(tabs().toList(), database.sheet.tabs.toList())
        assertEquals(0, database.sheet.reads)
        for (w in listOf(alone, both, database)) assertEquals(emptyList<Op>(), w.store.pending())

        // A few of them, to see that they're right.
        val t = { h: Int, m: Int -> (h * 60 + m) / 1440.0 }
        assertEquals(listOf(day(0), t(10, 0), "Coffee", 500, 400, 200, 0.0, "App"), alone.sheet.rows("My Water")[3])
        assertEquals(listOf(day(0), 80.0, t(19, 0), t(13, 5), "x", "x"), alone.sheet.rows("Tracking")[5])
        assertEquals(listOf(listOf("remind_water", "off"), listOf("quiet_hours", "off"), listOf("remind_bed", "on 21:30", "Phone reminders")), alone.sheet.rows("Settings").drop(2))
        assertEquals(listOf("Date", "Time", "Mood", "Tags", "Note", "Headache evening", "Evening time"), alone.sheet.rows("Check-ins")[0])
        assertEquals(listOf(day(0), t(7, 0), 5, "", "", 2, t(20, 0)), alone.sheet.rows("Check-ins")[2])

        // And the widgets show the same.
        val shown = listOf(alone, both, database).map { it.store.state.copy(loadedAt = 0) }
        assertEquals(shown[0], shown[1])
        assertEquals(shown[0], shown[2])
        assertEquals(800, shown[0].drinksMl)
        assertEquals(setOf("morning", "evening"), shown[0].checkDone)
        assertEquals(listOf(true, true), shown[0].suppDue.map { it.taken })
        assertEquals("off", database.store.settings["remind_water"])
    }

    @Test
    fun aLongFastKeepsItsDate() {
        val w = World(leads = true)
        w.repo.startFast(now.minusDays(2).withHour(18))
        w.repo.endFast(now.withHour(12))
        w.sync()
        assertEquals(listOf(day(2) + 0.75, 0.5), w.database.rows("Tracking")[5].subList(2, 4))
    }

    @Test
    fun sentTwiceIsSavedOnce() {
        for (leads in listOf(false, true)) {
            val w = World(leads = leads).apply { tapAll() }
            val ops = w.store.pending()
            w.sync()
            val rows = w.database.tabs.keys.map { w.database.rows(it) }
            // The answers got lost, so the taps are still waiting.
            ops.forEach(w.store::enqueue)
            w.sync()
            assertEquals(rows, w.database.tabs.keys.map { w.database.rows(it) })
        }
    }

    @Test
    fun yourSheetDoesntWaitForTheDatabase() {
        for (trouble in listOf(IOException("offline"), OwnSheet.NotLetIn(), HttpError(503, "busy"))) {
            val w = World()
            w.database.down = trouble
            w.repo.addDrink("Coffee", 500, now)
            assertEquals(800, w.sync().drinksMl)
            assertEquals(4, w.sheet.rows("My Water").size)
            assertEquals(3, w.database.rows("My Water").size)
        }
        // Not even when it only goes wrong while saving.
        val w = World()
        w.database.before = { throw IOException("offline") }
        w.repo.addDrink("Coffee", 500, now)
        assertEquals(800, w.sync().drinksMl)
        assertEquals(emptyList<Op>(), w.store.pending())
    }

    @Test
    fun tapsWaitWhileTheDatabaseLeads() {
        val w = World(leads = true)
        w.sync()
        w.database.down = IOException("offline")
        w.repo.addDrink("Coffee", 500, now)
        assertThrows(IOException::class.java) { w.sync() }
        assertEquals(1, w.store.pending().size)
        w.database.down = OwnSheet.NotLetIn()
        assertThrows(OwnSheet.NotLetIn::class.java) { w.sync() }
        // Nor without its key: Google isn't the one to go to.
        val key = w.store.key
        w.store.key = null
        assertThrows(OwnSheet.NotLetIn::class.java) { w.sync() }
        assertEquals(0, w.sheet.reads)
        w.store.key = key
        w.database.down = null
        assertEquals(800, w.sync().drinksMl)
        assertEquals(0, w.store.pending().size)
    }

    @Test
    fun followsWhenTheyChangePlaces() {
        // Right between asking who leads and saving.
        val w = World()
        w.database.before = {
            w.database.log++
            if (!w.database.leads) {
                w.database.leads = true
                throw OwnSheet.ChangedPlaces()
            }
        }
        w.repo.addDrink("Coffee", 500, now)
        w.repo.checkIn("morning", mapOf("Mood" to 5), now)
        assertEquals(800, w.sync().drinksMl)
        assertTrue(w.store.databaseLeads)
        assertEquals(emptyList<Op>(), w.store.pending())
        assertEquals(500, w.database.rows("My Water")[3][3])
        assertEquals(5, w.database.rows("Check-ins")[2][2])

        // And back.
        w.database.before = { w.database.log++ }
        w.database.leads = false
        w.repo.addDrink("Tea", 200, now)
        w.sync()
        assertFalse(w.store.databaseLeads)
        assertEquals("Tea", w.sheet.rows("My Water").last()[2])
        assertEquals(1, w.sheet.rows("My Water").count { it[2] == "Coffee" })
    }

    @Test
    fun readsTheDatabaseOnlyWhenThereIsSomethingNew() {
        val w = World(leads = true)
        /** Whether a sync reads anything. */
        fun reads(change: () -> Unit = {}): Boolean {
            change()
            val before = w.database.reads
            w.sync()
            return w.database.reads > before
        }
        assertTrue(reads())
        assertFalse(reads())
        assertEquals(listOf(" 1.0.30 true", "0 1.0.30 true"), w.database.looks)
        assertTrue(reads { w.database.log++ })
        assertFalse(reads())
        // What you tapped yourself is in there by then.
        assertTrue(reads { w.repo.addDrink("Coffee", 500, now) })
        assertFalse(reads())
        assertTrue(reads { w.phone.now = now.plusHours(5) })
        assertFalse(reads())
        assertTrue(reads { w.store.state = w.store.state.copy(loadedAt = System.currentTimeMillis() - 4 * 3_600_000) })
        assertTrue(reads { w.store.state = w.store.state.copy(needsSignIn = true) })
        assertFalse(w.store.state.needsSignIn)
        // The Today widget is new on the home screen.
        assertTrue(reads { w.store.mark = "" })
        // After your sheet has led again for a while, it starts afresh.
        w.database.leads = false
        w.sync()
        w.database.leads = true
        assertTrue(reads())
    }

    @Test
    fun aTapThatIsRefusedHoldsUpNothing() {
        val w = World(leads = true)
        w.database.before = { if ("Fasts" in it) throw HttpError(400, "no") else w.database.log++ }
        w.repo.startFast(now)
        w.repo.addDrink("Coffee", 500, now)
        assertEquals(800, w.sync().drinksMl)
        assertNull(w.store.state.fastStart)
        assertEquals(listOf(true), w.store.pending().map { it is Op.FastStart })
    }

    @Test
    fun hearsHowTheMorningRunWent() {
        val w = World()
        w.sync()
        assertEquals(emptyList<Run>(), w.phone.runs)
        w.database.run = Run("then", "failed", listOf("no luck"))
        w.sync()
        assertEquals(listOf(w.database.run), w.phone.runs)
        assertEquals("made-up.access", w.phone.asked!!.id)
    }

    @Test
    fun looksOnceADayWhetherBothAreTheSame() {
        val w = World()
        val today = now.toLocalDate()
        fun at(hour: Int, day: LocalDate = today): List<Pair<LocalDate, List<String>>> {
            w.phone.now = day.atTime(hour, 10)
            w.compare()
            return w.database.checks
        }
        assertEquals(0, at(11).size)
        assertEquals(listOf(today to emptyList<String>()), at(12))
        assertEquals(1, at(15).size)

        // A drink that was typed in the sheet: the dashboard brings it across the next time that's opened.
        w.sheet.tabs.getValue("My Water") += mutableListOf<Any?>(day(-1), 0.4, "Tea", 200)
        val tomorrow = today.plusDays(1)
        for (hour in 12..14) assertEquals(1, at(hour, tomorrow).size)
        val reads = w.database.reads
        assertEquals(1, at(14, tomorrow).size)
        assertEquals(reads, w.database.reads)
        w.database.tabs.getValue("My Water") += mutableListOf<Any?>(day(-1), 0.4, "Tea", 200)
        assertEquals(tomorrow to emptyList<String>(), at(15, tomorrow).last())

        // This one doesn't come.
        w.database.tabs.getValue("My Water").last()[3] = 250
        w.sheet.tabs.getValue("Settings") += mutableListOf<Any?>("remind_bed", "on 21:00")
        val later = tomorrow.plusDays(1)
        w.sheet.tabs.getValue("My Water").last()[0] = day(-2)
        w.database.tabs.getValue("My Water").last()[0] = day(-2)
        for (hour in 12..16) assertEquals(2, at(hour, later).size)
        assertEquals(later to listOf("drinks", "reminders"), at(17, later).last())
        assertEquals(3, at(18, later).size)

        // An answer that doesn't come counts as a try.
        w.database.down = IOException("offline")
        assertThrows(IOException::class.java) { at(12, later.plusDays(1)) }
        at(12, later.plusDays(1))

        // Once the database leads there's nothing to look at.
        w.database.down = null
        w.database.leads = true
        assertEquals(3, at(12, later.plusDays(2)).size)
        assertTrue(w.store.databaseLeads)
        assertEquals(3, at(13, later.plusDays(2)).size)
    }

    @Test
    fun comparesEverythingThatTheWidgetsShow() {
        // Something new in the state has to be compared too.
        assertEquals(State().toJson().keySet() - setOf("needsSignIn", "loadedAt"), Same.PARTS.values.flatten().toSet())
        val st = State(fastStart = 46000.3125, drinkParts = mapOf("tea" to 200))
        fun off(b: State, settings: Map<String, String> = emptyMap()) = Same.off(Same.Seen(emptyMap(), st), Same.Seen(settings, b))
        assertEquals(emptyList<String>(), off(st.copy(fastStart = 46000.312500001, loadedAt = 5)))
        assertEquals(listOf("fasts"), off(st.copy(fastStart = 46000.313)))
        assertEquals(listOf("fasts", "drinks"), off(st.copy(fastStart = null, drinkParts = mapOf("tea" to 250))))
        assertEquals(emptyList<String>(), off(st, mapOf("remind_water" to "on 11:00, 15:00, 19:00", "bp_limit_sys" to "135")))
        assertEquals(listOf("drinks", "check-ins", "reminders"), off(st, mapOf("remind_bed" to "on 21:30", "checkin_items" to "Mood", "drink_caffeine" to "Coffee 50")))
    }

    @Test
    fun theKeyIsLockedAway() {
        val prefs = FakePrefs()
        val store = Store(prefs, FakeVault)
        assertNull(store.key)
        store.key = OwnSheet.Key("made-up.access", "made-up-secret")
        assertEquals(OwnSheet.Key("made-up.access", "made-up-secret"), store.key)
        assertNotEquals("made-up.access made-up-secret", prefs.getString("key", null))
        store.key = null
        assertFalse(prefs.contains("key"))
        // A phone that can't open it any more.
        val broken = object : Vault { override fun lock(text: String) = text; override fun open(locked: String): String? = null }
        assertNull(Store(prefs.apply { putString("key", "x") }, broken).key)
    }

    @Test
    fun tellsOnceThatARunWentWrong() {
        val run = Run("now", "failed", emptyList())
        assertEquals(Notifier.About.TELL, Notifier.about(run, "before", shows = true, quiet = false))
        assertEquals(Notifier.About.TELL, Notifier.about(run.copy(how = "warning"), null, shows = true, quiet = false))
        assertEquals(Notifier.About.NOTHING, Notifier.about(run, "now", shows = true, quiet = false))
        // It keeps until you can see it.
        assertEquals(Notifier.About.NOTHING, Notifier.about(run, "before", shows = true, quiet = true))
        assertEquals(Notifier.About.NOTHING, Notifier.about(run, "before", shows = false, quiet = false))
        assertEquals(Notifier.About.CLEAR, Notifier.about(run.copy(how = "ok"), "before", shows = true, quiet = true))
    }

    @Test
    fun aTimeByItselfIsATime() {
        // As Google and the database give "21:30" typed in a cell by itself.
        assertEquals(listOf(21 * 60 + 30), Reminders.parseTimes("0.8958333333333334", "off").times)
        assertEquals(listOf(8 * 60 + 30), Reminders.config(mapOf("remind_supps" to "0.354166666666667")).supps.times)
        assertTrue(Reminders.parseTimes("0.354166666666667", "off").on)
    }
}
