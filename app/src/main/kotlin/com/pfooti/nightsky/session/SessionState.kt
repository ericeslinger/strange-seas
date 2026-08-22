package com.pfooti.nightsky.session

import com.pfooti.nightsky.sky.NightPlan
import com.pfooti.nightsky.sky.SkyEvent
import com.pfooti.nightsky.sky.SiteLocation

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
         * Set when the night is holding rather than running — the listener's headphones went away,
         * or they pressed pause on them. The plan is kept intact; only the speaking stops.
         */
        val isPaused: Boolean = false,
        /** Why it paused, in words the notification can show. Null unless [isPaused]. */
        val pauseReason: String? = null,
        /**
         * The most recent non-fatal problem — a failed synthesis, usually. Surfaced in the UI
         * because the alternative is a night that is silent for no visible reason.
         */
        val lastError: String? = null,
    ) : SessionState {
        val remainingEvents: List<SkyEvent>
            get() = plan.narrations.filterNot { it.objectId in completedObjectIds }
    }

    /** Something went wrong before any narration could happen. */
    data class Failed(val message: String) : SessionState
}

/**
 * A narration played on demand from a long-press, outside the night's timeline.
 *
 * Deliberately not part of [SessionState]: previewing has to work while the session is Idle, which
 * is the entire point of it — tuning a voice setting should not require starting a night and then
 * waiting out the gap to the next cue.
 */
sealed interface PreviewNarration {

    val event: SkyEvent

    /**
     * Calling Google. Worth a visible state of its own: on a cold cache this takes several seconds,
     * and a long-press that appears to do nothing for that long reads as a broken button.
     */
    data class Synthesising(override val event: SkyEvent) : PreviewNarration

    data class Speaking(override val event: SkyEvent) : PreviewNarration

    data class Failed(override val event: SkyEvent, val message: String) : PreviewNarration
}
