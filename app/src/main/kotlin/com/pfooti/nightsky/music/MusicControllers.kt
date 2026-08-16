package com.pfooti.nightsky.music

import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import com.pfooti.nightsky.BuildConfig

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
    private const val SPOTIFY_CONTROLLER = "com.pfooti.nightsky.music.SpotifyMusicController"
    private const val SPOTIFY_AUTHORIZER = "com.pfooti.nightsky.music.SpotifyAuthorizer"

    /**
     * @param context handed straight to the controller. Pass an **Activity** when the connection
     * may need to authorise: App Remote's `showAuthView` launches a dialog, and with an application
     * context it has no Activity to launch from, so instead of showing the consent screen it fails
     * with "Explicit user authorization is required". Pass the application context for a session,
     * which runs with no Activity alive and must not retain one.
     */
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
                .newInstance(context) as MusicController
        }.getOrElse { error ->
            Log.w(TAG, "Could not construct the Spotify controller", error)
            NoOpMusicController()
        }
    }

    /**
     * The consent flow, or null when there is nothing to authorise against. Loaded reflectively for
     * the same reason as the controller: its class only exists once the App Remote `.aar` does.
     */
    fun createAuthorizer(context: Context): MusicAuthorizer? {
        if (unavailableReason(context) != null) return null
        return runCatching {
            Class.forName(SPOTIFY_AUTHORIZER).getConstructor().newInstance() as MusicAuthorizer
        }.getOrElse { error ->
            Log.w(TAG, "Could not construct the Spotify authorizer", error)
            null
        }
    }

    /**
     * Why [create] would hand back a no-op, phrased for the settings screen, or null when music
     * control should work. The same three checks as [create] — kept next to them so they cannot
     * drift — because "nothing happened" is a miserable thing to debug from the outside.
     */
    fun unavailableReason(context: Context): String? = when {
        !BuildConfig.SPOTIFY_SDK_PRESENT ->
            "This build has no Spotify SDK in it. Drop the App Remote .aar into app/libs and rebuild."
        BuildConfig.SPOTIFY_CLIENT_ID.isEmpty() ->
            "No Spotify client id — set spotify.clientId in local.properties and rebuild."
        !isSpotifyInstalled(context) ->
            "Spotify isn't installed on this phone."
        else -> null
    }

    fun isSpotifyInstalled(context: Context): Boolean = try {
        context.packageManager.getPackageInfo(SPOTIFY_PACKAGE, 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }
}
