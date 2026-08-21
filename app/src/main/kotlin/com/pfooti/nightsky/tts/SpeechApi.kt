package com.pfooti.nightsky.tts

import com.pfooti.nightsky.narration.ScriptMeta

/**
 * The four registers the app may name. Ids must match the server's fixed vocabulary
 * (`packages/app-backend/src/clusters.ts`); labels and descriptions come from the server, so a
 * register can be reworded without an app release.
 */
object Registers {
    const val FIELDNOTE = "fieldnote"
    const val DEEP_FIELD = "deep-field"
    const val FAR_COUNTRY = "far-country"
    const val CLOSE = "close"
}

/**
 * How a line should be spoken: a *register*, never a voice.
 *
 * The server owns the mapping from register to provider voice, style prompt and pace
 * (PROGRESS §2). Provider voices launch, get renamed and get withdrawn on someone else's
 * schedule; a setting that names one becomes a lie the day that happens.
 */
data class VoiceSelection(
    val cluster: String = Registers.FAR_COUNTRY,
    val languageCode: String = DEFAULT_LANGUAGE,
) {
    companion object {
        const val DEFAULT_LANGUAGE = "en-US"
    }
}

/** A register as the server describes it, for the settings picker. */
data class ClusterInfo(
    val id: String,
    val label: String,
    val description: String,
    /**
     * Digest of the register's *resolved* mapping — what the audio cache is keyed on. An admin
     * remap changes it, which is what stops a remapped register serving the old voice off disk
     * forever. Null when the server holds a malformed register doc: listed, but unspeakable.
     */
    val renderKey: String?,
)

/**
 * Where spoken audio comes from.
 *
 * An interface because there is more than one answer and there will be more still: today the app
 * calls the Cloud Function proxy, and under test it calls nothing. Everything downstream —
 * caching, playback, the session — is written against this rather than against any particular
 * provider.
 */
interface SpeechApi {

    /**
     * Speaks the script with the given id, and returns MP3 bytes plus what was actually rendered.
     *
     * A script *id*, not text. The app does not hold the words: the server reads them from
     * Firestore, which is what stops this endpoint being a general text-to-speech oracle that a
     * signed-in account could run up a bill on.
     */
    suspend fun synthesize(scriptId: String, voice: VoiceSelection): Spoken

    /** The registers the server offers, so the picker is not a copy of the server's list. */
    suspend fun listClusters(languageCode: String): List<ClusterInfo>

    /**
     * What narration exists, metadata only.
     *
     * Never the words: the app chooses a script and asks for it by id, and the text stays on the
     * server. See [com.pfooti.nightsky.narration.ScriptCatalog].
     */
    suspend fun listScripts(languageCode: String): List<ScriptMeta>

    /**
     * One script's words — the deliberate, TEMPORARY exception to the metadata-only rule above,
     * for the N12 on-device-voice test: the phone's own TextToSpeech needs the text on the
     * device. Reads, never synthesises, so the oracle concern in [synthesize] does not apply.
     * Delete with the "generate locally" affordance once the listening note is written.
     */
    suspend fun fetchScriptText(scriptId: String): ScriptText
}

/** A script's words and the revision they belong to (N12, temporary — see above). */
data class ScriptText(val text: String, val revision: Int)

/**
 * Audio, and the settings it was really made with.
 *
 * [renderedSignature] is the server's account of what it did — the resolved voice and prompt
 * hash, never the register name. The cache is keyed off the register's [ClusterInfo.renderKey]
 * (known before the call); this is the after-the-fact receipt, logged so a cache surprise can be
 * diagnosed from what was actually rendered.
 */
data class Spoken(
    val mp3: ByteArray,
    val renderedSignature: String,
) {
    override fun equals(other: Any?): Boolean =
        this === other || (other is Spoken && renderedSignature == other.renderedSignature)

    override fun hashCode(): Int = renderedSignature.hashCode()
}

/** Carries the HTTP status so the UI can say something better than "it didn't work". */
class TtsException(val statusCode: Int, val detail: String) : Exception(
    "Narration request failed with HTTP $statusCode: ${detail.take(400)}"
) {
    val isAuthFailure: Boolean get() = statusCode == 401 || statusCode == 403

    /** A short line worth putting in front of the user. */
    val userMessage: String
        get() = when {
            statusCode == 401 ->
                "You are signed out. Sign in again to hear narration."
            statusCode == 403 ->
                "This account is not allowed to synthesise narration."
            statusCode == 429 -> "The narration service is rate limited right now. It will recover."
            statusCode == 400 -> "The narration service rejected the request: ${detail.take(200)}"
            else -> "The narration service failed with HTTP $statusCode."
        }
}
