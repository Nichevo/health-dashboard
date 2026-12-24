package app.healthdash

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.math.roundToInt

/**
 * Reminders, worked out on the phone. Each one only fires when it's still
 * needed: the fast while it's still running, supplements when nothing has been
 * ticked for that time, and water when you're behind your usual pace.
 *
 * Settings live in the Settings tab so the dashboard can show them too:
 *   remind_fast    on | off
 *   remind_supps   on 08:30, 18:00
 *   remind_water   on 11:00, 15:00, 19:00
 *   remind_bed     off 21:30
 *   quiet_hours    on 22:00-07:00
 * "Pause for today" is kept on the phone only.
 */
object Reminders {
    const val FAST = "fast"
    const val SUPPS = "supps"
    const val WATER = "water"
    const val BED = "bed"
    val KINDS = listOf(FAST, SUPPS, WATER, BED)

    const val KEY_FAST = "remind_fast"
    const val KEY_SUPPS = "remind_supps"
    const val KEY_WATER = "remind_water"
    const val KEY_BED = "remind_bed"
    const val KEY_QUIET = "quiet_hours"

    val DEFAULTS = mapOf(
        KEY_FAST to "on",
        KEY_SUPPS to "on 08:30, 18:00",
        KEY_WATER to "on 11:00, 15:00, 19:00",
        KEY_BED to "off 21:30",
        KEY_QUIET to "on 22:00-07:00",
    )

    /** Fire water once you're at least this far behind pace (about one glass). */
    const val WATER_BEHIND_ML = 250

    /** A supplement tick this long before a reminder time counts for it. */
    const val SUPPS_WINDOW_MIN = 180

    const val CHANNEL = "reminders"

    // ---------- settings (pure) ----------

    /** On or off, plus times as minutes of the day. */
    data class Times(val on: Boolean, val times: List<Int>) {
        fun format(sep: String = ", "): String = (if (on) "on" else "off") + if (times.isEmpty()) "" else " " + times.joinToString(sep) { hm(it) }
    }

    data class Config(val fast: Boolean, val supps: Times, val water: Times, val bed: Times, val quiet: Times)

    fun hm(min: Int): String = "%02d:%02d".format(min / 60, min % 60)

    /** "on 08:30, 18:00", "off", "6:30 pm", "21:30:00", or a time by itself, which is a part of the day ("0.75"). Keeps the written order when `sort` is false. */
    fun parseTimes(v: String?, default: String, sort: Boolean = true): Times {
        val s = (v?.trim()?.takeIf { it.isNotEmpty() } ?: default).lowercase()
        s.toDoubleOrNull()?.takeIf { it > 0 && it < 1 }?.let { return Times(true, listOfNotNull(Time.minutesOf(it))) }
        val off = Regex("""^(off|no|false)\b""").containsMatchIn(s)
        val times = Regex("""(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?""").findAll(s).mapNotNull { m ->
            var h = m.groupValues[1].toInt()
            val mi = m.groupValues[2].toInt()
            when (m.groupValues[3]) {
                "pm" -> if (h < 12) h += 12
                "am" -> if (h == 12) h = 0
            }
            if (h > 23 || mi > 59) null else h * 60 + mi
        }.distinct().toList()
        return Times(!off, if (sort) times.sorted() else times)
    }

    fun config(settings: Map<String, String>): Config = Config(
        fast = parseTimes(settings[KEY_FAST], DEFAULTS.getValue(KEY_FAST)).on,
        supps = parseTimes(settings[KEY_SUPPS], DEFAULTS.getValue(KEY_SUPPS)),
        water = parseTimes(settings[KEY_WATER], DEFAULTS.getValue(KEY_WATER)),
        bed = parseTimes(settings[KEY_BED], DEFAULTS.getValue(KEY_BED)).let { it.copy(times = it.times.take(1)) },
        quiet = parseTimes(settings[KEY_QUIET], DEFAULTS.getValue(KEY_QUIET), sort = false).let { it.copy(times = it.times.take(2)) },
    )

    // ---------- when (pure) ----------

    fun inQuiet(min: Int, q: Times): Boolean {
        if (!q.on || q.times.size < 2) return false
        val (from, to) = q.times
        return when {
            from == to -> false
            from < to -> min in from until to
            else -> min >= from || min < to
        }
    }

    fun minuteOf(t: LocalDateTime) = t.hour * 60 + t.minute

    /** The next of `times` strictly after `now` (today or tomorrow) that isn't in quiet hours. */
    fun nextAt(now: LocalDateTime, times: List<Int>, quiet: Times): LocalDateTime? {
        val ok = times.filter { !inQuiet(it, quiet) }.sorted()
        if (ok.isEmpty()) return null
        val today = now.toLocalDate()
        for (day in listOf(today, today.plusDays(1))) {
            for (m in ok) {
                val t = day.atTime(m / 60, m % 60)
                if (t.isAfter(now)) return t
            }
        }
        return null
    }

    /** `at`, moved to the end of quiet hours if it falls inside them. */
    fun outOfQuiet(at: LocalDateTime, quiet: Times): LocalDateTime {
        if (!inQuiet(minuteOf(at), quiet)) return at
        val end = quiet.times[1]
        var t = at.toLocalDate().atTime(end / 60, end % 60)
        if (!t.isAfter(at)) t = t.plusDays(1)
        return t
    }

    /** When the fast reminder should go off, or null for none. */
    fun fastAt(now: LocalDateTime, st: State, cfg: Config, remindedFor: Double?): LocalDateTime? {
        val start = st.fastStart ?: return null
        if (!cfg.fast || remindedFor != null && Math.abs(remindedFor - start) < 1e-6) return null
        var at = Time.fromSerial(start + st.fastTarget / 24)
        if (!at.isAfter(now)) at = now.plusMinutes(1)
        return outOfQuiet(at, cfg.quiet)
    }

    /** How many ml behind the usual pace you are at `minute` (negative when ahead). */
    fun behindMl(drinksMl: Int, goalMl: Int, minute: Int): Int = (goalMl * Drinks.paceShare(minute)).roundToInt() - drinksMl

    /** Was a supplement ticked for the reminder at `slot`? Counts ticks since the earlier reminder or 3 hours before. */
    fun suppsTaken(tickedToday: List<Int>, slot: Int, slots: List<Int>): Boolean {
        val prev = slots.filter { it < slot }.maxOrNull() ?: 0
        val from = Math.max(slot - SUPPS_WINDOW_MIN, prev)
        return tickedToday.any { it >= from }
    }

    // ---------- alarms ----------

    private fun code(kind: String) = 100 + KINDS.indexOf(kind)

    private fun alarmIntent(context: Context, kind: String, slot: Int): PendingIntent =
        PendingIntent.getBroadcast(
            context, code(kind),
            Intent(context, ReminderReceiver::class.java).setAction(ReminderReceiver.REMIND).putExtra("kind", kind).putExtra("slot", slot),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun set(context: Context, kind: String, at: LocalDateTime?) {
        val am = context.getSystemService(AlarmManager::class.java)
        if (at == null) {
            am.cancel(alarmIntent(context, kind, 0))
            return
        }
        val pi = alarmIntent(context, kind, minuteOf(at))
        val ms = at.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, pi)
    }

    /** Sets the next alarm for each reminder from the saved settings and state. Cheap; call after any change. */
    fun schedule(context: Context) {
        val store = Store(context)
        if (!store.connected) {
            KINDS.forEach { set(context, it, null) }
            return
        }
        val cfg = config(store.settings)
        val st = store.state
        val now = LocalDateTime.now()
        set(context, FAST, fastAt(now, st, cfg, store.fastReminded))
        set(context, SUPPS, if (cfg.supps.on) nextAt(now, cfg.supps.times, cfg.quiet) else null)
        set(context, WATER, if (cfg.water.on) nextAt(now, cfg.water.times, cfg.quiet) else null)
        set(context, BED, if (cfg.bed.on) nextAt(now, cfg.bed.times, cfg.quiet) else null)
        // A fast that has ended doesn't need its reminder any more.
        if (!st.fasting) context.getSystemService(NotificationManager::class.java).cancel(id(FAST))
    }

    // ---------- notifications ----------

    fun id(kind: String) = 10 + KINDS.indexOf(kind)

    fun channel(context: Context) {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Fast target, supplements, water and bedtime. Change them in the app's Reminders screen."
            },
        )
    }

    private fun receiver(context: Context, action: String, code: Int) = PendingIntent.getBroadcast(
        context, code, Intent(context, ReminderReceiver::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** Opens a page of the dashboard. */
    fun open(context: Context, path: String, code: Int) = PendingIntent.getActivity(
        context, code, Intent(context, TwaActivity::class.java).putExtra(TwaActivity.PATH, path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun post(context: Context, kind: String, title: String, text: String, tap: PendingIntent, vararg actions: Pair<String, PendingIntent>) {
        if (!Notifier.allowed(context)) return
        // The lock screen only shows "Health reminder"; details need the phone unlocked.
        val public = Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_fast).setContentTitle("Health reminder").build()
        val b = Notification.Builder(context, CHANNEL)
            .setSmallIcon(if (kind == WATER) R.drawable.ic_water else R.drawable.ic_fast)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(public)
            .setContentIntent(tap)
        for ((label, pi) in actions) b.addAction(Notification.Action.Builder(null, label, pi).build())
        context.getSystemService(NotificationManager::class.java).notify(id(kind), b.build())
    }

    /** An alarm went off: check it's still needed, then show it. */
    fun fire(context: Context, kind: String, slot: Int) {
        val store = Store(context)
        if (!store.connected) return
        val now = LocalDateTime.now()
        val today = Time.isoDate(LocalDate.now())
        val cfg = config(store.settings)
        val st = store.state
        if (store.pausedOn == today || inQuiet(minuteOf(now), cfg.quiet)) return
        val pause = "Pause today" to receiver(context, ReminderReceiver.PAUSE, 120)
        when (kind) {
            FAST -> {
                val start = st.fastStart ?: return
                if (!cfg.fast || st.fastHours() < st.fastTarget - 0.02) return
                store.fastReminded = start
                val target = if (st.fastTarget % 1.0 == 0.0) st.fastTarget.toInt().toString() else "%.1f".format(st.fastTarget)
                post(
                    context, FAST, "Fast target reached",
                    "$target h done (${Time.hoursMinutes(st.fastHours())} so far). End it whenever you're ready.",
                    Widgets.fastPopup(context, 121),
                    "End fast" to Widgets.fastPopup(context, 122),
                )
            }
            SUPPS -> {
                if (!cfg.supps.on) return
                val ticked = if (st.suppDay == today) st.suppTimes else emptyList()
                if (suppsTaken(ticked, slot, cfg.supps.times)) return
                val part = if (slot < 12 * 60) "Morning" else if (slot < 17 * 60) "Afternoon" else "Evening"
                post(
                    context, SUPPS, "Supplements due",
                    "$part supplements haven't been ticked yet.",
                    open(context, "/#/supplements", 123),
                    "Open list" to open(context, "/#/supplements", 124), pause,
                )
            }
            WATER -> {
                if (!cfg.water.on) return
                val drinks = if (st.day == today) st.drinksMl else 0
                val behind = behindMl(drinks, st.goalMl, minuteOf(now))
                if (behind < WATER_BEHIND_ML) return
                post(
                    context, WATER, "Time for a drink",
                    "${Widgets.litres(drinks)} of ${Widgets.litres(st.goalMl)} so far, about ${(behind / 50) * 50} ml behind your usual pace.",
                    Widgets.drinkPopup(context, 125),
                    "+ Water ${st.waterMl}" to Widgets.action(context, ActionReceiver.ADD_WATER, 126),
                    "Other drink" to Widgets.drinkPopup(context, 127), pause,
                )
            }
            BED -> {
                if (!cfg.bed.on) return
                if (st.bedOpen != null) return
                post(
                    context, BED, "Bedtime soon", "Time to start winding down.", Widgets.sleepPopup(context, 128),
                    "Going to bed" to Widgets.checkIn(context, "evening", "bed", 129), pause,
                )
            }
        }
    }

    fun pauseToday(context: Context) {
        Store(context).pausedOn = Time.isoDate(LocalDate.now())
        val nm = context.getSystemService(NotificationManager::class.java)
        KINDS.forEach { nm.cancel(id(it)) }
    }
}

/** Alarms for reminders, and the "Pause today" button. */
class ReminderReceiver : BroadcastReceiver() {
    companion object {
        const val REMIND = "app.healthdash.REMIND"
        const val PAUSE = "app.healthdash.PAUSE_REMINDERS"
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            PAUSE -> {
                Reminders.pauseToday(context)
                Toast.makeText(context, "Reminders paused until tomorrow", Toast.LENGTH_SHORT).show()
            }
            REMIND -> {
                val kind = intent.getStringExtra("kind") ?: return
                val slot = intent.getIntExtra("slot", Reminders.minuteOf(LocalDateTime.now()))
                val done = goAsync()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        // Read your data first, so a fast ended or supplements ticked
                        // in the dashboard count. When that takes long, or you're
                        // offline, the saved state is used.
                        if (Store(context).connected) {
                            val sync = launch { runCatching { Repo(context).sync() } }
                            withTimeoutOrNull(8_000) { sync.join() }
                        }
                        Reminders.fire(context, kind, slot)
                        Widgets.update(context)
                    } finally {
                        Reminders.schedule(context)
                        done.finish()
                    }
                }
            }
        }
    }
}

/** Sets the alarms again after a restart or an app update. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Reminders.schedule(context)
    }
}
