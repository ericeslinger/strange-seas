package com.pfooti.nightsky.tts

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * Turns a narration script into a playable audio file, synthesising it on demand and keeping the
 * result on disk.
 *
 * Audio is synthesised at runtime rather than bundled, so a register remap is audible on the next
 * cue. The cache is keyed on the script id, its revision, and the register's *resolved* render
 * key from `listClusters` — never the register name, so remapping `far-country` in the admin
 * console stops the old voice being served off disk. The keys are fetched once per process and
 * kept on disk beside the audio, so an offline night still hits the cache it filled.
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
        // Bounded in practice by scripts x registers within one session; not worth evicting.
        locks.getOrPut(key) { Mutex() }
    }

    /** register id → last-known render key, mirrored to [keysFile]. Guarded by [keysGuard]. */
    private var renderKeys: MutableMap<String, String>? = null
    private var keysRefreshed = false
    private val keysGuard = Mutex()
    private val keysFile = File(cacheDir, KEYS_FILE)

    val isConfigured: Boolean get() = client != null

    /**
     * Returns a playable file for [scriptId] in [voice], from cache when possible.
     *
     * Failures come back as [Result] rather than exceptions: a missed cue should cost one silent
     * narration, not the rest of the night.
     */
    suspend fun audioFor(scriptId: String, revision: Int, voice: VoiceSelection): Result<File> {
        val client = client ?: return Result.failure(IllegalStateException("Not signed in"))

        val cached = cacheFile(scriptId, revision, renderKeyFor(voice))
        if (cached.exists() && cached.length() > 0) {
            // Logged because a cue that plays instantly and a cue that never happened look the
            // same from outside. A prefetch that landed is the single most useful thing in the
            // log when a narration is late.
            Log.i(TAG, "Cache hit for $scriptId rev $revision (${cached.length()} bytes)")
            return Result.success(cached)
        }

        return lockFor(cached.name).withLock {
            if (cached.exists() && cached.length() > 0) return@withLock Result.success(cached)
            runCatching {
                val spoken = client.synthesize(scriptId, voice)
                withContext(Dispatchers.IO) {
                    val temporary = File(cached.absolutePath + ".part")
                    temporary.writeBytes(spoken.mp3)
                    // Rename only once the bytes are all there, so a killed process can never leave
                    // a truncated file that would then be served from cache forever.
                    temporary.renameTo(cached)
                }
                Log.i(TAG, "Synthesised ${spoken.mp3.size} bytes for $scriptId (${spoken.renderedSignature})")
                cached
            }.onFailure { Log.w(TAG, "Synthesis failed", it) }
        }
    }

    /** Warms the cache without caring about the outcome — used to stay ahead of the timeline. */
    suspend fun prefetch(scriptId: String, revision: Int, voice: VoiceSelection) {
        audioFor(scriptId, revision, voice)
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        cacheDir.listFiles()?.forEach { it.delete() }
        keysGuard.withLock {
            renderKeys = null
            keysRefreshed = false
        }
    }

    suspend fun cacheSizeBytes(): Long = withContext(Dispatchers.IO) {
        cacheDir.listFiles()?.sumOf { it.length() } ?: 0L
    }

    /**
     * The register's resolved render key: refreshed from the server once per process, remembered
     * on disk between processes, and — only when neither exists — the register name itself, so a
     * first-ever run with no network still produces a usable (if remap-blind) key.
     *
     * A failed refresh leaves [keysRefreshed] false, so the next call tries again rather than
     * spending the whole night on the fallback.
     */
    private suspend fun renderKeyFor(voice: VoiceSelection): String = keysGuard.withLock {
        val stored = renderKeys ?: withContext(Dispatchers.IO) { loadKeys() }.also { renderKeys = it }
        if (!keysRefreshed) {
            client?.let { api ->
                runCatching { api.listClusters(voice.languageCode) }
                    .onSuccess { clusters ->
                        keysRefreshed = true
                        clusters.forEach { cluster -> cluster.renderKey?.let { stored[cluster.id] = it } }
                        withContext(Dispatchers.IO) { saveKeys(stored) }
                        Log.i(
                            TAG,
                            "listClusters ok: ${clusters.size} registers, " +
                                "${clusters.count { it.renderKey != null }} with a render key",
                        )
                    }
                    .onFailure { Log.w(TAG, "listClusters failed; using stored render keys", it) }
            }
        }
        stored[voice.cluster] ?: "cluster|${voice.cluster}"
    }

    private fun loadKeys(): MutableMap<String, String> = runCatching {
        val json = JSONObject(keysFile.readText())
        json.keys().asSequence().associateWithTo(HashMap()) { json.getString(it) }
    }.getOrDefault(HashMap())

    private fun saveKeys(keys: Map<String, String>) {
        runCatching { keysFile.writeText(JSONObject(keys.toMap()).toString()) }
            .onFailure { Log.w(TAG, "Could not persist render keys", it) }
    }

    private fun cacheFile(scriptId: String, revision: Int, renderKey: String): File {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$scriptId|$revision|$renderKey".toByteArray())
            .joinToString("") { "%02x".format(it) }
        return File(cacheDir, "$digest.mp3")
    }

    private companion object {
        const val TAG = "NarrationSynthesizer"
        const val KEYS_FILE = "cluster-render-keys.json"
    }
}
