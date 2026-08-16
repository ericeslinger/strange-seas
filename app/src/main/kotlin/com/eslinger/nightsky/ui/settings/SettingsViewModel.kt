package com.eslinger.nightsky.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.eslinger.nightsky.AppContainer
import com.eslinger.nightsky.data.UserSettings
import com.eslinger.nightsky.tts.TtsException
import com.eslinger.nightsky.tts.TtsVoice
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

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

class SettingsViewModel(private val container: AppContainer) : ViewModel() {

    val settings: StateFlow<UserSettings> = container.settings.settings
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), UserSettings())

    private val _voiceCatalog = MutableStateFlow<VoiceCatalogState>(VoiceCatalogState.Loading)
    val voiceCatalog: StateFlow<VoiceCatalogState> = _voiceCatalog.asStateFlow()

    private val _preview = MutableStateFlow<VoicePreviewState>(VoicePreviewState.Idle)
    val preview: StateFlow<VoicePreviewState> = _preview.asStateFlow()

    val credentialLabel: String? get() = container.ttsAuth?.label

    init {
        refreshVoices()
    }

    fun refreshVoices() {
        val client = container.ttsClient ?: run {
            _voiceCatalog.value = VoiceCatalogState.NotConfigured
            return
        }
        viewModelScope.launch {
            _voiceCatalog.value = VoiceCatalogState.Loading
            runCatching { client.listVoices() }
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
            container.synthesizer.audioFor(PREVIEW_LINE, current.voiceConfig)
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
        const val PREVIEW_LINE =
            "Let your mind drift up past the moon, out to where Saturn is turning, " +
                "slowly, in the cold and the quiet."

        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer { SettingsViewModel(container) }
        }
    }
}
