package com.eslinger.nightsky.music

import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import com.eslinger.nightsky.BuildConfig

/**
 * Chooses a [MusicController] at runtime.
 *
 * The Spotify implementation lives in `app/src/spotify/kotlin/`, a source directory that is only
 * compiled once the App Remote `.aar` has been dropped into `app/libs/` (see `app/libs/README.md`).
 * It is therefore loaded reflectively: `main` cannot name a class that may not exist, and the app
 * must stay installable and runnable on an emulator with no Spotify at all.
 */
object MusicControllers {

    private const val TAG = "MusicControllers"
    private const val SPOTIFY_PACKAGE = "com.spotify.music"
    private const val SPOTIFY_CONTROLLER = "com.eslinger.nightsky.music.SpotifyMusicController"

    fun create(context: Context): MusicController {
        if (!BuildConfig.SPOTIFY_SDK_PRESENT) {
            Log.i(TAG, "Spotify SDK not bundled; narration will play over whatever is already on.")
            return NoOpMusicController()
        }
        if (BuildConfig.SPOTIFY_CLIENT_ID.isEmpty()) {
            Log.w(TAG, "spotify.clientId missing from local.properties; skipping Spotify control.")
            return NoOpMusicController()
        }
        if (!isSpotifyInstalled(context)) {
            Log.i(TAG, "Spotify is not installed on this device.")
            return NoOpMusicController()
        }
        return runCatching {
            Class.forName(SPOTIFY_CONTROLLER)
                .getConstructor(Context::class.java)
                .newInstance(context.applicationContext) as MusicController
        }.getOrElse { error ->
            Log.w(TAG, "Could not construct the Spotify controller", error)
            NoOpMusicController()
        }
    }

    fun isSpotifyInstalled(context: Context): Boolean = try {
        context.packageManager.getPackageInfo(SPOTIFY_PACKAGE, 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }
}
