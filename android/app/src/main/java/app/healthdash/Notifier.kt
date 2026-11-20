package app.healthdash

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build

/** The ongoing "Fasting" card at the top of the pull-down, while a fast runs. */
object Notifier {
    const val CHANNEL_FAST = "fast"
    private const val ID_FAST = 1

    fun channels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_FAST, "Ongoing fast", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows your fast timer while you fast"
            setShowBadge(false)
        })
    }

    private fun allowed(context: Context) =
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
}
