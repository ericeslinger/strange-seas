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
 * What a cue is *for* — its place in the tour grammar (`docs/tour-grammar.md` §1).
 *
 * Everything but [SOLO] and the narration roles names a **fixture**: stock text that is not about a
 * sky object, whose [SkyEvent.objectId] is the fixture id the app looks its variants up by. The
 * position on such a cue is the anchor's, because the anchor is what the words describe.
 */
enum class CueRole {
    /** A single narration with nothing around it: the pre-tour plan, and still the default. */
    SOLO,

    /** `fx-open` — the session's welcome, once, before anything else. */
    OPENING,

    /** `fx-dir-<cueSlot>` — points the mind's eye at where the anchor will be. */
    DIRECTION,

    /** `fx-settle` — the beat between "go there" and "here is what it is". */
    SETTLE,

    /** The constellation itself: the shape a tour is built on. */
    ANCHOR,

    /** `fx-transition-<relation>` — "closer in, near its western shoulder…". */
    TRANSITION,

    /** Something inside the anchor's shape. */
    MEMBER,

    /** `fx-release` — ends the tour and gives the sky back. */
    RELEASE,

    /** A planet between tours. A wanderer belongs to no shape, so it gets no members. */
    INTERLUDE,
    ;

    /** True when the text is stock rather than written about an object. */
    val isFixture: Boolean
        get() = this == OPENING || this == DIRECTION || this == SETTLE ||
            this == TRANSITION || this == RELEASE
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
    /**
     * Its job in the night. [CueRole.SOLO] is the pre-tour plan and remains the default, so nothing
     * that predates the tour grammar has to know about it.
     */
    val role: CueRole = CueRole.SOLO,
    /** Which tour this belongs to, counting from 0. Null for [CueRole.SOLO] and the opening. */
    val tourIndex: Int? = null,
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
        get() = Fixtures.phrase(cueSlot)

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

/**
 * The fixture ids the engine emits, and therefore the manifest of the stock corpus
 * (`docs/tour-grammar.md` §2). Fifty-five objects: forty-nine directions and six singletons.
 *
 * The phrasings of each live on the scripts' existing `variant` field, so choosing one is the same
 * on-device choice the app already makes between two narrations of the same star.
 */
object Fixtures {
    const val OPENING = "fx-open"
    const val SETTLE = "fx-settle"
    const val RELEASE = "fx-release"

    /**
     * Only one relation exists while tours are the sole structure: everything in a tour is inside
     * the anchor's shape. `fx-transition-nearby` and `-elsewhere` arrive with N11's angular
     * separation util, which is what can tell the difference.
     */
    const val TRANSITION_WITHIN = "fx-transition-within"

    /** The direction cue for a cue slot: `fx-dir-high-west`. */
    fun direction(cueSlot: String): String = "fx-dir-$cueSlot"

    /**
     * The words a slot stands for. [SkyEvent.positionPhrase] *is* this function, so the wording a
     * narration uses and the wording a stock clip was written to are the same string by
     * construction rather than by agreement.
     */
    fun phrase(cueSlot: String): String = when {
        cueSlot == SkyEvent.OVERHEAD_SLOT -> "almost directly overhead"
        cueSlot.startsWith("high-") -> "high in the ${cueSlot.removePrefix("high-")}"
        cueSlot.startsWith("mid-") -> "in the ${cueSlot.removePrefix("mid-")}"
        cueSlot.startsWith("low-") -> "low in the ${cueSlot.removePrefix("low-")}"
        else -> error("not a cue slot: $cueSlot")
    }

    /** Every fixture id there will ever be, for seeding and for the pre-render's work list. */
    val ALL: List<String> =
        listOf(OPENING, SETTLE, RELEASE, TRANSITION_WITHIN) + SkyEvent.ALL_CUE_SLOTS.map(::direction)

    /**
     * One fixture as the corpus needs it: an id, the family it belongs to, a label for the console,
     * and the brief a writer works from. The brief lives here because it is a property of the slot
     * rather than of any one phrasing — every variant of `fx-dir-high-west` is written to the same
     * instruction, and that instruction is also what the direction lint checks against.
     */
    data class Spec(
        val id: String,
        val family: String,
        val displayName: String,
        val brief: String,
    )

    /**
     * What the band actually means, for whoever is writing the clip.
     *
     * The phrase alone leaves a hole: `mid-north` reads "in the north" and says nothing at
     * all about height, so a writer fills it — and the first real batch filled it with
     * "low" twenty-eight times, for a band that starts a third of the way up the sky. This
     * is guidance for the writer and never text for the listener; the clip itself still may
     * not be more precise than the band.
     */
    private fun bandGloss(cueSlot: String): String = when {
        cueSlot == SkyEvent.OVERHEAD_SLOT -> "the very top of the sky, where a compass direction " +
            "stops meaning anything"
        cueSlot.startsWith("high-") -> "well up, most of the way from the horizon to straight " +
            "overhead, but not the top itself"
        cueSlot.startsWith("mid-") -> "about halfway up — a third to two thirds of the way " +
            "from the horizon to the top"
        else -> "well down toward the horizon, though never touching it"
    }

    /** The whole stock corpus as rows, for seeding `catalogObjects/`. */
    val CATALOG: List<Spec> = buildList {
        add(
            Spec(
                OPENING, "opening", "Opening",
                "The session's welcome, over music, to someone whose eyes are already closed. " +
                    "Names no object, constellation, season, hemisphere or hour: it is played on a " +
                    "night nobody has chosen yet, from a place nobody has chosen yet. Ends outward.",
            )
        )
        add(
            Spec(
                SETTLE, "settle", "Settle",
                "The beat between \"go there\" and \"here is what it is\". Two or three words, and a " +
                    "statement rather than a question — a question asks a half-asleep listener for " +
                    "an answer, which is the opposite of the job.",
            )
        )
        add(
            Spec(
                TRANSITION_WITHIN, "transition", "Transition — inside the shape",
                "Moves from the constellation to something inside it: closer in, further along. " +
                    "Says nothing about direction or distance, because it is read before objects " +
                    "it cannot know.",
            )
        )
        add(
            Spec(
                RELEASE, "release", "Release",
                "Ends a tour and gives the sky back. Promises nothing about what comes next; the " +
                    "listener may not be awake for it.",
            )
        )
        for (slot in SkyEvent.ALL_CUE_SLOTS) {
            add(
                Spec(
                    direction(slot), "direction", "Direction — ${phrase(slot)}",
                    "Turns the mind's eye to a place ${phrase(slot)} — ${bandGloss(slot)}. Nothing " +
                        "in the writing may be more precise than that band — up to 25 degrees of " +
                        "altitude and 22.5 of azimuth — so no numbers, no degrees, no rooftops, no " +
                        "named object.",
                )
            )
        }
    }
}

/**
 * How a night is assembled out of tours: an opening, then neighbourhoods of three to five things
 * with long silences between them. See `docs/tour-grammar.md` — this is that grammar as numbers.
 *
 * [enabled] is false, so the engine plans exactly as it did before this existed. It flips when the
 * fixture corpus is written and the app knows how to speak one (PLAN N13 step 7); until then the
 * path is exercised by `:sky:test` and `:sky:previewNights -Ptours=true`.
 */
data class TourConfig(
    val enabled: Boolean = false,
    /** Anchor plus members, so 4 is the shape and three things inside it. */
    val objectsPerTour: Int = 4,
    /**
     * Silence between two narrations *inside* one neighbourhood. The density control, half of it.
     */
    val withinTourGapMinutes: Int = 3,
    /**
     * Silence between one neighbourhood and the next — the other half, and deliberately a second
     * number rather than a reuse of the first.
     *
     * [NightPlanConfig.minGapMinutes] must never be overloaded to mean both. One number cannot say
     * "close together, then far apart", which is the entire idea; a single knob would collapse the
     * grammar back into the evenly-spread list it replaced.
     */
    val betweenTourGapMinutes: Int = 8,
    /** Music alone between the direction cue and the settle, while the mind's eye travels. */
    val holdGapSeconds: Int = 60,
    /** Music alone between the opening and the first tour. */
    val openingGapMinutes: Int = 4,
    /** A planet gets a solo every this many tours. 0 turns interludes off. */
    val interludeEveryNTours: Int = 3,
    /**
     * Backstop on tours per night, not a session length: a night ends at dawn or when the listener
     * stops it. [NightPlanConfig.maxEvents] is not consulted on this path — it caps a list, and this
     * is not a list.
     */
    val maxTours: Int = 24,
    /**
     * What one narration is assumed to take, for laying the timeline out. An estimate, not a
     * promise: the engine has no text and therefore no duration. The app waits on absolute times, so
     * a clip that overruns just starts the next cue a little late, which the gaps absorb.
     */
    val nominalNarrationSeconds: Int = 100,
    /** The same estimate for a stock clip, which is a sentence. */
    val nominalFixtureSeconds: Int = 10,
    /**
     * How far a date-seeded coin-flip may move a candidate's score, as a fraction. Variety without
     * abandoning the ranking — and *seeded*, so the same night asked twice gives the same tours.
     * A plan that cannot be regenerated cannot be pre-rendered against.
     */
    val jitter: Double = 0.15,
) {
    init {
        require(objectsPerTour >= 1) { "objectsPerTour must be at least 1" }
        require(withinTourGapMinutes >= 0) { "withinTourGapMinutes must not be negative" }
        require(betweenTourGapMinutes >= 0) { "betweenTourGapMinutes must not be negative" }
        require(maxTours >= 0) { "maxTours must not be negative" }
        require(jitter in 0.0..1.0) { "jitter is a 0..1 fraction" }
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
    /**
     * Upper bound on narrations for one night, so the sky doesn't become a podcast. Applies to the
     * untoured plan only; a night of tours is bounded by [TourConfig.maxTours] and by dawn.
     */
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
    /** The tour grammar, off by default. See [TourConfig]. */
    val tour: TourConfig = TourConfig(),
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

    /**
     * The cues that are *about something* — the anchors, members, interludes and untoured solos,
     * without the stock text between them.
     *
     * Everything the app keys by object id wants this rather than [events]: an object is narrated
     * at most once a night, so those ids are unique, while `fx-settle` appears in every tour. A set
     * of "already narrated" object ids built from [events] would mark every later settle done the
     * first time one played, and a list keyed by object id would have duplicate keys. This is the
     * one-line answer to both: **a fixture is not an object, and the object-keyed bookkeeping is
     * about objects.**
     */
    val narrations: List<SkyEvent> get() = events.filterNot { it.role.isFixture }

    fun nextEventAfter(utcMillis: Long): SkyEvent? = events.firstOrNull { it.timeUtcMillis > utcMillis }
}
