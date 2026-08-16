package com.pfooti.nightsky.music

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.pfooti.nightsky.BuildConfig
import com.spotify.android.appremote.api.ConnectionParams
import com.spotify.android.appremote.api.Connector
import com.spotify.android.appremote.api.SpotifyAppRemote
import com.spotify.android.appremote.api.error.AuthenticationFailedException
import com.spotify.android.appremote.api.error.CouldNotFindSpotifyApp
import com.spotify.android.appremote.api.error.NotLoggedInException
import com.spotify.android.appremote.api.error.OfflineModeException
import com.spotify.android.appremote.api.error.SpotifyDisconnectedException
import com.spotify.android.appremote.api.error.UnsupportedFeatureVersionException
import com.spotify.android.appremote.api.error.UserNotAuthorizedException
import com.spotify.protocol.types.Repeat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume

/**
 * Drives playback in the installed Spotify app over the App Remote SDK.
 *
 * This file is **only compiled when `app/libs/` contains the App Remote `.aar`** — the SDK is not
 * published to any Maven repository. [MusicControllers] loads it reflectively for that reason; do
 * not reference this class directly from `src/main`.
 *
 * App Remote controls Spotify's own playback rather than streaming audio into this process, which
 * is what keeps the app clear of streaming licensing. The trade-off is that Spotify must be
 * installed and logged in.
 */
class SpotifyMusicController(private val context: Context) : MusicController {

    override val kind: String = "spotify"

    private var remote: SpotifyAppRemote? = null

    override fun isAvailable(): Boolean = MusicControllers.isSpotifyInstalled(context)

    /**
     * Connects, raising Spotify's authorisation screen the first time.
     *
     * **Must run on the main thread.** `SpotifyAppRemote.connect` builds a `Handler` for its IPC
     * channel without a Looper of its own, so calling it from a background dispatcher throws
     * "Can't create handler inside thread … that has not called Looper.prepare()". The night is
     * planned on `Dispatchers.Default`, so without this the connection died before Spotify was
     * ever asked anything — no auth prompt, no music, no obvious reason why.
     */
    override suspend fun connect(): Result<Unit> = withContext(Dispatchers.Main) {
        remote?.let { if (it.isConnected) return@withContext Result.success(Unit) }

        val params = ConnectionParams.Builder(BuildConfig.SPOTIFY_CLIENT_ID)
            .setRedirectUri(BuildConfig.SPOTIFY_REDIRECT_URI)
            .showAuthView(true)
            .build()

        suspendCancellableCoroutine { continuation ->
            SpotifyAppRemote.connect(context, params, object : Connector.ConnectionListener {
                override fun onConnected(appRemote: SpotifyAppRemote) {
                    remote = appRemote
                    if (continuation.isActive) continuation.resume(Result.success(Unit))
                }

                override fun onFailure(error: Throwable) {
                    Log.w(TAG, "Spotify App Remote connection failed", error)
                    if (continuation.isActive) {
                        continuation.resume(Result.failure(IllegalStateException(explain(error), error)))
                    }
                }
            })
        }
    }

    // Every remote call stays on the main thread for the same Handler reason as [connect].
    override suspend fun playLoop(uri: String): Result<Unit> = withContext(Dispatchers.Main) {
        val player = remote?.playerApi
            ?: return@withContext Result.failure(IllegalStateException("not connected"))
        runCatching {
            player.play(uri)
            // Repeat the playlist and keep the running order: a sleep bed should not surprise you.
            player.setRepeat(Repeat.ALL)
            player.setShuffle(false)
            Unit
        }
    }

    override suspend fun pause() = withContext(Dispatchers.Main) {
        runCatching { remote?.playerApi?.pause() }
        Unit
    }

    // `resume()` rather than `play(uri)`: replaying the URI would restart the playlist from its
    // first track every time a cue ends.
    override suspend fun resume() = withContext(Dispatchers.Main) {
        runCatching { remote?.playerApi?.resume() }
        Unit
    }

    override fun disconnect() {
        // Not suspend, so it cannot hop threads by itself — and it is called from a `finally` on
        // an arbitrary dispatcher. Posting keeps the SDK's main-thread rule intact either way.
        val closing = remote ?: return
        remote = null
        Handler(Looper.getMainLooper()).post { SpotifyAppRemote.disconnect(closing) }
    }

    /**
     * Turns the SDK's failures into something a person can act on.
     *
     * Left alone, several of these surface as a raw JSON blob — the unauthorised one reads
     * `{"message":"Explicit user authorization is required to use Spotify…"}` — which tells the
     * reader nothing about what to press next. This is the only file that may name the SDK's
     * exception types, so the translation belongs here.
     */
    private fun explain(error: Throwable): String = when (error) {
        is CouldNotFindSpotifyApp ->
            "Spotify isn't installed on this phone."
        is NotLoggedInException ->
            "Open Spotify and sign in, then try again."
        is UserNotAuthorizedException ->
            "Spotify needs your permission. Tap Authorize Spotify and accept the prompt — if no " +
                "prompt appeared, check this app's package and SHA-1 are registered in the Spotify " +
                "developer dashboard, and that your account is listed under User Management."
        is AuthenticationFailedException ->
            "Spotify rejected these credentials. Check the client id, redirect URI, package name " +
                "and SHA-1 fingerprint in the developer dashboard."
        is OfflineModeException ->
            "Spotify is in offline mode."
        is UnsupportedFeatureVersionException ->
            "This version of the Spotify app is too old to be controlled. Update it."
        is SpotifyDisconnectedException ->
            "Spotify disconnected. Try again."
        else -> error.message ?: error::class.java.simpleName
    }

    private companion object {
        const val TAG = "SpotifyMusicController"
    }
}
