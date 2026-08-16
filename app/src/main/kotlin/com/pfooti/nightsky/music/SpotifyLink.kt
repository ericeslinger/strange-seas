package com.pfooti.nightsky.music

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A Spotify context resolved to something worth showing a person. */
data class SpotifyLink(
    /** Canonical `spotify:type:id`, which is the only form App Remote's `play()` accepts. */
    val uri: String,
    /** Playlist/album name, or null when Spotify could not be reached to ask. */
    val title: String? = null,
    val artworkUrl: String? = null,
) {
    /** `playlist`, `album`, … — for a label when there is no title. */
    val kind: String get() = uri.split(':').getOrElse(1) { "link" }
}

/**
 * Turns whatever Spotify put on the clipboard into a URI the SDK will accept, and looks up what it
 * actually is.
 *
 * Sharing from the Spotify app yields an `https://open.spotify.com/...` link, but App Remote's
 * `play()` only takes the `spotify:` form, so pasting the obvious thing used to fail with nothing
 * to say why. Both are accepted here and normalised to one.
 */
object SpotifyLinks {

    /**
     * Parses a share link or URI. Returns null if it is not recognisably Spotify.
     *
     * Handles the shapes Spotify actually emits:
     *  - `spotify:playlist:37i9dQZF1DWZd79rJ6a7lp`
     *  - `https://open.spotify.com/playlist/37i9…?si=abc123` — the share-sheet form, tracking
     *    parameter and all
     *  - `https://open.spotify.com/intl-de/playlist/37i9…` — localised links carry a path segment
     *    before the type, which a naive "second path segment" parse gets wrong
     */
    fun parse(input: String): String? {
        val trimmed = input.trim()
        if (trimmed.isEmpty()) return null

        if (trimmed.startsWith("spotify:")) {
            val parts = trimmed.removePrefix("spotify:").split(':')
            if (parts.size < 2) return null
            val (type, id) = parts[0] to parts[1].substringBefore('?')
            return canonical(type, id)
        }

        val url = runCatching { URL(if ("://" in trimmed) trimmed else "https://$trimmed") }
            .getOrNull() ?: return null
        if (!url.host.equals("open.spotify.com", ignoreCase = true) &&
            !url.host.equals("play.spotify.com", ignoreCase = true)
        ) {
            return null
        }

        // Drop any locale segment ("intl-de") so the type is found wherever Spotify put it.
        val segments = url.path.split('/').filter { it.isNotEmpty() && !it.startsWith("intl-") }
        val typeIndex = segments.indexOfFirst { it in PLAYABLE_TYPES }
        if (typeIndex < 0 || typeIndex + 1 > segments.lastIndex) return null
        return canonical(segments[typeIndex], segments[typeIndex + 1])
    }

    private fun canonical(type: String, rawId: String): String? {
        val id = rawId.substringBefore('?').trim()
        if (type !in PLAYABLE_TYPES) return null
        if (id.isEmpty() || !id.all { it.isLetterOrDigit() }) return null
        return "spotify:$type:$id"
    }

    /**
     * Asks Spotify what a link is, by name and cover art.
     *
     * Uses the public oEmbed endpoint, which needs no OAuth, no client secret and no user consent —
     * the Web API would need all three, and App Remote cannot describe a context at all. The cost
     * is that it returns only a title and a thumbnail, which happens to be exactly what a
     * confirmation needs.
     */
    suspend fun describe(uri: String): Result<SpotifyLink> = withContext(Dispatchers.IO) {
        runCatching {
            val encoded = URLEncoder.encode(uri, "UTF-8")
            val connection = (URL("$OEMBED_ENDPOINT?url=$encoded").openConnection() as HttpURLConnection)
                .apply {
                    requestMethod = "GET"
                    connectTimeout = 10_000
                    readTimeout = 10_000
                }
            try {
                if (connection.responseCode !in 200..299) {
                    throw IOException("Spotify said ${connection.responseCode} for $uri")
                }
                val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
                SpotifyLink(
                    uri = uri,
                    title = json.optString("title").takeIf { it.isNotBlank() },
                    artworkUrl = json.optString("thumbnail_url").takeIf { it.isNotBlank() },
                )
            } finally {
                connection.disconnect()
            }
        }
    }

    /** Cover art, as raw bytes for the caller to decode. Null rather than throwing: it is decoration. */
    suspend fun artwork(url: String): ByteArray? = withContext(Dispatchers.IO) {
        runCatching {
            val connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 10_000
            }
            try {
                connection.inputStream.use { it.readBytes() }
            } finally {
                connection.disconnect()
            }
        }.getOrNull()
    }

    private const val OEMBED_ENDPOINT = "https://open.spotify.com/oembed"

    /** Context types App Remote's `play()` will take. A track makes a poor bed, but it is legal. */
    private val PLAYABLE_TYPES = setOf("playlist", "album", "artist", "track")
}
