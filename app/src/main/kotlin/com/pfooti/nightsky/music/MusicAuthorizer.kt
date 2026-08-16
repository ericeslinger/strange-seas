package com.pfooti.nightsky.music

import android.app.Activity
import android.content.Intent

/**
 * A music source that needs the listener to grant permission, once, through a screen of its own.
 *
 * Kept separate from [MusicController] because it is a *setup* concern, not a playback one — and
 * because it is inherently interactive, which a session running with the screen off can never be.
 *
 * The flow is deliberately expressed as an Intent the caller launches, rather than something this
 * object does for you. That is the whole point: Spotify's App Remote tries to raise its own consent
 * dialog from its own process, and Android's background-activity-launch rules block it dead
 * (`BAL_BLOCK`, with no callback ever arriving, so the UI simply hangs). Launching the same screen
 * from *our* Activity is allowed, so ownership of the launch has to sit with the caller.
 */
interface MusicAuthorizer {

    /** An Intent to launch with `startActivityForResult`. Must be launched from an Activity. */
    fun loginIntent(activity: Activity): Intent

    /** Interprets what came back. Failure carries a message worth showing someone. */
    fun readResult(resultCode: Int, data: Intent?): Result<Unit>
}
