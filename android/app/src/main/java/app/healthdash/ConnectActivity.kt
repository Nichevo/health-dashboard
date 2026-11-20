package app.healthdash

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Typeface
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

/**
 * Setup on the phone. The dashboard's Settings page has a "Connect Android
 * app" button that opens healthdash://connect?host=...&sheet=..., so the
 * address and sheet are never typed or built into the app. Then Google asks
 * once to let the app use your sheets.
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
        intent?.data?.let { uri ->
            val host = uri.getQueryParameter("host")?.trim()?.lowercase()
            val sheet = uri.getQueryParameter("sheet")?.trim()
            if (!host.isNullOrBlank() && !sheet.isNullOrBlank() && Regex("^[a-z0-9.-]+$").matches(host) && Regex("^[A-Za-z0-9_-]{20,}$").matches(sheet)) {
                store.host = host
                store.sheetId = sheet
            }
        }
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
        render()
    }

    private fun render() {
        if (!store.connected) {
            status.text = "Open your dashboard in Chrome, go to Settings, and tap \"Connect Android app\". That sends this app your dashboard's address and sheet."
            action.visibility = View.GONE
            return
        }
        status.text = "Connected to ${store.host}.\n\nNext, let the app read and write your health sheet with your Google account. Google will ask once."
        action.visibility = View.VISIBLE
        action.text = "Allow Google Sheets"
        action.setOnClickListener { authorize() }
    }

    private fun authorize() {
        scope.launch {
            try {
                when (val r = withContext(Dispatchers.IO) { Google.authorize(this@ConnectActivity) }) {
                    is Google.Result.NeedsYou -> startIntentSenderForResult(r.intent.intentSender, REQ_AUTH, null, 0, 0, 0)
                    is Google.Result.Token -> finished()
                }
            } catch (e: Exception) {
                status.text = "Google sign-in didn't work: ${e.message}. Check your connection and try again."
            }
        }
    }

    @Deprecated("Activity result for the Google consent screen")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_AUTH) {
            if (resultCode == RESULT_OK) finished() else status.text = "Google access wasn't allowed. Tap the button to try again."
        }
    }

    private fun finished() {
        store.state = store.state.copy(needsSignIn = false)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 8)
        }
        Sync.soon(this)
        Widgets.update(this)
        status.text = "All set.\n\nAdd the widgets: long-press your home screen, tap Widgets, find Health, and drag Fast and Water onto the screen.\n\nFor the pull-down tiles: pull down twice, tap the pencil (edit), and drag Fast and + Water up.\n\nReminders: long-press the Health app icon and tap Reminders."
        action.text = "Open the dashboard"
        action.setOnClickListener {
            startActivity(Intent(this, DashboardActivity::class.java))
            finish()
        }
    }
}
