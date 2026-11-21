package app.healthdash

import android.app.Activity
import android.app.TimePickerDialog
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat
import java.time.LocalDateTime
import java.time.LocalTime

/** Shared look for the small panels that slide up over the home screen. */
abstract class PopupActivity : Activity() {
    protected lateinit var body: LinearLayout
    protected val store by lazy { Store(this) }

    protected fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    protected fun col(id: Int) = ContextCompat.getColor(this, id)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!store.connected) {
            startActivity(android.content.Intent(this, ConnectActivity::class.java))
            finish()
            return
        }
        body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(18), dp(20), dp(18))
        }
        setContentView(android.widget.ScrollView(this).apply { addView(body) })
        window.setGravity(Gravity.BOTTOM)
        window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT)
        build()
    }

    abstract fun build()

    protected fun title(text: String) = TextView(this).apply {
        this.text = text
        textSize = 20f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(col(R.color.widget_fg))
    }.also { body.addView(it) }

    protected fun note(text: String) = TextView(this).apply {
        this.text = text
        textSize = 13f
        setTextColor(col(R.color.widget_muted))
        setPadding(0, dp(6), 0, dp(2))
    }.also { body.addView(it) }

    protected fun label(text: String) = TextView(this).apply {
        this.text = text.uppercase()
        textSize = 11f
        letterSpacing = 0.06f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(col(R.color.widget_muted))
        setPadding(0, dp(14), 0, dp(6))
    }.also { body.addView(it) }

    private fun pill(on: Boolean, solid: Int? = null) = GradientDrawable().apply {
        cornerRadius = dp(999).toFloat()
        when {
            solid != null -> setColor(solid)
            on -> setColor(col(R.color.chip_fg))
            else -> { setColor(0); setStroke(dp(1), col(R.color.widget_muted)) }
        }
    }

    /** A row of choices; returns a function that reads the chosen index. */
    protected fun <T> chips(options: List<T>, labelOf: (T) -> String, start: Int = 0, onPick: (Int) -> Unit = {}): () -> Int {
        var chosen = start
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val views = options.mapIndexed { i, o ->
            TextView(this).apply {
                text = labelOf(o)
                textSize = 14f
                setPadding(dp(14), dp(8), dp(14), dp(8))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(6) }
            }.also { row.addView(it) }
        }
        fun paint() = views.forEachIndexed { i, v ->
            v.background = pill(i == chosen)
            v.setTextColor(if (i == chosen) col(R.color.widget_bg) else col(R.color.widget_fg))
        }
        views.forEachIndexed { i, v -> v.setOnClickListener { chosen = i; paint(); onPick(i) } }
        paint()
        body.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(row) })
        return { chosen }
    }

    protected fun buttons(primary: String, onPrimary: () -> Unit) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            setPadding(0, dp(18), 0, 0)
        }
        fun btn(text: String, solid: Boolean, click: () -> Unit) = TextView(this).apply {
            this.text = text
            textSize = 15f
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(20), dp(10), dp(20), dp(10))
            background = if (solid) pill(true, col(R.color.good)) else null
            setTextColor(if (solid) col(R.color.widget_bg) else col(R.color.chip_fg))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) }
            setOnClickListener { click() }
        }
        row.addView(btn("Cancel", false) { finish() })
        row.addView(btn(primary, true) { onPrimary() })
        body.addView(row)
    }

    /** "Now / 15 min ago / ..." plus "Pick time"; returns the chosen moment. */
    protected fun whenChips(): () -> LocalDateTime {
        var picked: LocalDateTime? = null
        val offsets = listOf(0L, 15L, 30L, 60L, -1L)
        val read = chips(offsets, { if (it == 0L) "Now" else if (it < 0) "Pick time" else if (it == 60L) "1 h ago" else "$it min ago" }) { i ->
            if (offsets[i] < 0) {
                val now = LocalTime.now()
                TimePickerDialog(this, { _, h, m ->
                    var t = LocalDateTime.now().withHour(h).withMinute(m).withSecond(0).withNano(0)
                    if (t.isAfter(LocalDateTime.now())) t = t.minusDays(1)
                    picked = t
                    Toast.makeText(this, "Time set to ${Time.hm(t)}", Toast.LENGTH_SHORT).show()
                }, now.hour, now.minute, true).show()
            }
        }
        return {
            val o = offsets[read()]
            if (o < 0) picked ?: LocalDateTime.now() else LocalDateTime.now().minusMinutes(o).withSecond(0).withNano(0)
        }
    }

    protected fun done(message: String) {
        Widgets.update(this)
        Sync.soon(this)
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
        finish()
    }
}

/** Add any drink: kind, size and when. The buttons from Settings sit on top for one tap. */
class DrinkPopupActivity : PopupActivity() {
    override fun build() {
        val rules = Drinks.Rules(store.settings)
        title("Add a drink")
        val st = store.state
        val today = Time.isoDate(java.time.LocalDate.now())
        note("${Widgets.litres(if (st.day == today) st.drinksMl else 0)} of ${Widgets.litres(st.goalMl)} so far today")

        label("One tap")
        chips(rules.buttons, { "${it.name} ${it.ml}" }, start = -1) { i ->
            val b = rules.buttons[i]
            Repo(this).addDrink(b.name, b.ml)
            done("${b.name} ${b.ml} ml saved")
        }

        label("Or choose")
        val kinds = Drinks.KINDS
        val info = TextView(this)
        val sizes = listOf(200, 250, 300, 330, 500, 750)
        var kind = 0
        var size = 2
        val custom = EditText(this).apply {
            hint = "Other amount (ml)"
            inputType = InputType.TYPE_CLASS_NUMBER
            textSize = 14f
            setTextColor(col(R.color.widget_fg))
        }
        fun ml() = custom.text.toString().toIntOrNull()?.takeIf { it in 1..5000 } ?: sizes[size]
        fun refresh() {
            val name = kinds[kind].name
            val m = ml()
            val caf = Drinks.caffeine(name, m, rules)
            val alc = Drinks.stdDrinks(name, m, rules)
            info.text = "Counts as ${Drinks.balance(name, m)} ml of water" + (if (caf > 0) " · caffeine about $caf mg" else "") + (if (alc > 0) " · $alc standard drinks" else "")
        }
        chips(kinds, { it.name }) { kind = it; refresh() }
        chips(sizes, { "$it ml" }, start = 2) { size = it; custom.setText(""); refresh() }
        body.addView(custom)
        custom.setOnFocusChangeListener { _, _ -> refresh() }
        label("When")
        val whenAt = whenChips()
        info.textSize = 13f
        info.setTextColor(col(R.color.widget_muted))
        info.setPadding(0, dp(10), 0, 0)
        body.addView(info)
        refresh()
        buttons("Save") {
            val name = kinds[kind].name
            val m = ml()
            Repo(this).addDrink(name, m, whenAt())
            done("$name $m ml saved")
        }
    }
}

/** Start or end a fast, now or a little earlier; when ending, what broke it. */
class FastPopupActivity : PopupActivity() {
    override fun build() {
        val st = store.state
        if (st.fasting) {
            val startSerial = st.fastStart!!
            val start = Time.fromSerial(startSerial)
            title("End fast")
            note("Fasting ${Time.hoursMinutes(st.fastHours())} since ${Time.hm(start)} · target ${st.fastTarget.toInt()} h")
            label("Ended")
            val whenAt = whenChips()
            label("Broke with")
            val breakers = listOf("Food", "Coffee or tea with milk or cream", "Other drink")
            val broke = chips(breakers, { it })
            note("Black coffee and tea don't end a fast.")
            buttons("End fast") {
                val at = whenAt()
                Repo(this).endFast(at, breakers[broke()])
                val hours = (Time.toSerial(at) - startSerial) * 24
                done("Fast ended: ${Time.hoursMinutes(hours)}")
            }
        } else {
            title("Start fast")
            val goal = store.settings["fast_goal_hours"]?.toDoubleOrNull() ?: 18.0
            note("Your goal is ${if (goal % 1.0 == 0.0) goal.toInt() else goal} h. Start from your last bite.")
            label("Last bite")
            val whenAt = whenChips()
            buttons("Start fast") {
                Repo(this).startFast(whenAt())
                done("Fast started")
            }
        }
    }
}

/** Going to bed, lights out or I'm up, now or a little earlier. */
class SleepPopupActivity : PopupActivity() {
    override fun build() {
        val st = store.state
        val repo = Repo(this)
        val bed = st.bedOpen
        if (bed == null) {
            title("Going to bed")
            val last = if (st.lastBed != null && st.lastUp != null) Sleep.hours(st.lastBed, st.lastLights, st.lastUp) else null
            note(if (last != null) "Last night ${Time.hoursMinutes(last)}. Goal ${st.sleepGoal} h." else "Your sleep goal is ${st.sleepGoal} h.")
            label("When")
            val whenAt = whenChips()
            label("Or")
            val also = chips(listOf("Just going to bed", "Bed and lights out"), { it })
            buttons("Save") {
                val at = whenAt()
                if (also() == 1) repo.lightsOut(at) else repo.goToBed(at)
                done(if (also() == 1) "Bed and lights out saved" else "Going to bed saved")
            }
        } else {
            val since = Time.fromSerial(bed)
            title("In bed since ${Time.hm(since)}")
            if (st.lightsOpen != null) note("Lights out at ${Time.hm(Time.fromSerial(st.lightsOpen))}.")
            label("When")
            val whenAt = whenChips()
            label("What")
            val options = if (st.lightsOpen == null) listOf("I'm up", "Lights out") else listOf("I'm up")
            val pick = chips(options, { it })
            buttons("Save") {
                val at = whenAt()
                if (options[pick()] == "Lights out") {
                    repo.lightsOut(at)
                    done("Lights out saved")
                } else {
                    repo.getUp(at)
                    done("Wake-up saved")
                }
            }
        }
    }
}

/**
 * The morning or evening check-in, opened by I'm up or Going to bed on the
 * sleep widget (which saves that tap straight away). Each question is a row of
 * numbers; only answered ones are saved. Tags and the note stay in the dashboard.
 */
class CheckInPopupActivity : PopupActivity() {
    companion object {
        const val PART = "part"
        /** "up" or "bed": the sleep tap to save first. */
        const val SLEEP = "sleep"
    }

    override fun build() {
        val repo = Repo(this)
        val part = intent.getStringExtra(PART) ?: "morning"
        var saved: String? = null
        // Save the sleep tap once (not again if the screen is rotated).
        if (intent.getBooleanExtra("handled", false).not()) {
            intent.putExtra("handled", true)
            when (intent.getStringExtra(SLEEP)) {
                "up" -> { repo.getUp(); saved = "Wake-up saved ${Time.hm(java.time.LocalDateTime.now())}" }
                "bed" -> { if (store.state.bedOpen == null) repo.goToBed(); saved = "Going to bed saved ${Time.hm(java.time.LocalDateTime.now())}" }
            }
            if (saved != null) {
                Widgets.update(this)
                Sync.soon(this)
            }
        }
        val st = store.state
        val day = Time.isoDate(CheckIns.dayFor(java.time.LocalDateTime.now()))
        val items = CheckIns.itemsFor(CheckIns.items(store.settings["checkin_items"]), CheckIns.parseWhen(store.settings["checkin_when"]), part)
        if (items.isEmpty() || (st.checkDay == day && part in st.checkDone)) {
            if (saved != null) Toast.makeText(this, saved + if (items.isNotEmpty()) ". Check-in already done." else "", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        title(if (part == "morning") "Morning check-in" else if (part == "midday") "Midday check-in" else "Evening check-in")
        if (saved != null) note("$saved. Answer what you like and skip the rest.")
        val picks = items.map { item ->
            label(item.label.replace(" (Bristol)", " (Bristol 1 to 7)"))
            val skip = item.skip
            val values = (if (skip != null) listOf(0) else emptyList()) + (item.min..item.max).toList()
            val read = chips(values, { v -> if (v == 0 && skip != null) skip else v.toString() }, start = -1)
            note("${item.min} ${item.low} · ${item.max} ${item.high}")
            Triple(item, values, read)
        }
        buttons("Save") {
            val answers = picks.mapNotNull { (item, values, read) -> read().takeIf { i -> i >= 0 }?.let { i -> CheckIns.header(item, part) to values[i] } }.toMap()
            if (answers.isEmpty()) {
                finish()
                return@buttons
            }
            repo.checkIn(part, answers)
            done("Check-in saved (${answers.size} of ${items.size})")
        }
    }
}
