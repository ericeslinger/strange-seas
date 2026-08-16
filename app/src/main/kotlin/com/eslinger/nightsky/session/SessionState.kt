package com.eslinger.nightsky.session

import com.eslinger.nightsky.sky.NightPlan
import com.eslinger.nightsky.sky.SkyEvent
import com.eslinger.nightsky.sky.SiteLocation

/** Where the coordinates the plan was built from actually came from. */
enum class LocationSource {
    /** A real fix from the device. */
    DEVICE,

    /** The user turned device location off and typed these in. */
    SAVED,

    /**
     * Device location was asked for and the device had none, so the saved coordinates were used.
     * Worth telling the user about: the sky they're hearing may not be the sky above them.
     */
    FALLBACK,
}

data class ResolvedSite(val site: SiteLocation, val source: LocationSource)

/** What the session is doing, as far as the UI and the notification are concerned. */
sealed interface SessionState {

    data object Idle : SessionState

    /** Resolving location and computing the night's plan. Brief, but not instant. */
    data object Preparing : SessionState

    data class Running(
        val site: ResolvedSite,
        val plan: NightPlan,
        /** Event ids that have narration audio bundled; the rest are shown but stay silent. */
        val playableEventIds: Set<String>,
        val musicKind: String,
        val nowNarrating: SkyEvent? = null,
        val completedObjectIds: Set<String> = emptySet(),
        /**
         * The most recent non-fatal problem — a failed synthesis, usually. Surfaced in the UI
         * because the alternative is a night that is silent for no visible reason.
         */
        val lastError: String? = null,
    ) : SessionState {
        val remainingEvents: List<SkyEvent>
            get() = plan.events.filterNot { it.objectId in completedObjectIds }
    }

    /** Something went wrong before any narration could happen. */
    data class Failed(val message: String) : SessionState
}
