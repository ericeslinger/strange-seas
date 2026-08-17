package com.pfooti.nightsky.narration

import android.content.res.AssetManager
import android.util.Log
import com.pfooti.nightsky.sky.EventKind
import com.pfooti.nightsky.sky.ViewingMode
import kotlin.random.Random

/**
 * One narration script, as authored in `content/scripts/`.
 *
 * [kind] and [mode] are null when the script suits any event kind or either mode, which is how a
 * single take can cover several situations without duplicating the words.
 */
data class NarrationScript(
    val objectId: String,
    val kind: EventKind?,
    val mode: ViewingMode?,
    val variant: String,
    val text: String,
    val sourceName: String,
) {
    /**
     * The id the server knows this script by.
     *
     * The filename stem, which already encodes object, mode and variant — and is exactly the
     * Firestore document id `tools/seed_scripts.py` writes. The two must agree: if they drift, the
     * app asks for a script the server does not have and the cue is silent.
     */
    val scriptId: String get() = sourceName.removeSuffix(".md")
}

/**
 * Loads the narration scripts bundled in the APK.
 *
 * The scripts are the authoring files themselves — `app/build.gradle.kts` points an asset source
 * directory straight at `content/scripts/`, so there is no generated copy to fall out of date.
 * That means the front matter arrives too, and it is the source of truth here: the filename is
 * only a label for humans.
 *
 * Anything malformed is logged and skipped. A bad script should cost one narration, not crash a
 * sleeping user's phone.
 */
class NarrationScriptLibrary(private val assets: AssetManager) {

    private val byObject: Map<String, List<NarrationScript>> by lazy { load() }

    val all: List<NarrationScript> get() = byObject.values.flatten()

    fun hasScriptFor(objectId: String, mode: ViewingMode): Boolean =
        byObject[objectId]?.any { it.mode == null || it.mode == mode } == true

    /** Object ids with at least one script for [mode], so the UI can mark the silent cues. */
    fun narratedObjectIds(mode: ViewingMode): Set<String> =
        byObject.filterValues { scripts -> scripts.any { it.mode == null || it.mode == mode } }.keys

    /**
     * Picks a script for an object.
     *
     * Mode is a hard filter — a "look low in the south" script read to someone with their eyes shut
     * is worse than silence. Event kind is a soft preference, falling back to a kind-agnostic take.
     * Among equally good candidates the choice is random so a repeat visit doesn't repeat verbatim.
     */
    fun scriptFor(
        objectId: String,
        kind: EventKind,
        mode: ViewingMode,
        random: Random = Random.Default,
    ): NarrationScript? {
        val candidates = byObject[objectId]?.filter { it.mode == null || it.mode == mode }.orEmpty()
        if (candidates.isEmpty()) return null
        val exactKind = candidates.filter { it.kind == kind }
        val anyKind = candidates.filter { it.kind == null }
        return (exactKind.ifEmpty { anyKind }.ifEmpty { candidates }).randomOrNull(random)
    }

    private fun load(): Map<String, List<NarrationScript>> {
        val names = runCatching { assets.list("")?.toList().orEmpty() }
            .onFailure { Log.w(TAG, "Could not list assets", it) }
            .getOrDefault(emptyList())

        return names
            .filter { it.endsWith(".md", ignoreCase = true) }
            .mapNotNull { name ->
                runCatching { parse(name, assets.open(name).bufferedReader().use { it.readText() }) }
                    .onFailure { Log.w(TAG, "Skipping narration script $name", it) }
                    .getOrNull()
            }
            .groupBy { it.objectId }
    }

    private fun parse(sourceName: String, raw: String): NarrationScript? {
        if (!raw.startsWith("---")) {
            Log.w(TAG, "$sourceName has no front matter; skipping")
            return null
        }
        val parts = raw.split("---", limit = 3)
        if (parts.size < 3) {
            Log.w(TAG, "$sourceName has unterminated front matter; skipping")
            return null
        }

        val meta = parts[1].lineSequence()
            .mapNotNull { line ->
                val trimmed = line.trim()
                if (trimmed.isEmpty() || trimmed.startsWith("#")) return@mapNotNull null
                val key = trimmed.substringBefore(':', "").trim()
                val value = trimmed.substringAfter(':', "").trim().trim('"')
                if (key.isEmpty() || value.isEmpty()) null else key to value
            }
            .toMap()

        val objectId = meta["id"] ?: run {
            Log.w(TAG, "$sourceName has no id; skipping")
            return null
        }
        val body = parts[2].trim()
        if (body.isEmpty()) {
            Log.w(TAG, "$sourceName has no body; skipping")
            return null
        }

        return NarrationScript(
            objectId = objectId,
            kind = meta["kind"]?.takeUnless { it.equals("any", true) }?.let { token ->
                EventKind.entries.firstOrNull { it.name.equals(token, ignoreCase = true) }
                    ?: run {
                        Log.w(TAG, "$sourceName has unknown kind '$token'; treating as any")
                        null
                    }
            },
            mode = meta["mode"]?.takeUnless { it.equals("any", true) }?.let { token ->
                ViewingMode.entries.firstOrNull { it.name.equals(token, ignoreCase = true) }
                    ?: run {
                        Log.w(TAG, "$sourceName has unknown mode '$token'; treating as any")
                        null
                    }
            },
            variant = meta["variant"] ?: "01",
            // The spoken text is the body only — front matter is authoring metadata and would be
            // read aloud verbatim if it slipped through.
            text = body.normalisedForSpeech(),
            sourceName = sourceName,
        )
    }

    /**
     * Markdown paragraphs become one flowing passage. Newlines inside a paragraph are just how the
     * file is wrapped, and Chirp treats a hard line break as a pause, which makes a wrapped
     * sentence stutter.
     */
    private fun String.normalisedForSpeech(): String =
        split(Regex("\\n\\s*\\n"))
            .map { paragraph -> paragraph.replace(Regex("\\s+"), " ").trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n\n")

    private companion object {
        const val TAG = "NarrationScripts"
    }
}
