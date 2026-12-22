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
        const val TAKE_SUPPS = "app.healthdash.TAKE_SUPPS"
        /** Which time of day TAKE_SUPPS ticks. */
        const val SLOT = "slot"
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
            TAKE_SUPPS -> {
                val st = store.state
                val slot = intent.getStringExtra(SLOT) ?: return
                // Only what the widget showed today: a widget left over from yesterday ticks nothing.
                val left = if (st.suppDay == Time.isoDate(java.time.LocalDate.now())) st.suppDue.filter { it.slot == slot && !it.taken } else emptyList()
                if (left.isNotEmpty()) {
                    repo.takeSupps(slot, left.map { it.name })
                    context.getSystemService(android.app.NotificationManager::class.java).cancel(Reminders.id(Reminders.SUPPS))
                    Toast.makeText(context, "${left.size} ticked. To change one, open Supplements in the dashboard.", Toast.LENGTH_LONG).show()
                }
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
