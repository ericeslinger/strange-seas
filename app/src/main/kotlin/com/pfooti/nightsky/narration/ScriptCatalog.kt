package com.pfooti.nightsky.narration

import android.content.Context
import android.util.Log
import com.pfooti.nightsky.sky.EventKind
import com.pfooti.nightsky.sky.ViewingMode
import com.pfooti.nightsky.tts.SpeechApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.random.Random

/**
 * What narration exists, and for what.
 *
 * Metadata only — no words. The app needs to *choose* a script, which depends on viewing mode and
 * event kind, but it never needs to read one: the proxy resolves the id and speaks it. Keeping the
 * text on the server is what stops the endpoint being a way to read the corpus for free, and it
 * means new scripts appear without shipping a build.
 */
data class ScriptMeta(
    val id: String,
    val objectId: String,
    /** Null when the script suits either mode. */
    val mode: ViewingMode?,
    /** Null when it suits any event kind. */
    val kind: EventKind?,
    val variant: String,
    /** Its register — historical, scientific, informative, dreamy. See PROGRESS.md §3. */
    val tags: List<String>,
    /** Bumped when the words change; part of the audio cache key, so a rewrite invalidates it. */
    val revision: Int,
)

/**
 * Holds the catalogue, refreshes it from the server, and remembers it across launches.
 *
 * Cached to disk so a night can be planned without a round trip, but **not** seeded from the APK.
 * A fresh install with no network genuinely has no narration, and says so — see
 * [com.pfooti.nightsky.ui.session.SessionScreen]. Shipping a stale snapshot would trade a clear
 * message for a subtler failure, where the app narrates a corpus that no longer matches the server.
 */
class ScriptCatalog(
    context: Context,
    private val speech: SpeechApi,
) {

    private val file = File(context.filesDir, "script-catalog.json")

    private val _scripts = MutableStateFlow<List<ScriptMeta>>(emptyList())
    val scripts: StateFlow<List<ScriptMeta>> = _scripts.asStateFlow()

    /** Why the last refresh failed, for the empty-state message. Null when it succeeded. */
    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    /**
     * Whether a `listScripts` has ever come back, as opposed to never having been asked.
     *
     * An empty list is not one state but two, and they want opposite words on screen: a first run
     * with no connection has *not downloaded* the corpus, while a successful call that returned
     * nothing means the server genuinely has nothing for this language yet. Before this existed
     * both rendered "the first run needs a connection", so a working download looked like a broken
     * one — the phone walkthrough of 2026-08-20 spent its first half chasing that (PROGRESS §3).
     *
     * Persisted implicitly: the cache file is written on every successful refresh, `[]` included,
     * so its mere existence is the record that the round trip once worked.
     */
    private val _hasSynced = MutableStateFlow(false)
    val hasSynced: StateFlow<Boolean> = _hasSynced.asStateFlow()

    val isEmpty: Boolean get() = _scripts.value.isEmpty()

    /** Reads the cached catalogue. Cheap, and safe to call before anything else. */
    suspend fun load() = withContext(Dispatchers.IO) {
        if (!file.exists()) return@withContext
        runCatching {
            _scripts.value = parse(file.readText())
            _hasSynced.value = true
        }.onFailure { Log.w(TAG, "Could not read the cached catalogue", it) }
        Unit
    }

    /**
     * Fetches the catalogue for [language].
     *
     * A failure leaves whatever was already cached in place. Losing a night's narration because a
     * refresh timed out would be a worse outcome than running on a slightly stale list.
     */
    suspend fun refresh(language: String): Result<Unit> = runCatching {
        val fetched = speech.listScripts(language)
        _scripts.value = fetched
        _lastError.value = null
        _hasSynced.value = true
        // The happy path says so out loud. Everything here used to log only its failures, which
        // made a working night indistinguishable from a dead one in logcat — the filter
        // docs/sideloading.md advertises for 2am debugging returned nothing at all.
        Log.i(TAG, "Catalogue refreshed for $language: ${fetched.size} scripts, ${fetched.map { it.objectId }.toSet().size} objects")
        withContext(Dispatchers.IO) {
            runCatching { file.writeText(serialise(fetched)) }
                .onFailure { Log.w(TAG, "Could not cache the catalogue", it) }
        }
        Unit
    }.onFailure { error ->
        Log.w(TAG, "Catalogue refresh failed", error)
        _lastError.value = error.message
    }

    /**
     * Forgets everything, on disk as well as in memory.
     *
     * Used by tests to reach a genuine first-run state, and available for a sign-out that should
     * not leave one account's catalogue visible to the next.
     */
    suspend fun clear() = withContext(Dispatchers.IO) {
        _scripts.value = emptyList()
        _lastError.value = null
        _hasSynced.value = false
        runCatching { file.delete() }
        Unit
    }

    /** True when something could be said about this object in this mode. */
    fun hasScriptFor(objectId: String, mode: ViewingMode): Boolean =
        candidates(objectId, mode).isNotEmpty()

    /** Object ids with at least one script for [mode], so the UI can mark the silent cues. */
    fun narratedObjectIds(mode: ViewingMode): Set<String> =
        _scripts.value.filter { it.mode == null || it.mode == mode }.map { it.objectId }.toSet()

    /**
     * Object ids with at least one script in *any* mode.
     *
     * Paired with [narratedObjectIds] this splits a silent cue into its two causes, which want
     * different words: an object in this set but not in that one has been written about, just not
     * for the posture in use — a fixable authoring gap. An object in neither has nothing at all.
     * Saying "no narration" for both would misreport the first as missing work when the real
     * problem is that `mode` is a hard filter (CLAUDE.md) and sleep is the default.
     */
    fun objectIdsWithAnyScript(): Set<String> = _scripts.value.map { it.objectId }.toSet()

    /**
     * Picks a script for an object.
     *
     * Mode is a hard filter — a "look low in the south" script read to someone with their eyes shut
     * is worse than silence. Event kind is a soft preference, falling back to a kind-agnostic take.
     * Among equally good candidates the choice is random so a repeat visit doesn't repeat verbatim.
     *
     * This is the same rule the bundled library used, moved rather than rewritten: it is the only
     * part of script handling that has to stay on the device, because it depends on the sky.
     */
    fun scriptFor(
        objectId: String,
        kind: EventKind,
        mode: ViewingMode,
        random: Random = Random.Default,
    ): ScriptMeta? {
        val candidates = candidates(objectId, mode)
        if (candidates.isEmpty()) return null
        val exactKind = candidates.filter { it.kind == kind }
        val anyKind = candidates.filter { it.kind == null }
        return (exactKind.ifEmpty { anyKind }.ifEmpty { candidates }).randomOrNull(random)
    }

    private fun candidates(objectId: String, mode: ViewingMode) =
        _scripts.value.filter { it.objectId == objectId && (it.mode == null || it.mode == mode) }

    private fun serialise(scripts: List<ScriptMeta>): String = JSONArray().apply {
        scripts.forEach { script ->
            put(
                JSONObject()
                    .put("id", script.id)
                    .put("objectId", script.objectId)
                    .put("mode", script.mode?.name)
                    .put("kind", script.kind?.name)
                    .put("variant", script.variant)
                    .put("tags", JSONArray(script.tags))
                    .put("revision", script.revision)
            )
        }
    }.toString()

    private fun parse(raw: String): List<ScriptMeta> {
        val array = JSONArray(raw)
        return (0 until array.length()).mapNotNull { index ->
            val entry = array.getJSONObject(index)
            val id = entry.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            ScriptMeta(
                id = id,
                objectId = entry.optString("objectId"),
                mode = entry.optString("mode").toModeOrNull(),
                kind = entry.optString("kind").toKindOrNull(),
                variant = entry.optString("variant", "01"),
                tags = entry.optJSONArray("tags")?.let { tags ->
                    (0 until tags.length()).map { tags.getString(it) }
                }.orEmpty(),
                revision = entry.optInt("revision", 1),
            )
        }
    }

    private companion object {
        const val TAG = "ScriptCatalog"
    }
}

/** "any", null and unknown all mean "suits either", which is how the corpus is authored. */
internal fun String?.toModeOrNull(): ViewingMode? =
    this?.takeUnless { it.isBlank() || it.equals("any", true) || it == "null" }
        ?.let { token -> ViewingMode.entries.firstOrNull { it.name.equals(token, true) } }

internal fun String?.toKindOrNull(): EventKind? =
    this?.takeUnless { it.isBlank() || it.equals("any", true) || it == "null" }
        ?.let { token -> EventKind.entries.firstOrNull { it.name.equals(token, true) } }
