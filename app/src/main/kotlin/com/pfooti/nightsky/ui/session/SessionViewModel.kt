package com.pfooti.nightsky.ui.session

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.data.UserSettings
import com.pfooti.nightsky.session.ResolvedSite
import com.pfooti.nightsky.sky.NightPlan
import com.pfooti.nightsky.sky.SkyEvent
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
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

    /** The posture (for the header label and the void treatment) and the register (footer). */
    val settings: StateFlow<UserSettings> = container.settings.settings
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), UserSettings())

    /** Non-null while a long-pressed row is being auditioned. See [narrateNow]. */
    val previewNarration = container.sessionController.previewNarration

    private val _preview = MutableStateFlow<PreviewState>(PreviewState.Loading)
    val preview: StateFlow<PreviewState> = _preview.asStateFlow()

    /**
     * Object ids with a script for the current mode, so the UI can mark the cues that will pass in
     * silence. Mode-dependent: a stargazing script is no use to someone with their eyes shut.
     */
    /**
     * Combined with the catalogue, not just settings.
     *
     * Derived from settings alone this was computed once — while the catalogue was still empty on
     * first launch — and never recomputed when it arrived, so every cue read "no narration yet"
     * over a corpus that had downloaded perfectly well.
     */
    val narratedObjectIds: StateFlow<Set<String>> =
        combine(container.settings.settings, container.catalog.scripts) { settings, _ ->
            container.catalog.narratedObjectIds(settings.viewingMode)
        }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptySet())

    /**
     * Object ids with a script in *any* posture, so a silent cue can say which kind of silence it
     * is: written but not for this posture, or not written at all. See
     * [com.pfooti.nightsky.narration.ScriptCatalog.objectIdsWithAnyScript].
     */
    val objectIdsWithAnyScript: StateFlow<Set<String>> =
        container.catalog.scripts
            .map { container.catalog.objectIdsWithAnyScript() }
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

    /** Empty until narration has been downloaded at least once. Never seeded from the APK. */
    val catalogScripts = container.catalog.scripts
    val catalogError = container.catalog.lastError

    /**
     * True once a `listScripts` has actually come back. An empty [catalogScripts] means two very
     * different things either side of this, and the screen has to say which.
     */
    val catalogSynced = container.catalog.hasSynced

    private val _syncing = MutableStateFlow(false)
    val syncingCatalog: StateFlow<Boolean> = _syncing.asStateFlow()

    /**
     * Reads the cached catalogue, then tries to refresh it.
     *
     * Cache first so a night can be planned immediately on a normal launch; refresh after so a new
     * script appears without a release. A failed refresh leaves the cache alone — losing a night's
     * narration to a timed-out request would be worse than running on a slightly stale list.
     */
    fun syncCatalog() {
        viewModelScope.launch {
            _syncing.value = true
            container.catalog.load()
            val language = container.settings.settings.first().ttsLanguageCode
            container.catalog.refresh(language)
            _syncing.value = false
            refreshPreview()
        }
    }

    init {
        syncCatalog()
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
