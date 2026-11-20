package app.healthdash

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast

/** One-tap buttons on widgets and notifications. */
class ActionReceiver : BroadcastReceiver() {
    companion object {
        const val ADD_WATER = "app.healthdash.ADD_WATER"
        const val START_FAST = "app.healthdash.START_FAST"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val store = Store(context)
        if (!store.connected) return
        val repo = Repo(context)
        when (intent.action) {
            ADD_WATER -> {
                val ml = store.state.waterMl
                repo.addDrink("Water", ml)
                context.getSystemService(android.app.NotificationManager::class.java).cancel(Reminders.id(Reminders.WATER))
                Toast.makeText(context, "Water $ml ml saved", Toast.LENGTH_SHORT).show()
            }
            START_FAST -> {
                repo.startFast()
                Toast.makeText(context, "Fast started. Tap the ring to change the time.", Toast.LENGTH_SHORT).show()
            }
            else -> return
        }
        Widgets.update(context)
        Sync.soon(context)
    }
}
