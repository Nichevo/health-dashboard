package app.healthdash

import android.Manifest
import android.app.Activity
import android.app.TimePickerDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import androidx.core.content.ContextCompat
import java.time.LocalDate

/**
 * Settings > Reminders: each reminder on or off with its times, quiet hours,
 * pause for today and the ongoing fast timer. Changes save to the sheet's
 * Settings tab, so the dashboard shows the same values.
 */
class RemindersActivity : Activity() {
    private val store by lazy { Store(this) }
    private lateinit var box: LinearLayout

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun col(id: Int) = ContextCompat.getColor(this, id)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!store.connected) {
            startActivity(Intent(this, ConnectActivity::class.java))
            finish()
            return
        }
        box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(24), dp(20), dp(32))
        }
        setContentView(ScrollView(this).apply { setBackgroundColor(col(R.color.widget_bg)); addView(box) })
        render()
    }

    override fun onResume() {
        super.onResume()
        if (::box.isInitialized) render()
    }

    private fun notificationsAllowed() =
        Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        render()
    }

    private fun save(key: String, value: String) {
        store.setSetting(key, value)
        Reminders.schedule(this)
        Sync.soon(this)
        render()
    }

    private fun render() {
        box.removeAllViews()
        text("Reminders", 22f, bold = true)
        text("Each one only goes off when it's still needed. These are kept with your dashboard's settings, so you can change them there too.", 13f, muted = true)

        if (!notificationsAllowed()) {
            button("Allow notifications") { requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 9) }
        }

        val cfg = Reminders.config(store.settings)
        val today = Time.isoDate(LocalDate.now())

        section("Today")
        toggle("Pause for today", "No reminders until tomorrow", store.pausedOn == today) { on ->
            if (on) Reminders.pauseToday(this) else store.pausedOn = null
            Reminders.schedule(this)
            render()
        }

        section("Fasting")
        toggle("Fast target reached", "Once, when your fast reaches its target", cfg.fast) { save(Reminders.KEY_FAST, if (it) "on" else "off") }
        toggle("Ongoing fast timer", "The live timer in the pull-down while you fast", store.ongoingFast) {
            store.ongoingFast = it
            Notifier.update(this)
        }

        section("Supplements")
        timesRow(
            "Supplements due", "Skipped if you've ticked supplements in the 3 hours before",
            Reminders.KEY_SUPPS, cfg.supps, max = 4,
        )

        section("Water")
        timesRow(
            "Behind pace", "Checks at these times; only goes off if you're a glass or more behind",
            Reminders.KEY_WATER, cfg.water, max = 6,
        )

        section("Bedtime")
        timesRow("Bedtime", "A nudge to start winding down", Reminders.KEY_BED, cfg.bed, max = 1)

        section("Quiet hours")
        val q = cfg.quiet.copy(times = if (cfg.quiet.times.size == 2) cfg.quiet.times else listOf(22 * 60, 7 * 60))
        toggle("Quiet hours", "Nothing goes off between these times", q.on) { save(Reminders.KEY_QUIET, q.copy(on = it).format("-")) }
        if (q.on) {
            chipRow(listOf("From ${Reminders.hm(q.times[0])}", "To ${Reminders.hm(q.times[1])}")) { i ->
                pickTime(q.times[i], canRemove = false) { m ->
                    val t = q.times.toMutableList().also { it[i] = m!! }
                    save(Reminders.KEY_QUIET, q.copy(times = t).format("-"))
                }
            }
        }

        text("On the lock screen these only say \"Health reminder\".", 12f, muted = true, top = 20)
        if (store.key != null) text("Your phone also tells you when a morning run of healthsync, for Oura and FatSecret, went wrong. If you turn that off in Android's notification settings, it comes by email.", 12f, muted = true)
    }

    // ---------- pieces ----------

    private fun text(s: String, size: Float, bold: Boolean = false, muted: Boolean = false, top: Int = 6) = TextView(this).apply {
        text = s
        textSize = size
        if (bold) setTypeface(typeface, Typeface.BOLD)
        setTextColor(col(if (muted) R.color.widget_muted else R.color.widget_fg))
        setPadding(0, dp(top), 0, dp(2))
    }.also { box.addView(it) }

    private fun section(s: String) = TextView(this).apply {
        text = s.uppercase()
        textSize = 11f
        letterSpacing = 0.06f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(col(R.color.widget_muted))
        setPadding(0, dp(22), 0, dp(4))
    }.also { box.addView(it) }

    private fun toggle(title: String, note: String, on: Boolean, change: (Boolean) -> Unit) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(4))
        }
        val words = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        words.addView(TextView(this).apply { text = title; textSize = 16f; setTextColor(col(R.color.widget_fg)) })
        words.addView(TextView(this).apply { text = note; textSize = 12f; setTextColor(col(R.color.widget_muted)) })
        row.addView(words)
        @Suppress("DEPRECATION")
        val sw = Switch(this).apply { isChecked = on }
        sw.setOnCheckedChangeListener { _, v -> change(v) }
        row.addView(sw)
        box.addView(row)
    }

    private fun pill(solid: Boolean) = GradientDrawable().apply {
        cornerRadius = dp(999).toFloat()
        if (solid) setColor(col(R.color.chip_bg)) else { setColor(0); setStroke(dp(1), col(R.color.widget_muted)) }
    }

    private fun chipRow(labels: List<String>, click: (Int) -> Unit) {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(4), 0, dp(4)) }
        labels.forEachIndexed { i, l ->
            row.addView(TextView(this).apply {
                text = l
                textSize = 14f
                setTextColor(col(R.color.chip_fg))
                background = pill(!l.startsWith("+"))
                setPadding(dp(14), dp(8), dp(14), dp(8))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(8) }
                setOnClickListener { click(i) }
            })
        }
        box.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(row) })
    }

    /** On/off plus tappable times; tap a time to change or remove it, "+ Add" for another. */
    private fun timesRow(title: String, note: String, key: String, t: Reminders.Times, max: Int) {
        toggle(title, note, t.on) { save(key, t.copy(on = it).format()) }
        if (!t.on) return
        val labels = t.times.map { Reminders.hm(it) } + if (t.times.size < max) listOf("+ Add time") else emptyList()
        chipRow(labels) { i ->
            if (i >= t.times.size) {
                pickTime(t.times.lastOrNull()?.plus(60)?.coerceAtMost(23 * 60) ?: 9 * 60, canRemove = false) { m ->
                    save(key, t.copy(times = (t.times + m!!).distinct().sorted()).format())
                }
            } else {
                pickTime(t.times[i], canRemove = t.times.size > 1) { m ->
                    val list = t.times.toMutableList()
                    if (m == null) list.removeAt(i) else list[i] = m
                    save(key, t.copy(times = list.distinct().sorted()).format())
                }
            }
        }
    }

    /** A clock picker; `done(null)` means Remove. */
    private fun pickTime(start: Int, canRemove: Boolean, done: (Int?) -> Unit) {
        val d = TimePickerDialog(this, { _, h, m -> done(h * 60 + m) }, start / 60, start % 60, true)
        if (canRemove) d.setButton(TimePickerDialog.BUTTON_NEUTRAL, "Remove") { _, _ -> done(null) }
        d.show()
    }

    private fun button(label: String, click: () -> Unit) = TextView(this).apply {
        text = label
        textSize = 15f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(col(R.color.widget_bg))
        background = GradientDrawable().apply { cornerRadius = dp(999).toFloat(); setColor(col(R.color.brand)) }
        setPadding(dp(20), dp(10), dp(20), dp(10))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14) }
        setOnClickListener { click() }
    }.also { box.addView(it) }
}
