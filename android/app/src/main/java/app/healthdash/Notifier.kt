package app.healthdash

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import java.time.LocalDateTime

/** The ongoing "Fasting" card at the top of the pull-down, while a fast runs, and a morning run of healthsync that went wrong. */
object Notifier {
    const val CHANNEL_FAST = "fast"
    private const val ID_FAST = 1
    private const val CHANNEL_RUNS = "runs"
    private const val ID_RUNS = 2

    fun channels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_FAST, "Ongoing fast", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows your fast timer while you fast"
            setShowBadge(false)
        })
        nm.createNotificationChannel(NotificationChannel(CHANNEL_RUNS, "Oura and FatSecret", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Tells you when a morning run of healthsync went wrong. Without this it comes by email."
        })
    }

    fun allowed(context: Context) =
        Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun update(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val store = Store(context)
        val st = store.state
        if (!store.connected || !store.ongoingFast || !st.fasting || !allowed(context)) {
            nm.cancel(ID_FAST)
            return
        }
        val start = Time.toMillis(st.fastStart!!)
        val target = "Target ${if (st.fastTarget % 1.0 == 0.0) st.fastTarget.toInt() else st.fastTarget} h"
        // On the lock screen only "Fasting" shows.
        val public = Notification.Builder(context, CHANNEL_FAST)
            .setSmallIcon(R.drawable.ic_fast)
            .setContentTitle("Fasting")
            .build()
        val n = Notification.Builder(context, CHANNEL_FAST)
            .setSmallIcon(R.drawable.ic_fast)
            .setContentTitle("Fasting")
            .setContentText(target)
            .setWhen(start)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(public)
            .setContentIntent(Widgets.fastPopup(context, 31))
            .addAction(Notification.Action.Builder(null, "End fast", Widgets.fastPopup(context, 32)).build())
            .addAction(Notification.Action.Builder(null, "+ Water ${st.waterMl}", Widgets.action(context, ActionReceiver.ADD_WATER, 33)).build())
            .build()
        nm.notify(ID_FAST, n)
    }

    // ---------- healthsync ----------

    /** Whether you'd see it when a run goes wrong. healthsync sends an email when you wouldn't. */
    fun showsRuns(context: Context): Boolean {
        val nm = context.getSystemService(NotificationManager::class.java)
        return nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL_RUNS)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    /** What to do about the last run: tell you, take away what an earlier one said, or nothing (yet). */
    enum class About { TELL, CLEAR, NOTHING }

    fun about(run: Run, told: String?, shows: Boolean, quiet: Boolean) = when {
        run.at == told -> About.NOTHING
        run.how == "ok" -> About.CLEAR
        // Later, when quiet hours are over or notifications are on.
        !shows || quiet -> About.NOTHING
        else -> About.TELL
    }

    /** healthsync's last run, each time the dashboard is asked how things stand. One that went wrong shows once, until a later one went well. */
    fun ran(context: Context, run: Run) {
        val store = Store(context)
        val quiet = Reminders.inQuiet(Reminders.minuteOf(LocalDateTime.now()), Reminders.config(store.settings).quiet)
        val nm = context.getSystemService(NotificationManager::class.java)
        when (about(run, store.runTold, showsRuns(context), quiet)) {
            About.NOTHING -> return
            About.CLEAR -> nm.cancel(ID_RUNS)
            About.TELL -> {
                val text = run.notes.joinToString("\n").ifEmpty { "Open the dashboard to see how it stands." }
                // The lock screen only says that there's something.
                val public = Notification.Builder(context, CHANNEL_RUNS).setSmallIcon(R.drawable.ic_fast).setContentTitle("Health dashboard").build()
                nm.notify(
                    ID_RUNS,
                    Notification.Builder(context, CHANNEL_RUNS)
                        .setSmallIcon(R.drawable.ic_fast)
                        .setContentTitle(if (run.how == "failed") "Oura and FatSecret didn't come in" else "Oura and FatSecret need a look")
                        .setContentText(text.substringBefore('\n'))
                        .setStyle(Notification.BigTextStyle().bigText(text))
                        .setAutoCancel(true)
                        .setVisibility(Notification.VISIBILITY_PRIVATE)
                        .setPublicVersion(public)
                        .setContentIntent(Reminders.open(context, "/#/setup/database", 130))
                        .build(),
                )
            }
        }
        store.runTold = run.at
    }
}
