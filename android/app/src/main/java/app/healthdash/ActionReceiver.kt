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
        const val GO_TO_BED = "app.healthdash.GO_TO_BED"
        const val LIGHTS_OUT = "app.healthdash.LIGHTS_OUT"
        const val GET_UP = "app.healthdash.GET_UP"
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
            GO_TO_BED -> {
                if (store.state.bedOpen == null) repo.goToBed()
                context.getSystemService(android.app.NotificationManager::class.java).cancel(Reminders.id(Reminders.BED))
                Toast.makeText(context, "Going to bed saved. Sleep well.", Toast.LENGTH_SHORT).show()
            }
            LIGHTS_OUT -> {
                repo.lightsOut()
                Toast.makeText(context, "Lights out saved", Toast.LENGTH_SHORT).show()
            }
            GET_UP -> {
                repo.getUp()
                Toast.makeText(context, "Morning! Wake-up saved", Toast.LENGTH_SHORT).show()
            }
            else -> return
        }
        Widgets.update(context)
        Sync.soon(context)
    }
}
