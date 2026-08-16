package com.eslinger.nightsky.ui.session

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.eslinger.nightsky.AppContainer
import com.eslinger.nightsky.sky.NightPlan
import com.eslinger.nightsky.sky.SiteLocation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** Tonight's plan as computed for the idle screen, before any session is running. */
sealed interface PreviewState {
    data object Loading : PreviewState
    data class Ready(val site: SiteLocation, val plan: NightPlan) : PreviewState
    data class Failed(val message: String) : PreviewState
}

class SessionViewModel(private val container: AppContainer) : ViewModel() {

    val sessionState = container.sessionController.state

    private val _preview = MutableStateFlow<PreviewState>(PreviewState.Loading)
    val preview: StateFlow<PreviewState> = _preview.asStateFlow()

    /**
     * Object ids with a script for the current mode, so the UI can mark the cues that will pass in
     * silence. Mode-dependent: a stargazing script is no use to someone with their eyes shut.
     */
    val narratedObjectIds: StateFlow<Set<String>> = container.settings.settings
        .map { container.library.narratedObjectIds(it.viewingMode) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptySet())

    /** Null when Google Cloud credentials are missing — the screen says so instead of going quiet. */
    val ttsCredentialLabel: String? get() = container.ttsAuth?.label

    init {
        refreshPreview()
    }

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
