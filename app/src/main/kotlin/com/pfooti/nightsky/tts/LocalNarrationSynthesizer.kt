package com.pfooti.nightsky.tts

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.io.File
import java.util.Locale
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * The phone's own voice, for the N12 listening comparison (frontend/PLAN.md §1) — TEMPORARY.
 *
 * Renders a script through Android's [TextToSpeech] into a file so it can ride the exact same
 * playback path as cloud narration (ExoPlayer, ducking, the session mutex). Deliberately a test
 * rig, not a feature: default engine and voice, no cache (each render overwrites), and the
 * available voice names are logged once so the listening note can name what it heard. Delete
 * with the "generate locally" affordance once the note is written.
 */
class LocalNarrationSynthesizer(private val context: Context) {

    private val lock = Mutex()
    private var engine: TextToSpeech? = null
    private var loggedVoices = false

    /** Synthesises [text] to a WAV file, or fails with why. */
    suspend fun render(scriptId: String, text: String): Result<File> = lock.withLock {
        val tts = engine ?: initEngine().getOrElse { return Result.failure(it) }.also { engine = it }

        if (!loggedVoices) {
            loggedVoices = true
            // The listening note wants names: which voices this device actually offers.
            val voices = runCatching {
                tts.voices.orEmpty().filter { it.locale.language == Locale.ENGLISH.language }
            }.getOrDefault(emptySet())
            Log.i(TAG, "On-device voices: ${voices.joinToString { it.name }}")
            Log.i(TAG, "Default voice: ${runCatching { tts.voice?.name }.getOrNull()}")
        }

        val dir = File(context.cacheDir, "local-tts").apply { mkdirs() }
        val out = File(dir, "$scriptId.wav")
        val done = suspendCancellableCoroutine { continuation ->
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) = Unit
                override fun onDone(utteranceId: String?) {
                    if (continuation.isActive) continuation.resume(true)
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    if (continuation.isActive) continuation.resume(false)
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    if (continuation.isActive) continuation.resume(false)
                }
            })
            val queued = tts.synthesizeToFile(text, Bundle(), out, scriptId)
            if (queued != TextToSpeech.SUCCESS && continuation.isActive) continuation.resume(false)
            continuation.invokeOnCancellation { tts.stop() }
        }
        if (!done) {
            return Result.failure(IllegalStateException("The on-device engine could not render this script."))
        }
        Result.success(out)
    }

    private suspend fun initEngine(): Result<TextToSpeech> =
        suspendCancellableCoroutine { continuation ->
            var tts: TextToSpeech? = null
            tts = TextToSpeech(context) { status ->
                if (!continuation.isActive) return@TextToSpeech
                if (status == TextToSpeech.SUCCESS) {
                    continuation.resume(Result.success(tts!!))
                } else {
                    continuation.resume(
                        Result.failure(IllegalStateException("No on-device speech engine (status $status).")),
                    )
                }
            }
        }

    fun shutdown() {
        engine?.shutdown()
        engine = null
    }

    private companion object {
        const val TAG = "LocalNarration"
    }
}
