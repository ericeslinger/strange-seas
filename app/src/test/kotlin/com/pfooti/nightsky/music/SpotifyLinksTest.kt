package com.pfooti.nightsky.music

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The link the user copies and the URI the SDK accepts are different strings, and the gap between
 * them is where a "nothing happened at dusk" bug lives.
 */
class SpotifyLinksTest {

    private val id = "37i9dQZF1DWZd79rJ6a7lp"
    private val expected = "spotify:playlist:$id"

    @Test
    fun `accepts the uri form unchanged`() {
        assertEquals(expected, SpotifyLinks.parse(expected))
    }

    @Test
    fun `accepts the share link, tracking parameter and all`() {
        // This is literally what Spotify's share sheet puts on the clipboard.
        assertEquals(expected, SpotifyLinks.parse("https://open.spotify.com/playlist/$id?si=8f3c1a2b"))
    }

    @Test
    fun `accepts a localised share link`() {
        // Localised links insert a segment before the type, which defeats a "second path
        // segment is the type" parse.
        assertEquals(expected, SpotifyLinks.parse("https://open.spotify.com/intl-de/playlist/$id"))
    }

    @Test
    fun `tolerates whitespace and a missing scheme`() {
        assertEquals(expected, SpotifyLinks.parse("  open.spotify.com/playlist/$id  "))
    }

    @Test
    fun `accepts albums as well as playlists`() {
        assertEquals(
            "spotify:album:1DFixLWuPkv3KT3TnV35m3",
            SpotifyLinks.parse("https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3"),
        )
    }

    @Test
    fun `rejects what is not a spotify link`() {
        assertNull(SpotifyLinks.parse(""))
        assertNull(SpotifyLinks.parse("   "))
        assertNull(SpotifyLinks.parse("just some words"))
        assertNull(SpotifyLinks.parse("https://example.com/playlist/$id"))
        // A user profile is a real Spotify link that `play()` cannot take.
        assertNull(SpotifyLinks.parse("https://open.spotify.com/user/someone"))
        // Type but no id.
        assertNull(SpotifyLinks.parse("https://open.spotify.com/playlist/"))
        assertNull(SpotifyLinks.parse("spotify:playlist:"))
    }
}
