package com.pfooti.nightsky.tts

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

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
    val languageCode: String = DEFAULT_LANGUAGE,
    val voiceName: String = DEFAULT_VOICE,
    /** Google's documented range for this parameter is 0.25–2.0; 1.0 is the voice's native pace. */
    val speakingRate: Float = 0.9f,
) {
    /** Anything that changes the audio has to change the cache key. */
    val signature: String get() = "$languageCode|$voiceName|${"%.2f".format(speakingRate)}"

    companion object {
        const val DEFAULT_LANGUAGE = "en-US"

        /** A low, unhurried Chirp 3 voice — the closest default to the planetarium register. */
        const val DEFAULT_VOICE = "en-US-Chirp3-HD-Charon"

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

    /** Synthesises [text] and returns MP3 bytes. */
    suspend fun synthesize(text: String, voice: TtsVoiceConfig): ByteArray

    /** The voices on offer, so the picker is not a hardcoded list. */
    suspend fun listVoices(languageCode: String? = null): List<TtsVoice>
}

/**
 * Thin REST client for Cloud Text-to-Speech.
 *
 * Uses `HttpURLConnection` rather than pulling in an HTTP library: there are exactly two endpoints,
 * both trivial, and the Google client libraries can't authenticate with an API key anyway.
 */
class GoogleTtsClient(private val auth: TtsAuth) : SpeechApi {

    override suspend fun synthesize(text: String, voice: TtsVoiceConfig): ByteArray = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("input", JSONObject().put("text", text))
            put(
                "voice",
                JSONObject()
                    .put("languageCode", voice.languageCode)
                    .put("name", voice.voiceName)
            )
            put(
                "audioConfig",
                JSONObject()
                    // MP3 is accepted for synchronous requests (streaming requests are narrower)
                    // and keeps the on-disk cache small.
                    .put("audioEncoding", "MP3")
                    .put("speakingRate", voice.speakingRate.toDouble())
            )
        }

        val response = post("$BASE_URL/text:synthesize", payload.toString())
        val audioContent = JSONObject(response).getString("audioContent")
        Base64.decode(audioContent, Base64.DEFAULT)
    }

    /**
     * Lists the voices the API currently offers. The settings screen builds its pickers from this
     * rather than a hardcoded list, so new voices appear without an app change.
     */
    override suspend fun listVoices(languageCode: String?): List<TtsVoice> = withContext(Dispatchers.IO) {
        val suffix = languageCode?.let { "?languageCode=" + URLEncoder.encode(it, "UTF-8") }.orEmpty()
        val response = get("$BASE_URL/voices$suffix")
        val voices = JSONObject(response).optJSONArray("voices") ?: JSONArray()
        (0 until voices.length()).map { index ->
            val voice = voices.getJSONObject(index)
            val codes = voice.optJSONArray("languageCodes") ?: JSONArray()
            TtsVoice(
                name = voice.getString("name"),
                languageCodes = (0 until codes.length()).map { codes.getString(it) },
                gender = voice.optString("ssmlGender", "UNSPECIFIED"),
            )
        }
    }

    private suspend fun post(url: String, body: String): String {
        val connection = open(url, "POST")
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        return connection.use {
            it.outputStream.use { stream -> stream.write(body.toByteArray(StandardCharsets.UTF_8)) }
            it.readBody()
        }
    }

    private suspend fun get(url: String): String = open(url, "GET").use { it.readBody() }

    private suspend fun open(url: String, method: String): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = TIMEOUT_MILLIS
            readTimeout = TIMEOUT_MILLIS
            auth.authorize(this)
        }

    private fun HttpURLConnection.readBody(): String {
        if (responseCode !in 200..299) {
            val detail = errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
            throw TtsException(responseCode, detail.ifBlank { responseMessage.orEmpty() })
        }
        return inputStream.bufferedReader().use { it.readText() }
    }

    private inline fun <T> HttpURLConnection.use(block: (HttpURLConnection) -> T): T =
        try {
            block(this)
        } finally {
            disconnect()
        }

    private companion object {
        const val BASE_URL = "https://texttospeech.googleapis.com/v1"
        const val TIMEOUT_MILLIS = 30_000
    }
}

/** Carries the HTTP status so the UI can say something better than "it didn't work". */
class TtsException(val statusCode: Int, val detail: String) : Exception(
    "Cloud TTS request failed with HTTP $statusCode: ${detail.take(400)}"
) {
    val isAuthFailure: Boolean get() = statusCode == 401 || statusCode == 403

    /** A short line worth putting in front of the user. */
    val userMessage: String
        get() = when {
            statusCode == 401 || statusCode == 403 ->
                "Google rejected the credentials (HTTP $statusCode). Check docs/gcp-tts.md."
            statusCode == 429 -> "Hit the Cloud TTS quota. It will recover, or raise the quota in GCP."
            statusCode == 400 && detail.contains("reasonable timeframe") ->
                "This device's clock is too far off for Google to accept the credentials. " +
                    "Turn on automatic date and time."
            statusCode == 400 -> "Cloud TTS rejected the request: ${detail.take(200)}"
            else -> "Cloud TTS failed with HTTP $statusCode."
        }
}
