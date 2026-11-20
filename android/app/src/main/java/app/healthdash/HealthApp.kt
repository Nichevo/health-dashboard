package app.healthdash

import android.app.Application

class HealthApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.channels(this)
        Sync.schedule(this)
    }
}
