package app.healthdash

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast

/** Pull-down tiles: Fast (shows the timer, opens the fast panel) and + Water. */
object Tiles {
    fun refresh(context: Context) {
        runCatching { TileService.requestListeningState(context, ComponentName(context, FastTileService::class.java)) }
        runCatching { TileService.requestListeningState(context, ComponentName(context, WaterTileService::class.java)) }
    }
}

class FastTileService : TileService() {
    override fun onStartListening() {
        val tile = qsTile ?: return
        val st = Store(this).state
        tile.label = "Fast"
        tile.state = if (st.fasting) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        if (Build.VERSION.SDK_INT >= 29) tile.subtitle = if (st.fasting) Time.hoursMinutes(st.fastHours()).replace(" m", "") else "Eating"
        tile.updateTile()
    }

    override fun onClick() {
        val intent = Intent(this, FastPopupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 41, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}

class WaterTileService : TileService() {
    override fun onStartListening() {
        val tile = qsTile ?: return
        val st = Store(this).state
        val today = Time.isoDate(java.time.LocalDate.now())
        val ml = if (st.day == today) st.drinksMl else 0
        tile.label = "+ Water ${st.waterMl}"
        tile.state = Tile.STATE_INACTIVE
        if (Build.VERSION.SDK_INT >= 29) tile.subtitle = "${Widgets.litres(ml)} of ${Widgets.litres(st.goalMl)}"
        tile.updateTile()
    }

    override fun onClick() {
        val store = Store(this)
        if (!store.connected) return
        val ml = store.state.waterMl
        Repo(this).addDrink("Water", ml)
        Widgets.update(this)
        Sync.soon(this)
        Toast.makeText(this, "Water $ml ml saved", Toast.LENGTH_SHORT).show()
        onStartListening()
    }
}
