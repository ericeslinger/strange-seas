package com.eslinger.nightsky.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager

/**
 * The mechanism the whole app rests on.
 *
 * Requesting `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` asks the system to quieten whatever else is
 * playing — Spotify, in this case — instead of pausing it. Spotify keeps streaming underneath at a
 * lower volume, we speak over the top, and releasing focus restores it. That is what makes a
 * narration feel like part of the music rather than an interruption.
 *
 * Usage is strictly paired: every successful [request] needs a matching [abandon], including on
 * failure paths, or the music bed stays ducked for the rest of the night.
 */
class DuckingAudioFocus(context: Context) {

    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    private var request: AudioFocusRequest? = null

    /** Returns true when the system granted focus and it is safe to start speaking. */
    fun request(onFocusLost: () -> Unit = {}): Boolean {
        if (request != null) return true
        val focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(attributes)
            // A phone call or an alarm outranks us; drop the clip rather than talk over it.
            .setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener { change ->
                if (change == AudioManager.AUDIOFOCUS_LOSS ||
                    change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
                ) {
                    onFocusLost()
                }
            }
            .build()
        val granted = audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (granted) request = focusRequest
        return granted
    }

    fun abandon() {
        request?.let { audioManager.abandonAudioFocusRequest(it) }
        request = null
    }
}
