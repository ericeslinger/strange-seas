package com.pfooti.nightsky.tts

import com.pfooti.nightsky.narration.ScriptMeta

/** One voice as reported by the API, plus the bits the settings screen wants to group by. */
data class TtsVoice(
    val name: String,
    val languageCodes: List<String>,
    val gender: String,
) {
    /**
     * The model family, pulled out of the voice name. Names look like `en-US-Chirp3-HD-Kore` or
     * `en-GB-Neural2-A`: locale, then family, then the individual voice. Grouping by family is how
     * the picker separates "the Chirp 3 voices" from everything older.
     */
    val family: String
        get() {
            val parts = name.split("-")
            return if (parts.size <= 3) parts.drop(2).joinToString("-") else parts.subList(2, parts.size - 1).joinToString("-")
        }

    /** The last segment — "Kore", "A" — which is all the picker needs to show within a family. */
    val shortName: String get() = name.substringAfterLast('-')

    val isChirp3: Boolean get() = family.startsWith("Chirp3", ignoreCase = true)
}

/** How a line should be spoken. Everything here is user-tunable from the settings screen. */
data class TtsVoiceConfig(
    /** `gemini` or `chirp`. Gemini is the product voice; Chirp is the fallback. */
    val provider: String = DEFAULT_PROVIDER,
    val languageCode: String = DEFAULT_LANGUAGE,
    val voiceName: String = DEFAULT_VOICE,
    /**
     * Which server-side style prompt to read in. Gemini only — it is the *only* pace and register
     * control that provider has, since it ignores [speakingRate] entirely.
     */
    val style: String = DEFAULT_STYLE,
    /** Google's documented range for this parameter is 0.25–2.0; 1.0 is the voice's native pace. */
    val speakingRate: Float = 0.9f,
) {
    /**
     * Anything that changes the audio has to change the cache key.
     *
     * Note the server may not render exactly what was asked for — it quantises the rate and fills
     * in defaults — so the cache is keyed off the signature the *response* reports, not this one.
     * This is what gets sent; that is what came back.
     */
    val signature: String
        get() = "$provider|$languageCode|$voiceName|$style|${"%.2f".format(speakingRate)}"

    companion object {
        const val DEFAULT_LANGUAGE = "en-US"
        const val DEFAULT_PROVIDER = "gemini"

        /** A Gemini voice, and the register the listening test preferred. */
        const val DEFAULT_VOICE = "Leda"
        const val DEFAULT_STYLE = "sleep"

        const val MIN_SPEAKING_RATE = 0.25f
        const val MAX_SPEAKING_RATE = 2.0f
    }
}

/**
 * Where spoken audio comes from.
 *
 * An interface because there is more than one answer and there will be more still: today the app
 * calls Google directly, tomorrow it calls the Cloud Function proxy, and under test it calls
 * neither. Everything downstream — caching, playback, the session — is written against this rather
 * than against any particular provider.
 */
interface SpeechApi {

    /**
     * Speaks the script with the given id, and returns MP3 bytes plus what was actually rendered.
     *
     * A script *id*, not text. The app does not hold the words: the server reads them from
     * Firestore, which is what stops this endpoint being a general text-to-speech oracle that a
     * signed-in account could run up a bill on.
     */
    suspend fun synthesize(scriptId: String, voice: TtsVoiceConfig): Spoken

    /** The voices a provider offers, so the picker is not a hardcoded list. */
    suspend fun listVoices(provider: String, languageCode: String): List<TtsVoice>

    /**
     * What narration exists, metadata only.
     *
     * Never the words: the app chooses a script and asks for it by id, and the text stays on the
     * server. See [com.pfooti.nightsky.narration.ScriptCatalog].
     */
    suspend fun listScripts(languageCode: String): List<ScriptMeta>
}

/**
 * Audio, and the settings it was really made with.
 *
 * [renderedSignature] is the server's account of what it did — quantised rate, defaults filled in —
 * and is what the on-disk cache is keyed on. Keying on the request instead would mean two
 * different requests that render identically each paying for their own copy.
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
