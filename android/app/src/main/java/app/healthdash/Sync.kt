package app.healthdash

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Sends queued taps and re-reads the sheet: right after a tap, and every 15 minutes. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val store = Store(applicationContext)
        if (!store.connected) return Result.success()
        return try {
            Repo(applicationContext).sync()
            Widgets.update(applicationContext)
            Result.success()
        } catch (e: Google.NeedsSignIn) {
            store.state = store.state.copy(needsSignIn = true)
            Widgets.update(applicationContext)
            Result.success()
        } catch (e: Sheets.HttpError) {
            if (e.code in 500..599 || e.code == 429) Result.retry() else Result.failure()
        } catch (e: java.io.IOException) {
            Result.retry()
        }
    }
}

object Sync {
    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Right away (or as soon as there's a connection). */
    fun soon(context: Context) {
        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(online)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("sync-now", ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    fun schedule(context: Context) {
        val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(online).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("sync-every-15", ExistingPeriodicWorkPolicy.KEEP, req)
    }
}
