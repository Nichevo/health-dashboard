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

/** Sends queued taps and reads your data again: right after a tap, and every 15 minutes. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val store = Store(applicationContext)
        if (!store.connected) return Result.success()
        val repo = Repo(applicationContext)
        return try {
            repo.sync()
            Widgets.update(applicationContext)
            compare(repo)
            Result.success()
        } catch (e: Google.NeedsSignIn) {
            needsYou(store)
        } catch (e: OwnSheet.NotLetIn) {
            needsYou(store)
        } catch (e: HttpError) {
            if (e.code in 500..599 || e.code == 429) Result.retry() else Result.failure()
        } catch (e: java.io.IOException) {
            Result.retry()
        }
    }

    /** The widgets say so, and a tap on them opens the setup. */
    private fun needsYou(store: Store): Result {
        store.state = store.state.copy(needsSignIn = true)
        Widgets.update(applicationContext)
        return Result.success()
    }

    /** The widgets are up to date by now, so what goes wrong here can wait for the next time. */
    private suspend fun compare(repo: Repo) {
        try {
            repo.compareIfDue()
        } catch (e: Google.NeedsSignIn) {
        } catch (e: java.io.IOException) {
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
