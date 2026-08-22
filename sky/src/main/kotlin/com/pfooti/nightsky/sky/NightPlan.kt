package com.pfooti.nightsky.sky

/** Why this object is worth mentioning right now. */
enum class EventKind {
    /** Clearing the horizon — "something is coming up in the east". */
    RISING,

    /** At its highest for the night — the "what's overhead" moment. */
    CULMINATING,

    /**
     * Past the meridian and on its way down. Note this does not imply "low": an object that
     * culminated just before the session started is descending while still near the zenith.
     */
    DESCENDING,
}

/**
 * A scheduled "narrate this now" moment. [timeUtcMillis] is wall-clock UTC so the scheduler can
 * hand it straight to a delay/alarm without thinking about ephemeris time.
 */
data class SkyEvent(
    val objectId: String,
    val displayName: String,
    val kind: EventKind,
    val timeUtcMillis: Long,
    val altitudeDegrees: Double,
    val azimuthDegrees: Double,
    /** Visual magnitude at event time (recomputed for solar-system bodies). */
    val magnitude: Double,
    /** Ranking weight used to resolve scheduling conflicts. Higher wins. */
    val score: Double,
    /** Copied from [SkyObject.spanDegrees]: how wide the pattern is, or null for a point source. */
    val spanDegrees: Double? = null,
) {
    /** Rough compass direction, for narration like "low in the south-east". */
    val compassPoint: String
        get() {
            // Offset by half a sector so each name covers the arc centred on its bearing.
            val bearing = (azimuthDegrees % 360.0 + 360.0 + 11.25) % 360.0
            return COMPASS[(bearing / 22.5).toInt() % 16]
        }

    /**
     * Which of the three altitude bands this sits in, or null near the zenith. Both
     * [positionPhrase] and [cueSlot] are built from it so the words and the lookup key can never
     * disagree about where something is.
     */
    private val altitudeBand: String?
        get() = when {
            altitudeDegrees >= OVERHEAD_DEGREES -> null
            altitudeDegrees >= 55.0 -> "high"
            altitudeDegrees >= 30.0 -> "mid"
            else -> "low"
        }

    /**
     * How a narrator would place the object in the sky. Near the zenith the azimuth stops meaning
     * anything useful — "north-northeast" is technically true and completely unhelpful when the
     * thing is 89 degrees up — so that case gets its own phrasing.
     */
    val positionPhrase: String
        get() = when (altitudeBand) {
            null -> "almost directly overhead"
            "high" -> "high in the $compassPoint"
            "mid" -> "in the $compassPoint"
            else -> "low in the $compassPoint"
        }

    /**
     * The same placement as an id: `overhead`, `high-west`, `mid-south-southeast`, `low-northeast`.
     *
     * This is the join key to a direction fixture — `fx-dir-$cueSlot` in the corpus, one of exactly
     * [ALL_CUE_SLOTS] — so the stock line the listener hears is a *lookup*, not a synthesis, and
     * stays true because it comes from the same numbers the narration does. See
     * `docs/tour-grammar.md` §2.
     *
     * A slot is a band, not a bearing: up to 25 degrees of altitude and 22.5 of azimuth. No wording
     * filed under one may be more precise than that.
     */
    val cueSlot: String
        get() = altitudeBand?.let { "$it-$compassPoint" } ?: OVERHEAD_SLOT

    /**
     * For a pattern too wide to be honestly "at" a point, the phrase that says so. Null for
     * everything else, including patterns small enough that [positionPhrase] is not a lie.
     *
     * It widens the words and never moves the anchor — see [SkyObject.spanDegrees] for why that
     * asymmetry is the honest one.
     */
    val spanPhrase: String?
        get() {
            val span = spanDegrees ?: return null
            if (span < WIDE_PATTERN_DEGREES) return null
            return if (altitudeBand == null) "spread right across the sky overhead"
            else "spread right across the $compassPoint"
        }

    companion object {
        /** Above this altitude a compass direction stops being useful. */
        const val OVERHEAD_DEGREES = 80.0

        /**
         * A pattern reaching this far cannot be placed at a point. Chosen so that the compact
         * shapes a listener pictures whole (Lyra at 7 degrees, Orion at 20) keep the point phrasing
         * and the sprawling ones (Serpens at 30, Virgo at 28) get the wide one.
         */
        const val WIDE_PATTERN_DEGREES = 20.5

        const val OVERHEAD_SLOT = "overhead"

        private val BANDS = listOf("high", "mid", "low")

        private val COMPASS = listOf(
            "north", "north-northeast", "northeast", "east-northeast",
            "east", "east-southeast", "southeast", "south-southeast",
            "south", "south-southwest", "southwest", "west-southwest",
            "west", "west-northwest", "northwest", "north-northwest",
        )

        /**
         * Every slot [cueSlot] can return, and therefore the entire direction-fixture corpus: three
         * bands across sixteen compass points, plus overhead. Forty-nine, permanently — which is
         * what makes the stock cues pre-renderable. The seeding script reads this list.
         */
        val ALL_CUE_SLOTS: List<String> =
            listOf(OVERHEAD_SLOT) + BANDS.flatMap { band -> COMPASS.map { "$band-$it" } }
    }
}

/** Tuning knobs for [SkyEngine.planNight]. Defaults aim at a suburban sky and a sleepy listener. */
data class NightPlanConfig(
    /**
     * Whether the listener is asleep or actually looking. In [ViewingMode.SLEEP] the engine skips
     * the visibility filters entirely — see [SkyEngine.planNight] — because nothing needs to be
     * *seen* for it to be worth imagining.
     */
    val mode: ViewingMode = ViewingMode.SLEEP,
    /**
     * Ignore anything that never gets this high. In stargazing mode this is about rooftops and
     * trees; in sleep mode it only keeps the narration honest about what is genuinely overhead,
     * so it can afford to be much lower.
     */
    val minAltitudeDegrees: Double = 10.0,
    /**
     * Faintest object worth narrating. Only consulted in [ViewingMode.STARGAZING]: drop to ~5 for
     * a city sky, raise to 9 for a dark site.
     */
    val magnitudeLimit: Double = 8.5,
    /** Never narrate two things closer together than this. */
    val minGapMinutes: Int = 12,
    /** Upper bound on narrations for one night, so the sky doesn't become a podcast. */
    val maxEvents: Int = 14,
    /** Sun altitude that counts as "dark enough". -12 is nautical twilight. */
    val twilightAltitudeDegrees: Double = -12.0,
    /**
     * How far ahead to look for cues. The window still ends at dawn — this only bounds the search,
     * so it is a backstop rather than a session length.
     *
     * It replaced a "stop narrating N hours after the session starts" cap measured from *now*,
     * which made a plan built in daylight collapse to nothing: at noon the cap expired hours before
     * dusk, leaving an inverted window and an empty timeline. Planning the whole night instead
     * means the app can be opened in the afternoon and still show what is coming. How *much* gets
     * said is [maxEvents]' job, which is the knob that was really doing that work anyway.
     */
    val planHorizonMillis: Long = 24 * 60 * 60 * 1000L,
    /**
     * Above this illuminated fraction, a Moon above the horizon washes out faint extended objects.
     * Only consulted in [ViewingMode.STARGAZING] — moonlight is irrelevant behind closed eyes.
     */
    val brightMoonThreshold: Double = 0.65,
    /** Altitude sampling step. 4 minutes is well inside the precision narration timing needs. */
    val sampleIntervalMinutes: Int = 4,
    /**
     * Object ids narrated on recent nights, most recent first. Without this the same handful of
     * bright objects wins every night, because the sky barely changes from one night to the next.
     */
    val recentlyNarratedIds: List<String> = emptyList(),
    /** How hard to demote a recently narrated object. 0 disables the variety pass entirely. */
    val repeatPenalty: Double = 0.35,
) {
    init {
        require(sampleIntervalMinutes > 0) { "sampleIntervalMinutes must be positive" }
        require(minGapMinutes >= 0) { "minGapMinutes must not be negative" }
        require(repeatPenalty in 0.0..1.0) { "repeatPenalty must be a 0..1 fraction" }
    }
}

/**
 * Everything the app needs for one night: when it's dark, what the Moon is doing, and the ordered
 * list of narration cues.
 */
data class NightPlan(
    val latitude: Double,
    val longitude: Double,
    /** Start of the usable window: now, or dusk if the session starts before dark. */
    val windowStartUtcMillis: Long,
    /** End of the usable window: dawn, or the session length, whichever comes first. */
    val windowEndUtcMillis: Long,
    /** False when the Sun never reaches the twilight threshold (high latitude summer). */
    val hasDarkness: Boolean,
    val moonIlluminatedFraction: Double,
    val moonAboveHorizon: Boolean,
    val events: List<SkyEvent>,
) {
    val isEmpty: Boolean get() = events.isEmpty()

    fun nextEventAfter(utcMillis: Long): SkyEvent? = events.firstOrNull { it.timeUtcMillis > utcMillis }
}
