package com.pfooti.nightsky.ui.settings

import android.app.Activity
import android.content.Intent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.data.UserSettings
import com.pfooti.nightsky.music.SpotifyLinks
import com.pfooti.nightsky.tts.TtsException
import com.pfooti.nightsky.tts.TtsVoice
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** The voice list, fetched from the API so new Google voices appear without an app change. */
sealed interface VoiceCatalogState {
    data object NotConfigured : VoiceCatalogState
    data object Loading : VoiceCatalogState
    data class Ready(val voices: List<TtsVoice>) : VoiceCatalogState
    data class Failed(val message: String) : VoiceCatalogState
}

/** What the "hear it" button is doing. */
sealed interface VoicePreviewState {
    data object Idle : VoicePreviewState
    data object Working : VoicePreviewState
    data class Failed(val message: String) : VoicePreviewState
}

/** What the music link's check button is doing. */
sealed interface MusicLinkState {
    data object Idle : MusicLinkState
    data object Checking : MusicLinkState
    data class Failed(val message: String) : MusicLinkState
}

/**
 * The Spotify handshake, run on demand from Settings.
 *
 * Worth having a button for even though a session connects by itself: App Remote's authorisation
 * screen appears on first connect, and discovering that at dusk — in the dark, mid-session — is
 * the wrong moment to be tapping through a consent dialog.
 */
sealed interface SpotifyAuthState {
    data object Idle : SpotifyAuthState
    data object Connecting : SpotifyAuthState
    data object Connected : SpotifyAuthState
    data class Failed(val message: String) : SpotifyAuthState
}

class SettingsViewModel(private val container: AppContainer) : ViewModel() {

    val settings: StateFlow<UserSettings> = container.settings.settings
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), UserSettings())

    private val _voiceCatalog = MutableStateFlow<VoiceCatalogState>(VoiceCatalogState.Loading)
    val voiceCatalog: StateFlow<VoiceCatalogState> = _voiceCatalog.asStateFlow()

    private val _preview = MutableStateFlow<VoicePreviewState>(VoicePreviewState.Idle)
    val preview: StateFlow<VoicePreviewState> = _preview.asStateFlow()

    private val _musicLink = MutableStateFlow<MusicLinkState>(MusicLinkState.Idle)
    val musicLink: StateFlow<MusicLinkState> = _musicLink.asStateFlow()

    private val _spotifyAuth = MutableStateFlow<SpotifyAuthState>(SpotifyAuthState.Idle)
    val spotifyAuth: StateFlow<SpotifyAuthState> = _spotifyAuth.asStateFlow()

    /** Non-null when music control cannot work at all, explaining which of the three reasons it is. */
    val musicUnavailableReason: String? get() = container.musicUnavailableReason()

    val credentialLabel: String? get() = container.accounts.current.value?.label

    init {
        refreshVoices()
    }

    fun refreshVoices() {
        val client = container.ttsClient
        viewModelScope.launch {
            _voiceCatalog.value = VoiceCatalogState.Loading
            val current = container.settings.settings.first()
            runCatching { client.listVoices(current.ttsProvider, current.ttsLanguageCode) }
                .onSuccess { voices -> _voiceCatalog.value = VoiceCatalogState.Ready(voices) }
                .onFailure { error ->
                    _voiceCatalog.value = VoiceCatalogState.Failed(
                        (error as? TtsException)?.userMessage ?: error.message.orEmpty()
                    )
                }
        }
    }

    fun update(transform: (UserSettings) -> UserSettings) {
        viewModelScope.launch { container.settings.update(transform) }
    }

    /**
     * Synthesises and plays a short line in the current voice.
     *
     * Tuning a voice by starting a whole night and waiting for a cue would be unusable, and this is
     * the knob-turning the runtime-synthesis design exists to support.
     */
    fun previewVoice() {
        viewModelScope.launch {
            _preview.value = VoicePreviewState.Working
            val current = container.settings.settings.first()
            container.synthesizer.audioFor(PREVIEW_SCRIPT_ID, PREVIEW_REVISION, current.voiceConfig)
                .onSuccess { file ->
                    container.player.play(file, current.narrationVolume)
                    _preview.value = VoicePreviewState.Idle
                }
                .onFailure { error ->
                    _preview.value = VoicePreviewState.Failed(
                        (error as? TtsException)?.userMessage ?: error.message.orEmpty()
                    )
                }
        }
    }

    /**
     * Accepts whatever Spotify put on the clipboard, confirms what it is, and saves it.
     *
     * A failed *lookup* still saves: the phone may simply be offline, and refusing a link that is
     * almost certainly fine would be worse than showing it without a name. A failed *parse* does
     * not — that one really is a bad link, and saving it would only fail later, silently, at dusk.
     */
    fun checkMusicLink(input: String) {
        val uri = SpotifyLinks.parse(input) ?: run {
            _musicLink.value = MusicLinkState.Failed(
                "That doesn't look like a Spotify link. Paste either a share link or a " +
                    "spotify:playlist:… URI."
            )
            return
        }
        viewModelScope.launch {
            _musicLink.value = MusicLinkState.Checking
            SpotifyLinks.describe(uri)
                .onSuccess { link ->
                    update {
                        it.copy(
                            musicUri = link.uri,
                            musicTitle = link.title.orEmpty(),
                            musicArtworkUrl = link.artworkUrl.orEmpty(),
                        )
                    }
                    _musicLink.value = MusicLinkState.Idle
                }
                .onFailure {
                    update { it.copy(musicUri = uri, musicTitle = "", musicArtworkUrl = "") }
                    _musicLink.value = MusicLinkState.Failed(
                        "Saved, but Spotify couldn't be reached to confirm the name. " +
                            "The link looks right and should still play."
                    )
                }
        }
    }

    fun clearMusicLink() {
        _musicLink.value = MusicLinkState.Idle
        update { it.copy(musicUri = "", musicTitle = "", musicArtworkUrl = "") }
    }

    /** Cover art bytes, or null. Decoration only — never worth an error message. */
    suspend fun artwork(url: String): ByteArray? = SpotifyLinks.artwork(url)

    /**
     * Connects once, purely to get the consent screen out of the way, then lets go again.
     *
     * The controller is deliberately a throwaway: closing it must not disturb the connection a
     * running night might be holding.
     */
    /** The Intent for Spotify's consent screen, or null when there is nothing to authorise. */
    fun spotifyLoginIntent(activity: Activity): Intent? =
        container.createAuthorizer(activity)?.loginIntent(activity)

    fun onSpotifyAuthStarted() {
        _spotifyAuth.value = SpotifyAuthState.Connecting
    }

    /**
     * Handles the consent screen's result, then proves the grant actually works by connecting.
     *
     * Authorising and connecting are separate things, and only the second one is what a night
     * depends on — so a green tick here means the real path has been walked, not merely that a
     * dialog was dismissed.
     */
    fun onSpotifyAuthResult(activity: Activity, resultCode: Int, data: Intent?) {
        val authorizer = container.createAuthorizer(activity) ?: run {
            _spotifyAuth.value = SpotifyAuthState.Failed("Spotify isn't available on this device.")
            return
        }
        authorizer.readResult(resultCode, data)
            .onFailure { error ->
                _spotifyAuth.value = SpotifyAuthState.Failed(error.message ?: "Authorisation failed.")
                return
            }

        viewModelScope.launch {
            _spotifyAuth.value = SpotifyAuthState.Connecting
            val controller = container.createMusicController(activity)
            try {
                // Bounded, because a silently-blocked connection used to leave this spinning
                // forever with nothing on screen to explain it.
                val result = withTimeoutOrNull(CONNECT_TIMEOUT_MILLIS) { controller.connect() }
                when {
                    result == null -> _spotifyAuth.value = SpotifyAuthState.Failed(
                        "Spotify didn't answer within ${CONNECT_TIMEOUT_MILLIS / 1000} seconds. " +
                            "Open the Spotify app, play something briefly, then try again."
                    )
                    result.isSuccess -> _spotifyAuth.value = SpotifyAuthState.Connected
                    else -> _spotifyAuth.value = SpotifyAuthState.Failed(
                        result.exceptionOrNull()?.message ?: "Could not connect to Spotify."
                    )
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Throwable) {
                _spotifyAuth.value = SpotifyAuthState.Failed(
                    error.message ?: error::class.java.simpleName
                )
            } finally {
                controller.disconnect()
            }
        }
    }

    fun clearHistory() {
        viewModelScope.launch { container.history.clear() }
    }

    fun clearAudioCache() {
        viewModelScope.launch { container.synthesizer.clearCache() }
    }

    companion object {
        /**
         * Long enough to judge pace and warmth, short enough to be cheap to re-render every time a
         * knob moves.
         */
        /** Long enough for a cold IPC handshake, short enough that a hang is visible. */
        const val CONNECT_TIMEOUT_MILLIS = 20_000L

        /**
         * The audition line now lives in Firestore like every other script.
         *
         * It has to: the proxy will only speak scripts it already holds, which is exactly what
         * stops it being a general text-to-speech oracle. So the preview line is a script — seeded
         * by `tools/seed_scripts.py` alongside the corpus.
         */
        const val PREVIEW_SCRIPT_ID = "preview"
        const val PREVIEW_REVISION = 1

        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer { SettingsViewModel(container) }
        }
    }
}
