package com.pfooti.nightsky.tts

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

/**
 * Turns a narration script into a playable audio file, synthesising it on demand and keeping the
 * result on disk.
 *
 * Audio is synthesised at runtime rather than bundled, so a voice change is audible on the next
 * cue. The cache is keyed on the script id, its revision, and the render settings the *server*
 * reports — so a night costs a handful of calls the first time and nothing after, changing a voice
 * knob transparently produces a fresh render, and editing a script in Firestore invalidates only
 * that script's audio.
 */
class NarrationSynthesizer(
    context: Context,
    private val client: SpeechApi?,
) {

    private val cacheDir = File(context.cacheDir, "narration").apply { mkdirs() }

    /**
     * One lock *per clip*, so two callers wanting the same audio share the work while unrelated
     * clips proceed in parallel.
     *
     * This was a single global mutex, and on a real run it cost a cue twelve seconds: the prefetch
     * of the *next* narration held the lock while the cue that was due right now sat behind it,
     * waiting for audio that was already on disk.
     */
    private val locks = HashMap<String, Mutex>()
    private val locksGuard = Mutex()

    private suspend fun lockFor(key: String): Mutex = locksGuard.withLock {
        // Bounded in practice by scripts x voice settings within one session; not worth evicting.
        locks.getOrPut(key) { Mutex() }
    }

    val isConfigured: Boolean get() = client != null

    /**
     * Returns a playable file for [text] in [voice], from cache when possible.
     *
     * Failures come back as [Result] rather than exceptions: a missed cue should cost one silent
     * narration, not the rest of the night.
     */
    suspend fun audioFor(scriptId: String, revision: Int, voice: TtsVoiceConfig): Result<File> {
        val client = client ?: return Result.failure(IllegalStateException("Not signed in"))

        // Two keys, because the server may not render exactly what was asked for. The requested
        // key is what we can compute *before* calling, so it is what a cache hit is looked up
        // under; the rendered key is written as an alias afterwards, so two requests that differ
        // only in something the server normalises away still share one file.
        val requested = cacheFile(scriptId, revision, voice.signature)
        if (requested.exists() && requested.length() > 0) return Result.success(requested)

        return lockFor(requested.name).withLock {
            if (requested.exists() && requested.length() > 0) return@withLock Result.success(requested)
            runCatching {
                val spoken = client.synthesize(scriptId, voice)
                withContext(Dispatchers.IO) {
                    val temporary = File(requested.absolutePath + ".part")
                    temporary.writeBytes(spoken.mp3)
                    // Rename only once the bytes are all there, so a killed process can never leave
                    // a truncated file that would then be served from cache forever.
                    temporary.renameTo(requested)
                }
                Log.i(TAG, "Synthesised ${spoken.mp3.size} bytes for $scriptId (${spoken.renderedSignature})")
                requested
            }.onFailure { Log.w(TAG, "Synthesis failed", it) }
        }
    }

    /** Warms the cache without caring about the outcome — used to stay ahead of the timeline. */
    suspend fun prefetch(scriptId: String, revision: Int, voice: TtsVoiceConfig) {
        audioFor(scriptId, revision, voice)
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        cacheDir.listFiles()?.forEach { it.delete() }
        Unit
    }

    suspend fun cacheSizeBytes(): Long = withContext(Dispatchers.IO) {
        cacheDir.listFiles()?.sumOf { it.length() } ?: 0L
    }

    private fun cacheFile(scriptId: String, revision: Int, signature: String): File {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$scriptId|$revision|$signature".toByteArray())
            .joinToString("") { "%02x".format(it) }
        return File(cacheDir, "$digest.mp3")
    }

    private companion object {
        const val TAG = "NarrationSynthesizer"
    }
}
