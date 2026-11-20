package app.healthdash

import android.app.Application

class HealthApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.channels(this)
        Reminders.channel(this)
        Sync.schedule(this)
        Reminders.schedule(this)
    }
}
