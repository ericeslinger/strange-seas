package com.pfooti.nightsky.audio

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.util.Log

/**
 * Watches for the listener's audio disappearing, and for the transport buttons on their headphones.
 *
 * The case this exists for: sleep earbuds that power themselves off once they decide you have
 * fallen asleep. Nothing about that looks like a "stop" to the app — without this the session
 * carries on narrating, and with the earbuds gone the audio routes to the phone's own speaker,
 * which is the one place a sleep app must never end up.
 *
 * Two detectors rather than one, because they miss different things. [ACTION_AUDIO_BECOMING_NOISY]
 * is the documented signal and fires for classic A2DP and wired headsets, but it is tied to the
 * *active* route: earbuds that idle out without ever having been the active output can slip past
 * it. The device callback catches those by watching the output list directly.
 */
class PlaybackInterruptions(
    context: Context,
    private val onPauseRequested: (String) -> Unit,
    private val onResumeRequested: () -> Unit,
) {

    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val handler = Handler(Looper.getMainLooper())

    private var started = false

    /**
     * A media session exists purely to receive the earbuds' play/pause button. The app has no
     * queue and no seekable content, so it never advertises anything but play, pause and stop.
     */
    private val mediaSession = MediaSession(appContext, MEDIA_SESSION_TAG).apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() = onResumeRequested()
            override fun onPause() = onPauseRequested("paused from your headphones")
            override fun onStop() = onPauseRequested("stopped from your headphones")
        })
    }

    private val becomingNoisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                onPauseRequested("your headphones disconnected")
            }
        }
    }

    private val deviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) {
            val lostHeadphones = removed.orEmpty().any { it.type in HEADPHONE_TYPES }
            if (lostHeadphones && !anyHeadphonesConnected()) {
                onPauseRequested("your headphones disconnected")
            }
        }
    }

    fun start() {
        if (started) return
        started = true
        appContext.registerReceiver(becomingNoisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        audioManager.registerAudioDeviceCallback(deviceCallback, handler)
        mediaSession.isActive = true
        setPlaying(true)
    }

    /**
     * Keeps the session's advertised state honest. It matters for more than tidiness: a session
     * sitting in [PlaybackState.STATE_NONE] is not a candidate for media buttons at all, so
     * without this the play button would have nothing to wake up.
     */
    fun setPlaying(playing: Boolean) {
        if (!started) return
        val state = if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        mediaSession.setPlaybackState(
            PlaybackState.Builder()
                .setActions(
                    PlaybackState.ACTION_PLAY or
                        PlaybackState.ACTION_PAUSE or
                        PlaybackState.ACTION_PLAY_PAUSE or
                        PlaybackState.ACTION_STOP,
                )
                .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .build(),
        )
    }

    fun release() {
        if (!started) return
        started = false
        runCatching { appContext.unregisterReceiver(becomingNoisy) }
            .onFailure { Log.w(TAG, "Noisy receiver was already gone", it) }
        audioManager.unregisterAudioDeviceCallback(deviceCallback)
        mediaSession.isActive = false
        mediaSession.release()
    }

    /**
     * Whether anything worth narrating to is still attached. Checked before pausing because
     * swapping between two outputs briefly removes one, and that must not read as "gone".
     */
    private fun anyHeadphonesConnected(): Boolean =
        audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in HEADPHONE_TYPES }

    private companion object {
        const val TAG = "PlaybackInterruptions"
        const val MEDIA_SESSION_TAG = "nightsky:narration"

        /** Every output that means "in or on the listener's ears" rather than "across the room". */
        val HEADPHONE_TYPES = setOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            AudioDeviceInfo.TYPE_BLE_HEADSET,
            AudioDeviceInfo.TYPE_BLE_SPEAKER,
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_HEARING_AID,
        )
    }
}
