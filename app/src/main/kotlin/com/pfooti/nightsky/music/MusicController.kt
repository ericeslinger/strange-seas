package com.pfooti.nightsky.music

/**
 * Controls the ambient music bed.
 *
 * The app never streams music itself — it asks another app (Spotify, today) to play a playlist and
 * then ducks under it. That is a deliberate simplification: no streaming licence, no audio
 * pipeline, no offline caching. See `docs/spotify.md`.
 */
interface MusicController {

    val kind: String

    /** Whether this controller can do anything at all on this device right now. */
    fun isAvailable(): Boolean

    /** Connects to the music app. Returns a failure rather than throwing. */
    suspend fun connect(): Result<Unit>

    /** Starts [uri] (a playlist/album URI) looping as the bed for the night. */
    suspend fun playLoop(uri: String): Result<Unit>

    suspend fun pause()

    /**
     * Starts the bed again where [pause] left it. Used per-cue in
     * [com.pfooti.nightsky.data.MusicUnderNarration.PAUSE], so it has to be cheap and must not
     * restart the playlist from the top.
     */
    suspend fun resume()

    fun disconnect()
}

/**
 * What you get when Spotify isn't wired up: the app narrates over whatever the user already has
 * playing, or over silence. Ducking still works, because that is a system-level mechanism and does
 * not care who owns the music.
 */
class NoOpMusicController : MusicController {
    override val kind: String = "none"
    override fun isAvailable(): Boolean = false
    override suspend fun connect(): Result<Unit> = Result.success(Unit)
    override suspend fun playLoop(uri: String): Result<Unit> = Result.success(Unit)
    override suspend fun pause() = Unit
    override suspend fun resume() = Unit
    override fun disconnect() = Unit
}
