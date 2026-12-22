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

/** Lays chips out in rows, starting a new row when the next one doesn't fit. */
class FlowLayout(context: android.content.Context, private val gap: Int) : ViewGroup(context) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val maxW = MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight
        var x = 0
        var y = 0
        var rowH = 0
        for (i in 0 until childCount) {
            val c = getChildAt(i)
            if (c.visibility == View.GONE) continue
            measureChild(c, MeasureSpec.makeMeasureSpec(maxW, MeasureSpec.AT_MOST), MeasureSpec.UNSPECIFIED)
            if (x > 0 && x + c.measuredWidth > maxW) { x = 0; y += rowH + gap; rowH = 0 }
            x += c.measuredWidth + gap
            rowH = maxOf(rowH, c.measuredHeight)
        }
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), y + rowH + paddingTop + paddingBottom)
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val maxW = r - l - paddingLeft - paddingRight
        var x = 0
        var y = 0
        var rowH = 0
        for (i in 0 until childCount) {
            val c = getChildAt(i)
            if (c.visibility == View.GONE) continue
            if (x > 0 && x + c.measuredWidth > maxW) { x = 0; y += rowH + gap; rowH = 0 }
            c.layout(paddingLeft + x, paddingTop + y, paddingLeft + x + c.measuredWidth, paddingTop + y + c.measuredHeight)
            x += c.measuredWidth + gap
            rowH = maxOf(rowH, c.measuredHeight)
        }
    }
}

/**
 * Add a drink: the drinks you've had lately, a box to type any other drink
 * (with suggestions as you type), sizes that suit the drink, and when.
 */
class DrinkPopupActivity : PopupActivity() {
    private fun chip(text: String, on: Boolean, click: () -> Unit) = TextView(this).apply {
        this.text = text
        textSize = 14f
        setPadding(dp(14), dp(8), dp(14), dp(8))
        background = GradientDrawable().apply {
            cornerRadius = dp(999).toFloat()
            if (on) setColor(col(R.color.chip_fg)) else { setColor(0); setStroke(dp(1), col(R.color.widget_muted)) }
        }
        setTextColor(if (on) col(R.color.widget_bg) else col(R.color.widget_fg))
        setOnClickListener { click() }
    }

    override fun build() {
        val rules = Drinks.Rules(store.settings)
        title("Add a drink")
        val st = store.state
        val today = Time.isoDate(java.time.LocalDate.now())
        note("${Widgets.litres(if (st.day == today) st.drinksMl else 0)} of ${Widgets.litres(st.goalMl)} so far today")

        val mine = st.recentDrinks.ifEmpty { listOf("Water", "Coffee", "Tea") }
        var name = mine.first()
        var picked: String? = null // a suggestion picked under the box
        var sizes = Drinks.sizesFor(name)
        var size = sizes.second
        var otherMl = false

        val mineRow = FlowLayout(this, dp(6))
        val typed = EditText(this).apply {
            hint = "Something else… (type a drink)"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            textSize = 14f
            setTextColor(col(R.color.widget_fg))
        }
        val suggestRow = FlowLayout(this, dp(6)).apply { setPadding(0, dp(4), 0, 0) }
        val sizeRow = FlowLayout(this, dp(6))
        val custom = EditText(this).apply {
            hint = "Amount (ml)"
            inputType = InputType.TYPE_CLASS_NUMBER
            textSize = 14f
            setTextColor(col(R.color.widget_fg))
        }
        val info = TextView(this).apply {
            textSize = 13f
            setTextColor(col(R.color.widget_muted))
            setPadding(0, dp(10), 0, 0)
        }

        fun ml(): Int? = if (otherMl) custom.text.toString().toIntOrNull()?.takeIf { it in 1..5000 } else sizes.first.getOrNull(size)?.ml
        fun showInfo() {
            val m = ml()
            info.text = if (m == null) "Type an amount in ml" else {
                val caf = Drinks.caffeine(name, m, rules)
                val alc = Drinks.stdDrinks(name, m, rules)
                "$name $m ml · counts as ${Drinks.balance(name, m)} ml of water" + (if (caf > 0) " · caffeine about $caf mg" else "") + (if (alc > 0) " · $alc standard drinks" else "")
            }
        }

        lateinit var redraw: () -> Unit
        fun choose(n: String, fresh: Boolean = false) {
            if (fresh || Drinks.key(n) != Drinks.key(name)) {
                name = n
                sizes = Drinks.sizesFor(n)
                // Start on your one-tap size for this drink when there is one.
                val tap = rules.buttons.firstOrNull { Drinks.key(it.name) == Drinks.key(n) }?.ml
                size = sizes.first.indexOfFirst { it.ml == tap }.takeIf { it >= 0 } ?: sizes.second
                otherMl = false
            }
            redraw()
        }
        redraw = {
            val text = typed.text.toString().trim()
            mineRow.removeAllViews()
            mine.forEach { n -> mineRow.addView(chip(n, text.isEmpty() && Drinks.key(n) == Drinks.key(name)) { typed.setText(""); picked = null; choose(n) }) }
            suggestRow.removeAllViews()
            suggestRow.visibility = if (text.isEmpty()) View.GONE else View.VISIBLE
            if (text.isNotEmpty()) {
                val list = Drinks.suggest(text, mine)
                list.forEach { n -> suggestRow.addView(chip(n, Drinks.key(picked ?: "") == Drinks.key(n)) { picked = n; choose(n) }) }
                if (list.none { Drinks.key(it) == Drinks.key(text) }) suggestRow.addView(chip("Use \"$text\"", picked == null) { picked = null; choose(text) })
            }
            sizeRow.removeAllViews()
            sizes.first.forEachIndexed { i, sz -> sizeRow.addView(chip(sz.label, !otherMl && i == size) { size = i; otherMl = false; custom.setText(""); redraw() }) }
            sizeRow.addView(chip("Other ml", otherMl) { otherMl = true; redraw(); custom.requestFocus() })
            custom.visibility = if (otherMl) View.VISIBLE else View.GONE
            showInfo()
        }

        label("Your drinks")
        body.addView(mineRow)
        body.addView(typed)
        body.addView(suggestRow)
        typed.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) {
                val text = s.toString().trim()
                picked = null
                if (text.isEmpty()) choose(mine.first()) else {
                    // Follow the best match while typing; "Use ..." keeps your own word.
                    val best = Drinks.suggest(text, mine).firstOrNull { Drinks.key(it).startsWith(Drinks.key(text)) }
                    if (best != null) picked = best
                    choose(best ?: text)
                }
            }
        })
        label("How much")
        body.addView(sizeRow)
        body.addView(custom)
        custom.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) = showInfo()
        })
        label("When")
        val whenAt = whenChips()
        body.addView(info)
        choose(name, fresh = true)
        buttons("Save") {
            val m = ml()
            val n = name.trim().replaceFirstChar { it.uppercase() }
            if (n.isEmpty() || m == null) {
                Toast.makeText(this, "Pick a drink and an amount", Toast.LENGTH_SHORT).show()
                return@buttons
            }
            Repo(this).addDrink(n, m, whenAt())
            done("$n $m ml saved")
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
        title("${CheckIns.label(part)} check-in")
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

/** The supplements due today that aren't ticked yet, by time of day: untick any you're not taking, then save. */
class SuppPopupActivity : PopupActivity() {
    override fun build() {
        val st = store.state
        val due = if (st.suppDay == Time.isoDate(java.time.LocalDate.now())) st.suppDue else emptyList()
        val left = due.filter { !it.taken }
        if (left.isEmpty()) {
            Toast.makeText(this, if (due.isEmpty()) "No supplements due today" else "All ${due.size} supplements taken today", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        title("Supplements due")
        note("Tap one to leave it out. Amounts are your usual ones; change them in the dashboard.")
        val hour = java.time.LocalTime.now().hour
        val picked = mutableSetOf<SuppDue>()
        for ((slot, list) in left.groupBy { it.slot }) {
            val ready = hour >= Supps.fromHour(slot)
            label(Supps.label(slot) + if (ready) "" else " (from ${Supps.fromHour(slot)}:00)")
            if (ready) picked += list
            for (d in list) body.addView(android.widget.CheckBox(this).apply {
                text = if (d.amount.isEmpty()) d.name else "${d.name} · ${d.amount}"
                textSize = 15f
                setTextColor(col(R.color.widget_fg))
                minHeight = dp(44)
                isChecked = d in picked
                setOnCheckedChangeListener { _, on -> if (on) picked += d else picked -= d }
            })
        }
        buttons("Save") {
            if (picked.isEmpty()) {
                finish()
                return@buttons
            }
            val repo = Repo(this)
            for ((slot, list) in picked.groupBy { it.slot }) repo.takeSupps(slot, list.map { it.name })
            getSystemService(android.app.NotificationManager::class.java).cancel(Reminders.id(Reminders.SUPPS))
            done("${picked.size} supplement${if (picked.size == 1) "" else "s"} ticked")
        }
    }
}
