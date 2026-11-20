package app.healthdash

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import com.google.androidbrowserhelper.trusted.LauncherActivity

/** The app icon: the dashboard once set up, otherwise the setup screen. */
class DashboardActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val target = if (Store(this).connected) TwaActivity::class.java else ConnectActivity::class.java
        startActivity(Intent(this, target))
        if (Store(this).connected) Sync.soon(this)
        finish()
    }
}

/**
 * Opens your dashboard full-screen in Chrome (a Trusted Web Activity), so it's
 * the same web app with the same sign-in and storage. The address comes from
 * the phone's setup, not from the code.
 */
class TwaActivity : LauncherActivity() {
    companion object {
        /** Optional page to open, e.g. "/#/supplements". */
        const val PATH = "path"
    }

    override fun getLaunchingUrl(): Uri {
        val path = intent?.getStringExtra(PATH)?.takeIf { it.startsWith("/") && !it.startsWith("//") } ?: "/"
        return Uri.parse("https://${Store(this).host}$path")
    }
}
