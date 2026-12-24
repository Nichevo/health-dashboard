package app.healthdash

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat

/** The glance pair: a fast ring and a water ring, each with one button. */
class FastWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Widgets.update(context)
        Sync.soon(context)
    }
}

class WaterWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Widgets.update(context)
        Sync.soon(context)
    }
}

/** Going to bed, lights out and I'm up, with last night's hours. */
class SleepWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Widgets.update(context)
        Sync.soon(context)
    }
}

/** Fast and Water side by side, 4 x 2. */
class PairWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Widgets.update(context)
        Sync.soon(context)
    }
}

/** Fast, water, the supplements due now and the next check-in, 4 x 3. */
class TodayWidget : AppWidgetProvider() {
    /** The first one on the home screen: the supplements due haven't been read until now. */
    override fun onEnabled(context: Context) {
        Store(context).mark = ""
    }

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        Widgets.update(context)
        Sync.soon(context)
    }
}

object Widgets {
    /** The Today widget is on the home screen, so the supplements due are worth reading. */
    fun hasToday(context: Context) = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, TodayWidget::class.java)).isNotEmpty()

    /** Redraws every widget, the tiles and the ongoing fast card from the saved state. */
    fun update(context: Context) {
        val store = Store(context)
        val st = store.state
        val m = AppWidgetManager.getInstance(context)
        for (id in m.getAppWidgetIds(ComponentName(context, FastWidget::class.java))) m.updateAppWidget(id, fastViews(context, st, store.connected))
        for (id in m.getAppWidgetIds(ComponentName(context, WaterWidget::class.java))) m.updateAppWidget(id, waterViews(context, st, store.connected))
        for (id in m.getAppWidgetIds(ComponentName(context, SleepWidget::class.java))) m.updateAppWidget(id, sleepViews(context, st, store.connected))
        for (id in m.getAppWidgetIds(ComponentName(context, PairWidget::class.java))) m.updateAppWidget(id, pairViews(context, st, store.connected))
        for (id in m.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))) m.updateAppWidget(id, todayViews(context, st, store))
        Notifier.update(context)
        Tiles.refresh(context)
        Reminders.schedule(context)
    }

    private fun color(c: Context, id: Int) = ContextCompat.getColor(c, id)

    private fun pending(context: Context, code: Int, intent: Intent, activity: Boolean): PendingIntent {
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return if (activity) PendingIntent.getActivity(context, code, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags)
        else PendingIntent.getBroadcast(context, code, intent, flags)
    }

    fun action(context: Context, action: String, code: Int) =
        pending(context, code, Intent(context, ActionReceiver::class.java).setAction(action), false)

    fun openConnect(context: Context, code: Int) = pending(context, code, Intent(context, ConnectActivity::class.java), true)

    fun fastPopup(context: Context, code: Int) = pending(context, code, Intent(context, FastPopupActivity::class.java), true)

    fun checkIn(context: Context, part: String, sleep: String?, code: Int) = pending(
        context, code,
        Intent(context, CheckInPopupActivity::class.java).putExtra(CheckInPopupActivity.PART, part).apply { if (sleep != null) putExtra(CheckInPopupActivity.SLEEP, sleep) },
        true,
    )

    fun sleepPopup(context: Context, code: Int) = pending(context, code, Intent(context, SleepPopupActivity::class.java), true)

    fun drinkPopup(context: Context, code: Int) = pending(context, code, Intent(context, DrinkPopupActivity::class.java), true)

    fun suppPopup(context: Context, code: Int) = pending(context, code, Intent(context, SuppPopupActivity::class.java), true)

    private fun fastViews(c: Context, st: State, connected: Boolean, layout: Int = R.layout.widget_ring): RemoteViews {
        val v = RemoteViews(c.packageName, layout)
        if (!connected || st.needsSignIn) return setUp(c, v, if (connected) "Tap to sign in" else "Tap to set up", 11)
        val now = Time.nowSerial()
        if (st.fasting) {
            val h = st.fastHours(now)
            v.setImageViewBitmap(R.id.ring, ring(c, h / st.fastTarget, color(c, R.color.fast), color(c, R.color.fast_soft), "${h.toInt()} h", "of ${trim(st.fastTarget)} h"))
            v.setViewVisibility(R.id.timer, View.VISIBLE)
            v.setChronometer(R.id.timer, SystemClock.elapsedRealtime() - (System.currentTimeMillis() - Time.toMillis(st.fastStart!!)), "Fasting %s", true)
            v.setTextViewText(R.id.button, "End fast")
            v.setOnClickPendingIntent(R.id.button, fastPopup(c, 12))
        } else {
            val last = if (st.lastStart != null && st.lastEnd != null) (st.lastEnd - st.lastStart) * 24 else null
            val since = (st.eatSince ?: st.lastEnd)?.let { (now - it) * 24 }
            v.setImageViewBitmap(R.id.ring, ring(c, if (last != null && last >= st.fastTarget) 1.0 else (last ?: 0.0) / st.fastTarget, color(c, R.color.fast), color(c, R.color.fast_soft), "Eating", last?.let { "last ${Time.hoursMinutes(it).replace(" m", "")}" } ?: ""))
            v.setViewVisibility(R.id.timer, View.GONE)
            v.setViewVisibility(R.id.note, if (since != null) View.VISIBLE else View.GONE)
            if (since != null) v.setTextViewText(R.id.note, st.shortHours?.let { "Short ${Time.hoursMinutes(it).replace(" m", "")}, ${Time.hoursMinutes(since).replace(" m", "")} ago" }
                ?: "${Time.hoursMinutes(since).replace(" m", "")} since fast")
            v.setTextViewText(R.id.button, "Start fast")
            v.setOnClickPendingIntent(R.id.button, action(c, ActionReceiver.START_FAST, 13))
        }
        v.setInt(R.id.button, "setBackgroundResource", R.drawable.btn_fast)
        v.setTextColor(R.id.button, color(c, R.color.widget_bg))
        v.setOnClickPendingIntent(R.id.ring, fastPopup(c, 14))
        return v
    }

    private fun waterViews(c: Context, st: State, connected: Boolean, layout: Int = R.layout.widget_ring): RemoteViews {
        val v = RemoteViews(c.packageName, layout)
        if (!connected || st.needsSignIn) return setUp(c, v, if (connected) "Tap to sign in" else "Tap to set up", 21)
        val today = Time.isoDate(java.time.LocalDate.now())
        val ml = if (st.day == today) st.drinksMl else 0
        val now = java.time.LocalTime.now()
        val pace = Drinks.paceShare(now.hour * 60 + now.minute)
        val seq = if (st.day == today) st.drinkSeq else emptyList()
        val parts = if (st.day == today) st.drinkParts else emptyMap()
        // Coloured sections in the order you drank them (water, coffee, tea, other);
        // older saved state falls back to totals per kind, then all water.
        val segs = if (seq.sumOf { it.second } == ml && ml > 0) seq.map { (g, m) -> m.toDouble() / st.goalMl to color(c, groupColor(g)) }
        else if (parts.values.sum() == ml && ml > 0) Drinks.RING_ORDER.mapNotNull { g ->
            parts[g]?.takeIf { it > 0 }?.let { it.toDouble() / st.goalMl to color(c, groupColor(g)) }
        } else listOf(ml.toDouble() / st.goalMl to color(c, R.color.water))
        v.setImageViewBitmap(R.id.ring, ring(c, segs, color(c, R.color.water_soft), litres(ml), "of ${litres(st.goalMl)}", pace))
        v.setViewVisibility(R.id.timer, View.GONE)
        v.setViewVisibility(R.id.note, View.GONE)
        v.setTextViewText(R.id.button, "+ Water ${st.waterMl}")
        v.setInt(R.id.button, "setBackgroundResource", R.drawable.btn_water)
        v.setTextColor(R.id.button, color(c, R.color.water))
        v.setOnClickPendingIntent(R.id.button, action(c, ActionReceiver.ADD_WATER, 22))
        v.setOnClickPendingIntent(R.id.ring, drinkPopup(c, 23))
        return v
    }

    private fun sleepViews(c: Context, st: State, connected: Boolean): RemoteViews {
        val v = RemoteViews(c.packageName, R.layout.widget_ring)
        if (!connected || st.needsSignIn) return setUp(c, v, if (connected) "Tap to sign in" else "Tap to set up", 41)
        val now = Time.nowSerial()
        val fg = color(c, R.color.sleep)
        val bg = color(c, R.color.sleep_soft)
        val bed = st.bedOpen
        if (bed != null) {
            val from = st.lightsOpen ?: bed
            val h = (now - from) * 24
            v.setImageViewBitmap(R.id.ring, ring(c, h / st.sleepGoal, fg, bg, Time.hoursMinutes(h).replace(" m", ""), if (st.lightsOpen != null) "lights out ${Time.hm(Time.fromSerial(st.lightsOpen))}" else "in bed ${Time.hm(Time.fromSerial(bed))}"))
            v.setViewVisibility(R.id.timer, View.GONE)
            v.setViewVisibility(R.id.note, View.GONE)
        } else {
            val last = if (st.lastBed != null && st.lastUp != null) Sleep.hours(st.lastBed, st.lastLights, st.lastUp) else null
            v.setImageViewBitmap(R.id.ring, ring(c, (last ?: 0.0) / st.sleepGoal, fg, bg, last?.let { Time.hoursMinutes(it).replace(" m", "") } ?: "Sleep", if (last != null) "last night" else "goal ${trim(st.sleepGoal)} h"))
            v.setViewVisibility(R.id.timer, View.GONE)
            v.setViewVisibility(R.id.note, if (st.lastUp != null) View.VISIBLE else View.GONE)
            if (st.lastUp != null) v.setTextViewText(R.id.note, "Up at ${Time.hm(Time.fromSerial(st.lastUp))}")
        }
        val (label, act) = when (Sleep.next(st, now)) {
            Sleep.Next.BED -> "Going to bed" to ActionReceiver.GO_TO_BED
            Sleep.Next.LIGHTS -> "Lights out" to ActionReceiver.LIGHTS_OUT
            Sleep.Next.UP -> "I'm up" to ActionReceiver.GET_UP
        }
        v.setTextViewText(R.id.button, label)
        v.setInt(R.id.button, "setBackgroundResource", R.drawable.btn_sleep)
        v.setTextColor(R.id.button, color(c, R.color.widget_bg))
        // I'm up and Going to bed save straight away and open the morning or evening check-in.
        v.setOnClickPendingIntent(R.id.button, when (act) {
            ActionReceiver.GET_UP -> checkIn(c, "morning", "up", 44)
            ActionReceiver.GO_TO_BED -> checkIn(c, "evening", "bed", 45)
            else -> action(c, act, 42)
        })
        v.setOnClickPendingIntent(R.id.ring, sleepPopup(c, 43))
        return v
    }

    private fun pairViews(c: Context, st: State, connected: Boolean): RemoteViews {
        val v = RemoteViews(c.packageName, R.layout.widget_pair)
        v.removeAllViews(R.id.left)
        v.removeAllViews(R.id.right)
        v.addView(R.id.left, fastViews(c, st, connected))
        v.addView(R.id.right, waterViews(c, st, connected))
        return v
    }

    private fun todayViews(c: Context, st: State, store: Store): RemoteViews {
        val v = RemoteViews(c.packageName, R.layout.widget_today)
        v.removeAllViews(R.id.left)
        v.removeAllViews(R.id.right)
        v.addView(R.id.left, fastViews(c, st, store.connected, R.layout.widget_ring_side))
        v.addView(R.id.right, waterViews(c, st, store.connected, R.layout.widget_ring_side))
        val at = java.time.LocalDateTime.now()
        val off = !store.connected || st.needsSignIn

        fun line(title: Int, detail: Int, button: Int, row: Int, t: String, d: String, label: String?, open: PendingIntent?, act: PendingIntent?) {
            v.setTextViewText(title, t)
            v.setTextViewText(detail, d)
            v.setViewVisibility(detail, if (d.isEmpty()) View.GONE else View.VISIBLE)
            v.setViewVisibility(button, if (label == null) View.GONE else View.VISIBLE)
            if (label != null) v.setTextViewText(button, label)
            if (act != null) v.setOnClickPendingIntent(button, act)
            // Always set: a redraw keeps the tap from before otherwise.
            v.setOnClickPendingIntent(row, if (off) openConnect(c, 50) else open ?: pending(c, 58, Intent(c, DashboardActivity::class.java), true))
        }

        // Supplements: the first time of day with something left. Yesterday's list is never shown as today's.
        val due = if (st.suppDay == Time.isoDate(at.toLocalDate())) st.suppDue else emptyList()
        val now = Today.supps(due, at.hour)
        val supp = { t: String, d: String, label: String?, act: PendingIntent? ->
            line(R.id.supp_title, R.id.supp_detail, R.id.supp_button, R.id.supp_row, t, d, label, suppPopup(c, 51), act)
        }
        when {
            off -> supp("Supplements", "", null, null)
            now != null && now.ready -> supp(
                "${Supps.label(now.slot)} supplements · ${now.left.size} due", Today.names(now.left), if (now.left.size == 1) "Take" else "Take all",
                pending(c, 52, Intent(c, ActionReceiver::class.java).setAction(ActionReceiver.TAKE_SUPPS).putExtra(ActionReceiver.SLOT, now.slot), false),
            )
            now != null -> supp("Next: ${Supps.label(now.slot).lowercase()} supplements", "from ${"%02d".format(Supps.fromHour(now.slot))}:00 · ${Today.names(now.left)}", null, null)
            due.isNotEmpty() -> supp("Supplements", "All ${due.size} taken today", null, null)
            else -> supp("Supplements", "Nothing due", null, null)
        }

        // The other line follows the day: in bed, the next check-in, then going to bed.
        val next = { t: String, d: String, label: String?, open: PendingIntent?, act: PendingIntent? ->
            line(R.id.next_title, R.id.next_detail, R.id.next_button, R.id.next_row, t, d, label, open, act)
        }
        val part = Today.checkIn(store.settings, st, at)
        when {
            off -> next("Check-in", "", null, null, null)
            st.bedOpen != null -> {
                val lights = Sleep.next(st, Time.nowSerial()) == Sleep.Next.LIGHTS
                next(
                    "In bed since ${Time.hm(Time.fromSerial(st.bedOpen))}", st.lightsOpen?.let { "lights out ${Time.hm(Time.fromSerial(it))}" } ?: "",
                    if (lights) "Lights out" else "I'm up", sleepPopup(c, 53),
                    if (lights) action(c, ActionReceiver.LIGHTS_OUT, 54) else checkIn(c, "morning", "up", 55),
                )
            }
            part != null -> checkIn(c, part, null, 56).let { next("${CheckIns.label(part)} check-in", "Not done yet", "Check in", it, it) }
            Today.bedtime(st, at) -> next("Bedtime", "Check-ins done", "Going to bed", sleepPopup(c, 53), checkIn(c, "evening", "bed", 57))
            else -> next("Check-ins", "Nothing to answer now", null, null, null)
        }
        return v
    }

    private fun setUp(c: Context, v: RemoteViews, text: String, code: Int): RemoteViews {
        v.setImageViewBitmap(R.id.ring, ring(c, 0.0, color(c, R.color.widget_muted), color(c, R.color.fast_soft), "Health", ""))
        v.setViewVisibility(R.id.timer, View.GONE)
        v.setViewVisibility(R.id.note, View.GONE)
        v.setTextViewText(R.id.button, text)
        v.setInt(R.id.button, "setBackgroundResource", R.drawable.btn_fast)
        v.setOnClickPendingIntent(R.id.button, openConnect(c, code))
        v.setOnClickPendingIntent(R.id.ring, openConnect(c, code + 100))
        return v
    }

    fun litres(ml: Int): String = if (ml % 1000 == 0) "${ml / 1000} L" else "%.1f L".format(ml / 1000.0)

    private fun trim(d: Double) = if (d % 1.0 == 0.0) d.toInt().toString() else "%.1f".format(d)

    private fun groupColor(g: String) = when (g) {
        "coffee" -> R.color.coffee
        "tea" -> R.color.tea
        "other" -> R.color.other_drink
        else -> R.color.water
    }

    fun ring(c: Context, share: Double, fg: Int, bg: Int, big: String, small: String, mark: Double? = null): Bitmap =
        ring(c, listOf(share to fg), bg, big, small, mark)

    /** A progress ring (in coloured sections) with two lines of text, drawn as a bitmap (widgets can't draw arcs). */
    fun ring(c: Context, segments: List<Pair<Double, Int>>, bg: Int, big: String, small: String, mark: Double? = null): Bitmap {
        val size = 240
        val b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val cv = Canvas(b)
        val stroke = 26f
        val r = RectF(stroke, stroke, size - stroke, size - stroke)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; strokeCap = Paint.Cap.ROUND }
        p.color = bg
        cv.drawArc(r, 0f, 360f, false, p)
        // Butt ends between sections so the colours meet cleanly; round only at the very start and end.
        var at = 0.0
        val total = segments.sumOf { it.first }.coerceAtMost(1.0)
        if (total > 0) {
            p.color = segments.first().second
            cv.drawArc(r, -90f, 0.1f, false, p) // round start cap
            for ((share, colour) in segments) {
                val s = share.coerceAtMost(1.0 - at)
                if (s <= 0) break
                p.color = colour
                p.strokeCap = Paint.Cap.BUTT
                cv.drawArc(r, (-90 + 360 * at).toFloat(), (360 * s).toFloat(), false, p)
                at += s
            }
            p.strokeCap = Paint.Cap.ROUND
            cv.drawArc(r, (-90 + 360 * at).toFloat() - 0.1f, 0.1f, false, p) // round end cap
        }
        if (mark != null) {
            val a = Math.toRadians(-90 + 360 * mark.coerceIn(0.0, 1.0))
            val cx = size / 2f
            val ro = size / 2f - 4
            val ri = size / 2f - stroke * 2 + 4
            val mp = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = color(c, R.color.widget_fg); strokeWidth = 5f; alpha = 150 }
            cv.drawLine(cx + (ri * Math.cos(a)).toFloat(), cx + (ri * Math.sin(a)).toFloat(), cx + (ro * Math.cos(a)).toFloat(), cx + (ro * Math.sin(a)).toFloat(), mp)
        }
        val t = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = color(c, R.color.widget_fg); textAlign = Paint.Align.CENTER; typeface = Typeface.DEFAULT_BOLD; textSize = 46f }
        cv.drawText(big, size / 2f, size / 2f + (if (small.isEmpty()) 16f else 6f), t)
        if (small.isNotEmpty()) {
            t.typeface = Typeface.DEFAULT
            t.textSize = 26f
            t.color = color(c, R.color.widget_muted)
            cv.drawText(small, size / 2f, size / 2f + 42f, t)
        }
        return b
    }
}
