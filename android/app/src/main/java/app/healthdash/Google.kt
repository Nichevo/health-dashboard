package app.healthdash

import android.app.PendingIntent
import android.content.Context
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import kotlinx.coroutines.tasks.await

/**
 * Google access for the widgets, through the phone's own Google account
 * (Google Play services keeps it signed in; no server is involved). Only the
 * Sheets permission is asked for.
 */
object Google {
    const val SHEETS = "https://www.googleapis.com/auth/spreadsheets"

    sealed class Result {
        class Token(val value: String) : Result()
        /** You need to approve on screen: launch this from an activity. */
        class NeedsYou(val intent: PendingIntent) : Result()
    }

    private fun request() = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(SHEETS))).build()

    suspend fun authorize(context: Context): Result {
        val r = Identity.getAuthorizationClient(context).authorize(request()).await()
        val pi = r.pendingIntent
        if (r.hasResolution() && pi != null) return Result.NeedsYou(pi)
        val t = r.accessToken ?: throw IllegalStateException("Google gave no access token")
        return Result.Token(t)
    }

    class NeedsSignIn : Exception("Sign in on the phone")

    /** A token for background work; throws NeedsSignIn if you need to approve on screen. */
    suspend fun token(context: Context): String = when (val r = authorize(context)) {
        is Result.Token -> r.value
        is Result.NeedsYou -> throw NeedsSignIn()
    }

    /** Called when Google rejects a token, so the next call gets a fresh one. */
    suspend fun forget(context: Context, token: String) {
        runCatching {
            com.google.android.gms.auth.GoogleAuthUtil.clearToken(context, token)
        }
    }
}
