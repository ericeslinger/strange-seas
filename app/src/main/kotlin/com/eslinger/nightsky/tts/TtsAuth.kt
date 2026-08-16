package com.eslinger.nightsky.tts

import android.content.Context
import android.util.Base64
import android.util.Log
import com.eslinger.nightsky.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.PKCS8EncodedKeySpec
import java.nio.charset.StandardCharsets

/**
 * Supplies the credential header for Cloud Text-to-Speech calls.
 *
 * Two modes, because Google documents only one of them but the other is far easier for a
 * prototype:
 *
 * - [ApiKeyAuth] sends `X-Goog-Api-Key`. One line in `local.properties`, no key material in the
 *   repo. Not mentioned in the Cloud TTS auth docs, so treat it as best-effort.
 * - [ServiceAccountAuth] does the documented OAuth flow: sign a JWT with the service account's
 *   private key, exchange it for an access token, cache the token until it expires.
 *
 * See `docs/gcp-tts.md`.
 */
sealed interface TtsAuth {

    /** Short label for the settings screen, so it is obvious which credential is in play. */
    val label: String

    /** Adds whatever the request needs to authenticate. May refresh a token. */
    suspend fun authorize(connection: HttpURLConnection)
}

class ApiKeyAuth(private val apiKey: String) : TtsAuth {

    override val label: String = "API key"

    override suspend fun authorize(connection: HttpURLConnection) {
        connection.setRequestProperty("X-Goog-Api-Key", apiKey)
    }
}

/**
 * The documented path: a self-signed JWT exchanged for an OAuth access token.
 *
 * Tokens last an hour; this refreshes a minute early and serialises refreshes so a burst of
 * prefetches doesn't trigger several token exchanges at once.
 */
class ServiceAccountAuth(serviceAccountJson: String) : TtsAuth {

    private val account = JSONObject(serviceAccountJson)
    private val clientEmail: String = account.getString("client_email")
    private val tokenUri: String = account.optString("token_uri", DEFAULT_TOKEN_URI)
    private val privateKeyPem: String = account.getString("private_key")

    private val refreshLock = Mutex()
    private var cachedToken: String? = null
    private var expiresAtMillis: Long = 0

    override val label: String = "service account ($clientEmail)"

    override suspend fun authorize(connection: HttpURLConnection) {
        connection.setRequestProperty("Authorization", "Bearer ${accessToken()}")
    }

    private suspend fun accessToken(): String = refreshLock.withLock {
        val current = cachedToken
        if (current != null && System.currentTimeMillis() < expiresAtMillis) return@withLock current

        val fresh = withContext(Dispatchers.IO) { exchangeJwtForToken() }
        cachedToken = fresh.first
        expiresAtMillis = System.currentTimeMillis() + (fresh.second - REFRESH_MARGIN_SECONDS) * 1000L
        fresh.first
    }

    private fun exchangeJwtForToken(): Pair<String, Long> {
        val now = System.currentTimeMillis() / 1000
        val header = JSONObject(mapOf("alg" to "RS256", "typ" to "JWT"))
        val claims = JSONObject(
            mapOf(
                "iss" to clientEmail,
                "scope" to SCOPE,
                "aud" to tokenUri,
                "iat" to now,
                "exp" to now + TOKEN_LIFETIME_SECONDS,
            )
        )

        val signingInput = "${header.toString().base64Url()}.${claims.toString().base64Url()}"
        val signature = Signature.getInstance("SHA256withRSA").apply {
            initSign(parsePrivateKey())
            update(signingInput.toByteArray(StandardCharsets.UTF_8))
        }.sign()
        val jwt = "$signingInput.${signature.base64Url()}"

        val body = "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=$jwt"
        val connection = (URL(tokenUri).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = TIMEOUT_MILLIS
            readTimeout = TIMEOUT_MILLIS
            setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
        }
        return try {
            connection.outputStream.use { it.write(body.toByteArray(StandardCharsets.UTF_8)) }
            if (connection.responseCode !in 200..299) {
                val detail = connection.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                // A phone whose clock is wrong signs a JWT Google won't accept. The raw error
                // ("Invalid JWT: ... reasonable timeframe") gives no clue what to do about it.
                if (detail.contains("reasonable timeframe")) {
                    error(
                        "This device's clock is too far off for Google to accept the credentials. " +
                            "Turn on automatic date and time. ($detail)"
                    )
                }
                error("Token exchange failed (${connection.responseCode}): $detail")
            }
            val response = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
            response.getString("access_token") to response.optLong("expires_in", TOKEN_LIFETIME_SECONDS)
        } finally {
            connection.disconnect()
        }
    }

    private fun parsePrivateKey(): java.security.PrivateKey {
        val der = privateKeyPem
            .replace("-----BEGIN PRIVATE KEY-----", "")
            .replace("-----END PRIVATE KEY-----", "")
            .replace("\\n", "")
            .filterNot { it.isWhitespace() }
        val bytes = Base64.decode(der, Base64.DEFAULT)
        return KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(bytes))
    }

    private fun String.base64Url(): String = toByteArray(StandardCharsets.UTF_8).base64Url()

    private fun ByteArray.base64Url(): String =
        Base64.encodeToString(this, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

    private companion object {
        const val DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token"
        const val SCOPE = "https://www.googleapis.com/auth/cloud-platform"
        const val TOKEN_LIFETIME_SECONDS = 3600L
        const val REFRESH_MARGIN_SECONDS = 60L
        const val TIMEOUT_MILLIS = 15_000
    }
}

object TtsAuthFactory {

    private const val TAG = "TtsAuthFactory"
    const val SERVICE_ACCOUNT_ASSET = "gcp-tts-service-account.json"

    /**
     * Resolves whichever credential is configured, preferring the service account because it is
     * the documented mechanism. Returns null when neither is set up, which the UI reports plainly
     * rather than failing silently at 2am.
     */
    fun create(context: Context): TtsAuth? {
        val serviceAccount = runCatching {
            context.assets.open(SERVICE_ACCOUNT_ASSET).bufferedReader().use { it.readText() }
        }.getOrNull()

        if (serviceAccount != null) {
            return runCatching { ServiceAccountAuth(serviceAccount) }
                .onFailure { Log.e(TAG, "Service account JSON is present but unusable", it) }
                .getOrNull()
        }

        val apiKey = BuildConfig.GCP_TTS_API_KEY
        if (apiKey.isNotBlank()) return ApiKeyAuth(apiKey)

        Log.w(TAG, "No Google Cloud TTS credentials configured; narration cannot be synthesised.")
        return null
    }
}
