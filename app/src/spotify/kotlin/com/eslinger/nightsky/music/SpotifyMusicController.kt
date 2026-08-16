package com.eslinger.nightsky.music

import android.content.Context
import android.util.Log
import com.eslinger.nightsky.BuildConfig
import com.spotify.android.appremote.api.ConnectionParams
import com.spotify.android.appremote.api.Connector
import com.spotify.android.appremote.api.SpotifyAppRemote
import com.spotify.protocol.types.Repeat
import kotlinx.coroutines.suspendCancellableCoroutine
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

    override suspend fun connect(): Result<Unit> {
        remote?.let { if (it.isConnected) return Result.success(Unit) }

        val params = ConnectionParams.Builder(BuildConfig.SPOTIFY_CLIENT_ID)
            .setRedirectUri(BuildConfig.SPOTIFY_REDIRECT_URI)
            .showAuthView(true)
            .build()

        return suspendCancellableCoroutine { continuation ->
            SpotifyAppRemote.connect(context, params, object : Connector.ConnectionListener {
                override fun onConnected(appRemote: SpotifyAppRemote) {
                    remote = appRemote
                    if (continuation.isActive) continuation.resume(Result.success(Unit))
                }

                override fun onFailure(error: Throwable) {
                    Log.w(TAG, "Spotify App Remote connection failed", error)
                    if (continuation.isActive) continuation.resume(Result.failure(error))
                }
            })
        }
    }

    override suspend fun playLoop(uri: String): Result<Unit> {
        val player = remote?.playerApi ?: return Result.failure(IllegalStateException("not connected"))
        return runCatching {
            player.play(uri)
            // Repeat the playlist and keep the running order: a sleep bed should not surprise you.
            player.setRepeat(Repeat.ALL)
            player.setShuffle(false)
            Unit
        }
    }

    override suspend fun pause() {
        runCatching { remote?.playerApi?.pause() }
    }

    override fun disconnect() {
        remote?.let { SpotifyAppRemote.disconnect(it) }
        remote = null
    }

    private companion object {
        const val TAG = "SpotifyMusicController"
    }
}
