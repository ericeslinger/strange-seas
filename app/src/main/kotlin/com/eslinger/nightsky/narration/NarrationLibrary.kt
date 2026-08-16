package com.eslinger.nightsky.narration

import android.content.res.AssetManager
import android.util.Log
import com.eslinger.nightsky.sky.EventKind
import java.util.Locale
import kotlin.random.Random

/** One pre-rendered narration clip bundled in the APK. */
data class NarrationClip(
    val objectId: String,
    /** The event kind this clip was written for, or null if it fits any of them. */
    val kind: EventKind?,
    val assetPath: String,
)

/**
 * Finds the audio for an object.
 *
 * Clips are pre-rendered (see `content/README.md`) and bundled under `assets/narration/` with the
 * filename carrying the metadata:
 *
 * ```
 * narration/<objectId>__<kind>__<variant>.m4a     e.g. m13__culminating__01.m4a
 * narration/<objectId>__any__<variant>.m4a        fits any event kind
 * ```
 *
 * Anything that does not parse is logged and skipped rather than crashing a sleeping user's phone.
 */
class NarrationLibrary(private val assets: AssetManager) {

    private val clipsByObject: Map<String, List<NarrationClip>> by lazy { scan() }

    /** True when at least one clip exists for the object. */
    fun hasClipFor(objectId: String): Boolean = clipsByObject.containsKey(objectId)

    val narratedObjectIds: Set<String> get() = clipsByObject.keys

    /**
     * Picks a clip for an object, preferring one written for this event kind and falling back to a
     * kind-agnostic take. Variants are chosen at random so a repeat visit doesn't repeat verbatim.
     */
    fun clipFor(objectId: String, kind: EventKind, random: Random = Random.Default): NarrationClip? {
        val clips = clipsByObject[objectId] ?: return null
        val exact = clips.filter { it.kind == kind }
        val fallback = clips.filter { it.kind == null }
        val pool = if (exact.isNotEmpty()) exact else fallback
        return pool.randomOrNull(random)
    }

    private fun scan(): Map<String, List<NarrationClip>> {
        val files = try {
            assets.list(ASSET_DIR)?.toList().orEmpty()
        } catch (e: Exception) {
            Log.w(TAG, "Could not list $ASSET_DIR", e)
            emptyList()
        }

        return files.mapNotNull { name -> parse(name) }.groupBy { it.objectId }
    }

    private fun parse(fileName: String): NarrationClip? {
        if (AUDIO_EXTENSIONS.none { fileName.endsWith(it, ignoreCase = true) }) return null
        val parts = fileName.substringBeforeLast('.').split(SEPARATOR)
        if (parts.size < 2) {
            Log.w(TAG, "Ignoring narration asset with unrecognised name: $fileName")
            return null
        }
        val kindToken = parts[1].lowercase(Locale.US)
        val kind = when (kindToken) {
            "any" -> null
            else -> EventKind.entries.firstOrNull { it.name.equals(kindToken, ignoreCase = true) }
                ?: run {
                    Log.w(TAG, "Ignoring narration asset with unknown event kind: $fileName")
                    return null
                }
        }
        return NarrationClip(
            objectId = parts[0],
            kind = kind,
            assetPath = "$ASSET_DIR/$fileName",
        )
    }

    private companion object {
        const val TAG = "NarrationLibrary"
        const val ASSET_DIR = "narration"
        const val SEPARATOR = "__"
        val AUDIO_EXTENSIONS = listOf(".m4a", ".mp3", ".ogg", ".opus", ".wav")
    }
}
