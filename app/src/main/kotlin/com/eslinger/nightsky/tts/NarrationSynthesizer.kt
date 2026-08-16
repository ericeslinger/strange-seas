package com.eslinger.nightsky.tts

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
 * The prototype deliberately synthesises at runtime rather than bundling pre-rendered audio: the
 * whole point is to be able to change voice, accent, and pace and hear the difference on the next
 * cue. Caching keyed on *both* the text and the voice settings means a night costs a handful of
 * API calls the first time and nothing after that, while changing any voice knob transparently
 * produces a fresh render.
 */
class NarrationSynthesizer(
    context: Context,
    private val client: GoogleTtsClient?,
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
    suspend fun audioFor(text: String, voice: TtsVoiceConfig): Result<File> {
        val client = client ?: return Result.failure(IllegalStateException("No Cloud TTS credentials configured"))
        val cached = cacheFile(text, voice)
        if (cached.exists() && cached.length() > 0) return Result.success(cached)

        return lockFor(cached.name).withLock {
            // Another caller may have rendered it while we waited for the lock.
            if (cached.exists() && cached.length() > 0) return@withLock Result.success(cached)
            runCatching {
                val audio = client.synthesize(text, voice)
                withContext(Dispatchers.IO) {
                    val temporary = File(cached.absolutePath + ".part")
                    temporary.writeBytes(audio)
                    // Rename only once the bytes are all there, so a killed process can never leave
                    // a truncated file that would then be served from cache forever.
                    temporary.renameTo(cached)
                }
                Log.i(TAG, "Synthesised ${audio.size} bytes for ${voice.voiceName}")
                cached
            }.onFailure { Log.w(TAG, "Synthesis failed", it) }
        }
    }

    /** Warms the cache without caring about the outcome — used to stay ahead of the timeline. */
    suspend fun prefetch(text: String, voice: TtsVoiceConfig) {
        audioFor(text, voice)
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        cacheDir.listFiles()?.forEach { it.delete() }
        Unit
    }

    suspend fun cacheSizeBytes(): Long = withContext(Dispatchers.IO) {
        cacheDir.listFiles()?.sumOf { it.length() } ?: 0L
    }

    private fun cacheFile(text: String, voice: TtsVoiceConfig): File {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("${voice.signature}|$text".toByteArray())
            .joinToString("") { "%02x".format(it) }
        return File(cacheDir, "$digest.mp3")
    }

    private companion object {
        const val TAG = "NarrationSynthesizer"
    }
}
