package com.pfooti.nightsky.ui.session

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.session.ResolvedSite
import com.pfooti.nightsky.sky.NightPlan
import com.pfooti.nightsky.sky.SkyEvent
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** Tonight's plan as computed for the idle screen, before any session is running. */
sealed interface PreviewState {
    data object Loading : PreviewState
    data class Ready(val site: ResolvedSite, val plan: NightPlan) : PreviewState
    data class Failed(val message: String) : PreviewState
}

class SessionViewModel(private val container: AppContainer) : ViewModel() {

    val sessionState = container.sessionController.state

    /** Non-null while a long-pressed row is being auditioned. See [narrateNow]. */
    val previewNarration = container.sessionController.previewNarration

    private val _preview = MutableStateFlow<PreviewState>(PreviewState.Loading)
    val preview: StateFlow<PreviewState> = _preview.asStateFlow()

    /**
     * Object ids with a script for the current mode, so the UI can mark the cues that will pass in
     * silence. Mode-dependent: a stargazing script is no use to someone with their eyes shut.
     */
    val narratedObjectIds: StateFlow<Set<String>> = container.settings.settings
        .map { container.library.narratedObjectIds(it.viewingMode) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptySet())

    /** Who the narration will be synthesised for. Null only if signed out, which the gate prevents. */
    val accountLabel: String? get() = container.accounts.current.value?.label

    /**
     * Read from settings rather than from AppClock directly: the clock's offset is a plain field,
     * so Compose has no way to know it changed. This also makes the banner correct the instant the
     * setting is written.
     */
    val clockOffsetHours: StateFlow<Int> = container.settings.settings
        .map { it.clockOffsetHours }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    init {
        refreshPreview()
        // Shifting the clock changes what tonight even means, so re-plan instead of leaving a
        // stale timeline on screen until someone happens to hit Refresh.
        container.settings.settings
            .map { it.clockOffsetHours }
            .distinctUntilChanged()
            .drop(1)
            .onEach { refreshPreview() }
            .launchIn(viewModelScope)
    }

    /**
     * Play a cue's narration now rather than at its scheduled moment — the long-press affordance on
     * the timeline. Exists so the audio can be tuned without waiting out the gap to the next cue.
     */
    fun narrateNow(event: SkyEvent) = container.sessionController.narrateNow(event)

    fun cancelNarrationPreview() = container.sessionController.cancelPreview()

    fun resumeSession() = container.sessionController.resume()

    fun refreshPreview() {
        viewModelScope.launch {
            _preview.value = PreviewState.Loading
            runCatching { container.sessionController.previewTonight() }
                .onSuccess { (site, plan) -> _preview.value = PreviewState.Ready(site, plan) }
                .onFailure { _preview.value = PreviewState.Failed(it.message ?: "Could not plan tonight.") }
        }
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer { SessionViewModel(container) }
        }
    }
}
