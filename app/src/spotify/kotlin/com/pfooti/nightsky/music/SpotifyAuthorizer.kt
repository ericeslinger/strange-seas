package com.pfooti.nightsky.music

import android.app.Activity
import android.content.Intent
import com.pfooti.nightsky.BuildConfig
import com.spotify.sdk.android.auth.AuthorizationClient
import com.spotify.sdk.android.auth.AuthorizationRequest
import com.spotify.sdk.android.auth.AuthorizationResponse

/**
 * Runs Spotify's consent flow using the Auth SDK — a different library from App Remote, and the
 * only one that works here.
 *
 * App Remote's `showAuthView(true)` asks the *Spotify app* to put its authorisation Activity on
 * screen. On Android 15+ that is a background activity launch from Spotify's process and the system
 * refuses it outright:
 *
 * ```
 * Background activity launch blocked! ... cmp=com.spotify.music/...AuthorizationActivityInternalProxy
 * START ... (BAL_BLOCK) result code=102
 * ```
 *
 * Worse, App Remote never hears about the refusal, so its connection callback simply never fires
 * and the caller waits forever. The Auth SDK sidesteps all of it by handing back an Intent that
 * *we* launch from our own Activity, which is a foreground launch and therefore allowed.
 *
 * Only compiled when the App Remote `.aar` is present, so [MusicControllers] loads it reflectively
 * for the same reason as [SpotifyMusicController].
 */
class SpotifyAuthorizer : MusicAuthorizer {

    override fun loginIntent(activity: Activity): Intent {
        val request = AuthorizationRequest.Builder(
            BuildConfig.SPOTIFY_CLIENT_ID,
            // TOKEN rather than CODE: we never call the Web API, so there is nothing to exchange a
            // code for. All that matters is that the user granted the app permission at all —
            // App Remote reads that grant from the Spotify app afterwards.
            AuthorizationResponse.Type.TOKEN,
            BuildConfig.SPOTIFY_REDIRECT_URI,
        )
            .setScopes(arrayOf(APP_REMOTE_SCOPE))
            .build()
        return AuthorizationClient.createLoginActivityIntent(activity, request)
    }

    override fun readResult(resultCode: Int, data: Intent?): Result<Unit> {
        val response = AuthorizationClient.getResponse(resultCode, data)
        return when (response.type) {
            AuthorizationResponse.Type.TOKEN -> Result.success(Unit)
            AuthorizationResponse.Type.CANCELLED ->
                Result.failure(IllegalStateException("Authorisation cancelled."))
            AuthorizationResponse.Type.EMPTY ->
                Result.failure(IllegalStateException("Spotify returned nothing. Try again."))
            AuthorizationResponse.Type.ERROR ->
                Result.failure(IllegalStateException(explain(response.error)))
            else ->
                Result.failure(IllegalStateException(response.error ?: "Authorisation failed."))
        }
    }

    /** The dashboard mistakes are the likely ones, so name them rather than echoing a slug. */
    private fun explain(error: String?): String = when {
        error == null -> "Authorisation failed."
        error.contains("INVALID_CLIENT", ignoreCase = true) ->
            "Spotify doesn't recognise this client id."
        error.contains("redirect", ignoreCase = true) ->
            "Redirect URI mismatch. The dashboard must list ${BuildConfig.SPOTIFY_REDIRECT_URI} exactly."
        error.contains("access_denied", ignoreCase = true) ->
            "Permission was declined."
        else -> error
    }

    private companion object {
        /** The one scope App Remote needs in order to drive playback. */
        const val APP_REMOTE_SCOPE = "app-remote-control"
    }
}
