package app.healthdash

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

/**
 * Setup on the phone. The dashboard's Settings page has a "Connect Android
 * app" button that opens healthdash://connect?host=...&sheet=..., so the
 * address and sheet are never typed or built into the app. Once you've made a
 * key to your own database for this phone, that comes along: &id=...&secret=...
 * As long as your sheet leads, Google asks once to let the app use it.
 */
class ConnectActivity : Activity() {
    private val store by lazy { Store(this) }
    private lateinit var status: TextView
    private lateinit var action: TextView
    private val scope = CoroutineScope(Dispatchers.Main)

    companion object { private const val REQ_AUTH = 7 }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val fg = ContextCompat.getColor(this, R.color.widget_fg)
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(48), dp(24), dp(24))
        }
        box.addView(TextView(this).apply { text = "Health widgets"; textSize = 26f; setTypeface(typeface, Typeface.BOLD); setTextColor(fg) })
        status = TextView(this).apply { textSize = 16f; setTextColor(fg); setPadding(0, dp(16), 0, dp(16)) }
        action = TextView(this).apply {
            textSize = 16f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(ContextCompat.getColor(this@ConnectActivity, R.color.widget_bg))
            setBackgroundColor(ContextCompat.getColor(this@ConnectActivity, R.color.brand))
            setPadding(dp(20), dp(12), dp(20), dp(12))
        }
        box.addView(status)
        box.addView(action)
        setContentView(ScrollView(this).apply { addView(box) })
        val link = intent?.data?.let(::linkOf)
        when {
            link == null || !store.connected || link.host == store.host && link.sheet == store.sheetId -> connect(link)
            // Any web page can open this screen, and what you tap goes there from then on.
            link.host != store.host -> say("This phone is connected to ${store.host}.\n\nConnect it to ${link.host} instead?", "Yes, connect it") { connect(link) }
            else -> say("${link.host} has another sheet now than this phone.\n\nUse that one from now on?", "Yes, use it") { connect(link) }
        }
    }

    private class Link(val host: String, val sheet: String, val key: OwnSheet.Key?)

    /** What the dashboard sent along, if it's complete. */
    private fun linkOf(uri: Uri): Link? {
        fun get(name: String, form: String) = uri.getQueryParameter(name)?.trim()?.takeIf { Regex(form).matches(it) }
        val host = get("host", "[A-Za-z0-9.-]+")?.lowercase() ?: return null
        val sheet = get("sheet", "[A-Za-z0-9_-]{20,}") ?: return null
        val id = get("id", "[\\w.-]{8,}")
        val secret = get("secret", "[\\w.-]{8,}")
        return Link(host, sheet, if (id != null && secret != null) OwnSheet.Key(id, secret) else null)
    }

    private fun connect(link: Link?) {
        if (link != null) {
            // A key only goes to the dashboard that it came from.
            if (link.key != null || link.host != store.host) {
                try {
                    store.key = link.key
                } catch (e: Exception) {
                    return say("This phone can't lock the key away: ${e.message}.", "Try again") { connect(link) }
                }
                store.databaseLeads = false
            }
            store.host = link.host
            store.sheetId = link.sheet
            store.mark = ""
        }
        when {
            !store.connected -> say("Open your dashboard in Chrome, go to Settings, and tap \"Connect Android app\". That sends this app your dashboard's address and sheet.")
            store.key != null || store.databaseLeads -> tryKey()
            else -> say("Connected to ${store.host}.\n\nNext, let the app read and write your health sheet with your Google account. Google will ask once.", "Allow Google Sheets") { authorize() }
        }
    }

    private fun say(text: String, label: String? = null, act: () -> Unit = {}) {
        status.text = text
        action.visibility = if (label == null) View.GONE else View.VISIBLE
        action.text = label
        action.setOnClickListener { act() }
    }

    /** Once your own database leads, the app can do without Google. */
    private fun tryKey() {
        say("Connected to ${store.host}.\n\nTrying the key to your own database…")
        scope.launch {
            try {
                withContext(Dispatchers.IO) { Repo(this@ConnectActivity).tryKey() }
                if (store.databaseLeads) finished() else authorize()
            } catch (e: OwnSheet.NotLetIn) {
                val how = "${store.host} doesn't let this phone in.\n\nOpen the dashboard, go to Settings › Your own database › Your phone, and give your phone another key."
                if (store.databaseLeads) say(how, "Open the dashboard") { openDashboard() }
                else say("$how Until then the widgets go by your sheet alone.", "Go on with your sheet") {
                    store.key = null
                    authorize()
                }
            } catch (e: IOException) {
                say("That didn't work: ${e.message}. Check your connection.", "Try again") { tryKey() }
            }
        }
    }

    private fun authorize() {
        scope.launch {
            try {
                when (val r = withContext(Dispatchers.IO) { Google.authorize(this@ConnectActivity) }) {
                    is Google.Result.NeedsYou -> startIntentSenderForResult(r.intent.intentSender, REQ_AUTH, null, 0, 0, 0)
                    is Google.Result.Token -> finished()
                }
            } catch (e: Exception) {
                say("Google sign-in didn't work: ${e.message}. Check your connection.", "Try again") { authorize() }
            }
        }
    }

    @Deprecated("Activity result for the Google consent screen")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_AUTH) {
            if (resultCode == RESULT_OK) finished() else say("Google access wasn't allowed. The widgets need it to read your sheet.", "Allow Google Sheets") { authorize() }
        }
    }

    private fun finished() {
        store.state = store.state.copy(needsSignIn = false)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 8)
        }
        Sync.soon(this)
        Widgets.update(this)
        val where = when {
            store.databaseLeads -> " The widgets use your own database."
            store.key != null -> " What you tap goes into your sheet and into your own database."
            else -> ""
        }
        say(
            "All set.$where\n\nAdd the widgets: long-press your home screen, tap Widgets, find Health, and drag Fast and Water onto the screen.\n\nFor the pull-down tiles: pull down twice, tap the pencil (edit), and drag Fast and + Water up.\n\nReminders: long-press the Health app icon and tap Reminders.",
            "Open the dashboard",
        ) { openDashboard() }
    }

    private fun openDashboard() {
        startActivity(Intent(this, DashboardActivity::class.java))
        finish()
    }
}
