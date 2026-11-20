package app.healthdash

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

class ReminderTest {
    private val quiet = Reminders.parseTimes("on 22:00-07:00", "", sort = false)

    @Test
    fun readsSettings() {
        val c = Reminders.config(emptyMap())
        assertTrue(c.fast)
        assertEquals(listOf(8 * 60 + 30, 18 * 60), c.supps.times)
        assertTrue(c.water.on)
        assertFalse(c.bed.on)
        assertEquals(listOf(21 * 60 + 30), c.bed.times)
        assertEquals(listOf(22 * 60, 7 * 60), c.quiet.times)

        val t = Reminders.parseTimes("off 6:30 pm, 08:00:00", "")
        assertFalse(t.on)
        assertEquals(listOf(8 * 60, 18 * 60 + 30), t.times)
        assertEquals("off 08:00, 18:30", t.format())
        assertEquals("on 22:00-07:00", quiet.format("-"))
        assertFalse(Reminders.config(mapOf("remind_fast" to "off")).fast)
    }

    @Test
    fun quietHoursWrapMidnight() {
        assertTrue(Reminders.inQuiet(23 * 60, quiet))
        assertTrue(Reminders.inQuiet(6 * 60 + 59, quiet))
        assertFalse(Reminders.inQuiet(7 * 60, quiet))
        assertFalse(Reminders.inQuiet(12 * 60, quiet))
        assertFalse(Reminders.inQuiet(23 * 60, quiet.copy(on = false)))
    }

    @Test
    fun nextTimeSkipsQuietAndRollsOver() {
        val now = LocalDateTime.of(2026, 11, 20, 18, 0)
        val times = listOf(8 * 60 + 30, 18 * 60, 22 * 60 + 30)
        // 18:00 is now, not after it; 22:30 is quiet; so tomorrow 08:30.
        assertEquals(LocalDateTime.of(2026, 11, 21, 8, 30), Reminders.nextAt(now, times, quiet))
        assertEquals(LocalDateTime.of(2026, 11, 20, 18, 0), Reminders.nextAt(now.minusMinutes(1), times, quiet))
        assertNull(Reminders.nextAt(now, listOf(23 * 60), quiet))
    }

    @Test
    fun fastReminderOncePerFastAndNotInQuietHours() {
        val cfg = Reminders.config(emptyMap())
        val start = Time.toSerial(LocalDateTime.of(2026, 11, 20, 2, 0))
        val st = State(fastStart = start, fastTarget = 18.0)
        val now = LocalDateTime.of(2026, 11, 20, 12, 0)
        assertEquals(LocalDateTime.of(2026, 11, 20, 20, 0), Reminders.fastAt(now, st, cfg, null))
        assertNull(Reminders.fastAt(now, st, cfg, start))
        // Target at 23:00 lands in quiet hours: wait until 07:00.
        assertEquals(LocalDateTime.of(2026, 11, 21, 7, 0), Reminders.fastAt(now, st.copy(fastTarget = 21.0), cfg, null))
        assertNull(Reminders.fastAt(now, st.copy(fastStart = null), cfg, null))
    }

    @Test
    fun onlyWhenStillNeeded() {
        // 3.3 L goal, 07:00-21:00 pace: by 14:00 about 1650 ml.
        assertEquals(1650, Reminders.behindMl(0, 3300, 14 * 60))
        assertTrue(Reminders.behindMl(1500, 3300, 14 * 60) < Reminders.WATER_BEHIND_ML)
        val slots = listOf(8 * 60 + 30, 18 * 60)
        assertTrue(Reminders.suppsTaken(listOf(7 * 60), 8 * 60 + 30, slots))
        assertFalse(Reminders.suppsTaken(listOf(4 * 60), 8 * 60 + 30, slots))
        // The morning tick doesn't count for the evening.
        assertFalse(Reminders.suppsTaken(listOf(7 * 60), 18 * 60, slots))
        assertTrue(Reminders.suppsTaken(listOf(7 * 60, 16 * 60), 18 * 60, slots))
        assertEquals(7 * 60 + 12, Time.minutesOf(0.3))
        assertEquals(7 * 60 + 5, Time.minutesOf("07:05"))
    }
}
