package com.eslinger.nightsky.narration

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.coroutines.resume

/**
 * Plays one narration clip and suspends until it finishes.
 *
 * Audio focus is *not* delegated to ExoPlayer: we hold ducking focus ourselves across the whole
 * cue (see [com.eslinger.nightsky.audio.DuckingAudioFocus]) so the music bed stays down for the
 * short gaps around the speech rather than jumping back up between clips.
 */
class NarrationPlayer(private val context: Context) {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null

    /**
     * Plays [file] to completion. Returns false if playback failed — the caller should carry on
     * with the night rather than treating one bad clip as fatal.
     */
    suspend fun play(file: File, volume: Float): Boolean = withContext(Dispatchers.Main) {
        val exo = player ?: createPlayer().also { player = it }
        exo.volume = volume.coerceIn(0f, 1f)
        exo.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)))
        exo.prepare()

        suspendCancellableCoroutine { continuation ->
            val listener = object : Player.Listener {
                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (playbackState == Player.STATE_ENDED && continuation.isActive) {
                        exo.removeListener(this)
                        exo.stop()
                        continuation.resume(true)
                    }
                }

                override fun onPlayerError(error: PlaybackException) {
                    Log.w(TAG, "Failed to play ${file.name}", error)
                    if (continuation.isActive) {
                        exo.removeListener(this)
                        exo.stop()
                        continuation.resume(false)
                    }
                }
            }
            exo.addListener(listener)

            // Cancellation can arrive from any thread; ExoPlayer is main-thread only.
            continuation.invokeOnCancellation {
                mainHandler.post {
                    exo.removeListener(listener)
                    exo.stop()
                }
            }

            exo.play()
        }
    }

    fun release() {
        mainHandler.post {
            player?.release()
            player = null
        }
    }

    private fun createPlayer(): ExoPlayer = ExoPlayer.Builder(context).build().apply {
        setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
                .build(),
            /* handleAudioFocus = */ false,
        )
        playWhenReady = false
    }

    private companion object {
        const val TAG = "NarrationPlayer"
    }
}
