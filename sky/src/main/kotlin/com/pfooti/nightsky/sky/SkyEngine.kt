package com.pfooti.nightsky.sky

import io.github.cosinekitty.astronomy.Aberration
import io.github.cosinekitty.astronomy.Body
import io.github.cosinekitty.astronomy.Direction
import io.github.cosinekitty.astronomy.Equatorial
import io.github.cosinekitty.astronomy.EquatorEpoch
import io.github.cosinekitty.astronomy.Observer
import io.github.cosinekitty.astronomy.Refraction
import io.github.cosinekitty.astronomy.Time
import io.github.cosinekitty.astronomy.Topocentric
import io.github.cosinekitty.astronomy.defineStar
import io.github.cosinekitty.astronomy.equator
import io.github.cosinekitty.astronomy.horizon
import io.github.cosinekitty.astronomy.illumination
import io.github.cosinekitty.astronomy.searchAltitude
import kotlin.math.abs
import kotlin.random.Random

/** Where the listener is. Elevation barely matters for this app but the library wants it. */
data class SiteLocation(
    val latitudeDegrees: Double,
    val longitudeDegrees: Double,
    val elevationMeters: Double = 0.0,
) {
    internal fun toObserver() = Observer(latitudeDegrees, longitudeDegrees, elevationMeters)
}

/** An object's position in the sky at one moment, in the form the UI wants. */
data class SkyPosition(
    val obj: SkyObject,
    val altitudeDegrees: Double,
    val azimuthDegrees: Double,
)

/**
 * Turns "here, tonight" into an ordered list of narration cues.
 *
 * The approach is deliberately dumb and robust: sample each object's altitude across the dark
 * window on a fixed grid, take its best moment, then pick a well-spaced subset by score. Sampling
 * sidesteps every awkward edge case in rise/set searching (circumpolar objects, objects that never
 * rise, objects that culminate in daylight) and 4-minute resolution is far finer than narration
 * timing needs.
 *
 * Instances are cheap; the class is stateless apart from the lock guarding Astronomy Engine's
 * global star slots.
 */
class SkyEngine(private val catalog: List<SkyObject> = SkyCatalog.ALL) {

    /**
     * Constellations and asterisms, which anchor tours and are **never ordinary candidates**. A
     * shape is what a tour is built on, not one more thing competing for a slot in a list — so the
     * untoured plan cannot see them at all and is unchanged by their presence in the catalogue.
     */
    private val patterns: List<SkyObject> = catalog.filter { it.kind.isPattern }

    /** Everything that can be narrated on its own. */
    private val singles: List<SkyObject> = catalog.filter { !it.kind.isPattern }

    fun planNight(
        site: SiteLocation,
        startUtcMillis: Long,
        config: NightPlanConfig = NightPlanConfig(),
    ): NightPlan {
        val observer = site.toObserver()
        val start = Time.fromMillisecondsSince1970(startUtcMillis)
        val twilight = config.twilightAltitudeDegrees

        // If the Sun is already low enough we can start right now; otherwise wait for dusk.
        val sunAltitudeNow = sunAltitude(site, startUtcMillis)
        val windowStart: Time? =
            if (sunAltitudeNow <= twilight) start
            else searchAltitude(Body.Sun, observer, Direction.Set, start, SEARCH_LIMIT_DAYS, twilight)

        val dawn: Time? = windowStart?.let {
            searchAltitude(Body.Sun, observer, Direction.Rise, it, SEARCH_LIMIT_DAYS, twilight)
        }

        if (windowStart == null || dawn == null) {
            // No astronomical night within the search horizon: nothing to narrate.
            return NightPlan(
                latitude = site.latitudeDegrees,
                longitude = site.longitudeDegrees,
                windowStartUtcMillis = startUtcMillis,
                windowEndUtcMillis = startUtcMillis,
                hasDarkness = false,
                moonIlluminatedFraction = illumination(Body.Moon, start).phaseFraction,
                moonAboveHorizon = solarSystemHorizon(Body.Moon, observer, start).altitude > 0.0,
                events = emptyList(),
            )
        }

        // Dawn, unless that is further off than we are willing to plan for. The horizon is measured
        // from now rather than from dusk on purpose: it is a bound on how far ahead to look, not on
        // how long the night runs.
        val horizonMillis = startUtcMillis + config.planHorizonMillis
        val windowEndMillis = minOf(dawn.toMillisecondsSince1970(), horizonMillis)
        val windowStartMillis = windowStart.toMillisecondsSince1970()

        val moonIllumination = illumination(Body.Moon, windowStart).phaseFraction
        val samples = sampleTimes(windowStartMillis, windowEndMillis, config.sampleIntervalMinutes)
        val moonAboveHorizon = samples.any { solarSystemHorizon(Body.Moon, observer, it).altitude > 0.0 }

        val emptyPlan = NightPlan(
            latitude = site.latitudeDegrees,
            longitude = site.longitudeDegrees,
            windowStartUtcMillis = windowStartMillis,
            windowEndUtcMillis = maxOf(windowStartMillis, windowEndMillis),
            hasDarkness = true,
            moonIlluminatedFraction = moonIllumination,
            moonAboveHorizon = moonAboveHorizon,
            events = emptyList(),
        )
        if (samples.size < 2) return emptyPlan

        // Visibility filters exist to stop the app pointing at something the listener cannot see.
        // With their eyes closed that concern evaporates: a tenth-magnitude galaxy under a full
        // Moon is exactly as imaginable as Vega. Sleep mode therefore keeps only the altitude
        // floor, which is what makes the narration true rather than visible.
        val enforceVisibility = config.mode == ViewingMode.STARGAZING
        val moonIsBright = enforceVisibility &&
            moonAboveHorizon &&
            moonIllumination >= config.brightMoonThreshold

        fun visible(obj: SkyObject): Boolean {
            if (enforceVisibility && obj.magnitude > config.magnitudeLimit) return false
            if (moonIsBright && obj.washesOutUnderMoon && obj.magnitude > MOON_WASHOUT_MAGNITUDE) {
                return false
            }
            return true
        }

        if (config.tour.enabled) {
            return emptyPlan.copy(
                events = scheduleTours(
                    pool = singles.filter(::visible),
                    shapes = patterns.filter(::visible),
                    observer = observer,
                    windowStartMillis = windowStartMillis,
                    windowEndMillis = windowEndMillis,
                    config = config,
                )
            )
        }

        val candidates = singles.filter(::visible).mapNotNull { obj ->
            bestMoment(obj, observer, samples, config)
        }

        return emptyPlan.copy(events = schedule(candidates, config))
    }

    /** Everything in the catalog that is currently above the horizon, highest first. */
    fun visibleNow(
        site: SiteLocation,
        utcMillis: Long,
        minAltitudeDegrees: Double = 0.0,
    ): List<SkyPosition> {
        val observer = site.toObserver()
        val time = Time.fromMillisecondsSince1970(utcMillis)
        return catalog.map { obj ->
            val hor = positionOf(obj, observer, time)
            SkyPosition(obj, hor.altitude, hor.azimuth)
        }
            .filter { it.altitudeDegrees >= minAltitudeDegrees }
            .sortedByDescending { it.altitudeDegrees }
    }

    /** Position of a single object at a single moment. */
    fun positionOf(obj: SkyObject, site: SiteLocation, utcMillis: Long): SkyPosition {
        val hor = positionOf(obj, site.toObserver(), Time.fromMillisecondsSince1970(utcMillis))
        return SkyPosition(obj, hor.altitude, hor.azimuth)
    }

    /**
     * Geometric (unrefracted) altitude of the Sun, which is how twilight thresholds are defined.
     * Useful for a "narration starts in 40 minutes" countdown before dusk.
     *
     * This deliberately skips refraction: the library clamps its refraction correction near the
     * horizon, so an apparent altitude would sit about half a degree above the geometric one all
     * the way down and would disagree with the dusk search by a couple of minutes.
     */
    fun sunAltitude(site: SiteLocation, utcMillis: Long): Double {
        val observer = site.toObserver()
        val time = Time.fromMillisecondsSince1970(utcMillis)
        return solarSystemHorizon(Body.Sun, observer, time, Refraction.None).altitude
    }

    // --- internals -------------------------------------------------------------------------

    private fun positionOf(obj: SkyObject, observer: Observer, time: Time): Topocentric =
        if (obj.isFixed) {
            val eq = fixedEquatorial(obj, observer, time)
            horizon(time, observer, eq.ra, eq.dec, Refraction.Normal)
        } else {
            solarSystemHorizon(obj.body!!, observer, time)
        }

    /**
     * Walks an object across the dark window and turns its best sample into a cue.
     *
     * A peak in the interior of the window is a culmination. A peak pinned to the last sample means
     * the object is still climbing when the window closes, so the interesting moment is when it
     * first clears the altitude floor. A peak pinned to the first sample means we caught it on the
     * way down.
     */
    private fun bestMoment(
        obj: SkyObject,
        observer: Observer,
        samples: List<Time>,
        config: NightPlanConfig,
    ): SkyEvent? {
        // Fixed objects barely move in equatorial coordinates over one night, so resolve their
        // apparent RA/Dec once and then only do cheap horizon trig per sample.
        val fixedEq = if (obj.isFixed) fixedEquatorial(obj, observer, samples[samples.size / 2]) else null

        var peakIndex = -1
        var peak: Topocentric? = null
        val horizons = ArrayList<Topocentric>(samples.size)
        for ((i, t) in samples.withIndex()) {
            val hor = if (fixedEq != null) {
                horizon(t, observer, fixedEq.ra, fixedEq.dec, Refraction.Normal)
            } else {
                solarSystemHorizon(obj.body!!, observer, t)
            }
            horizons += hor
            if (peak == null || hor.altitude > peak.altitude) {
                peak = hor
                peakIndex = i
            }
        }
        val best = peak ?: return null
        if (best.altitude < config.minAltitudeDegrees) return null

        val kind: EventKind
        val index: Int
        when (peakIndex) {
            samples.lastIndex -> {
                // Still rising at the end of the window: cue it as it clears the floor.
                kind = EventKind.RISING
                index = horizons.indexOfFirst { it.altitude >= config.minAltitudeDegrees }
                    .takeIf { it >= 0 } ?: peakIndex
            }
            0 -> {
                kind = EventKind.DESCENDING
                index = 0
            }
            else -> {
                kind = EventKind.CULMINATING
                index = peakIndex
            }
        }

        val at = samples[index]
        val hor = horizons[index]
        val magnitude = if (obj.isFixed) {
            obj.magnitude
        } else {
            runCatching { illumination(obj.body!!, at).mag }.getOrDefault(obj.magnitude)
        }

        val altitudeScore = (best.altitude / 90.0).coerceIn(0.0, 1.0)
        val kindBonus = when (kind) {
            EventKind.CULMINATING -> 0.05
            EventKind.RISING -> 0.02
            EventKind.DESCENDING -> 0.0
        }
        // How high something is matters a great deal when you are looking at it and very little
        // when you are imagining it, so sleep mode leans almost entirely on how evocative the
        // object is.
        val appealWeight = if (config.mode == ViewingMode.SLEEP) 0.85 else 0.6

        return SkyEvent(
            objectId = obj.id,
            displayName = obj.displayName,
            kind = kind,
            timeUtcMillis = at.toMillisecondsSince1970(),
            altitudeDegrees = hor.altitude,
            azimuthDegrees = hor.azimuth,
            magnitude = magnitude,
            score = (appealWeight * obj.appeal + (1.0 - appealWeight) * altitudeScore + kindBonus) *
                repeatFactor(obj, config),
            spanDegrees = obj.spanDegrees,
        )
    }

    /**
     * Demotes objects narrated on recent nights so a week of listening isn't a week of Vega.
     * Last night's object takes the full penalty; one at the far end of the history takes almost
     * none, which lets objects rotate back in over time.
     */
    private fun repeatFactor(obj: SkyObject, config: NightPlanConfig): Double {
        val history = config.recentlyNarratedIds
        if (history.isEmpty() || config.repeatPenalty == 0.0) return 1.0
        val position = history.indexOf(obj.id)
        if (position < 0) return 1.0
        val recency = 1.0 - position.toDouble() / history.size
        return 1.0 - config.repeatPenalty * recency
    }

    /** Greedy best-first selection subject to the spacing and count limits. */
    private fun schedule(candidates: List<SkyEvent>, config: NightPlanConfig): List<SkyEvent> {
        val gapMillis = config.minGapMinutes * 60_000L
        val chosen = ArrayList<SkyEvent>(config.maxEvents)
        for (candidate in candidates.sortedWith(compareByDescending<SkyEvent> { it.score }.thenBy { it.objectId })) {
            if (chosen.size >= config.maxEvents) break
            val crowded = chosen.any { abs(it.timeUtcMillis - candidate.timeUtcMillis) < gapMillis }
            if (!crowded) chosen += candidate
        }
        return chosen.sortedBy { it.timeUtcMillis }
    }

    /**
     * The tour grammar (`docs/tour-grammar.md`): an opening, then neighbourhoods.
     *
     * This inverts what [schedule] optimises for, and the inversion is the point. [schedule] gives
     * every object its own finest hour and spreads the result thin, which is the right answer for a
     * plan somebody reads. A listener falls asleep inside this one — most nights nobody hears tour
     * three — so it instead **walks the night forward** and takes the best neighbourhood available
     * *now*, spending the early hours on the best sky there is rather than saving it for 3 a.m.
     *
     * Two silences, never one: [TourConfig.withinTourGapMinutes] inside a tour and
     * [TourConfig.betweenTourGapMinutes] between them. [NightPlanConfig.minGapMinutes] and
     * [NightPlanConfig.maxEvents] are not consulted here; they describe a list, and this is not one.
     */
    private fun scheduleTours(
        pool: List<SkyObject>,
        shapes: List<SkyObject>,
        observer: Observer,
        windowStartMillis: Long,
        windowEndMillis: Long,
        config: NightPlanConfig,
    ): List<SkyEvent> {
        val tour = config.tour
        val fixture = tour.nominalFixtureSeconds * 1000L
        val narration = tour.nominalNarrationSeconds * 1000L
        val within = tour.withinTourGapMinutes * 60_000L
        val between = tour.betweenTourGapMinutes * 60_000L
        val hold = tour.holdGapSeconds * 1000L
        val seed = tourSeed(windowStartMillis, observer)

        val events = ArrayList<SkyEvent>()
        var cursor = windowStartMillis

        events += fixtureCue(Fixtures.OPENING, CueRole.OPENING, cursor, tourIndex = null)
        cursor += fixture + tour.openingGapMinutes * 60_000L

        val spentObjects = HashSet<String>()
        val spentShapes = HashSet<String>()

        // Two counters, because an interlude is a segment of the night in its own right and not
        // the front porch of the tour after it. Grouping it with that tour would put a
        // between-tours silence *inside* a tour, which is exactly the confusion two gaps exist to
        // prevent.
        var segment = 0
        var tours = 0
        while (tours < tour.maxTours) {
            if (tour.interludeEveryNTours > 0 && tours > 0 && tours % tour.interludeEveryNTours == 0) {
                val after = appendInterlude(
                    events, pool, spentObjects, observer, cursor, windowEndMillis, config, seed, segment,
                )
                if (after != null) {
                    cursor = after
                    segment++
                }
            }

            // The head of a tour is fixed-length — direction, music, settle — so the anchor's
            // narration time is known before the anchor is chosen, which is what lets us choose it
            // by where it will actually be rather than where it was at its peak.
            val anchorTime = cursor + fixture + hold + fixture
            if (anchorTime + narration > windowEndMillis) break

            val anchor = pickAnchor(shapes, spentShapes, observer, anchorTime, config, seed) ?: break
            spentShapes += anchor.id

            val anchorCue = objectCue(anchor, observer, anchorTime, CueRole.ANCHOR, segment, config, seed)
            // The direction fixture carries the anchor's position, so its cue slot *is* the
            // anchor's: one lookup, no chance of the stock line disagreeing with the narration it
            // introduces. Seventy seconds of sky rotation is 0.3 degrees against a 22.5 degree band.
            events += fixtureCue(
                Fixtures.direction(anchorCue.cueSlot), CueRole.DIRECTION, cursor, segment, anchorCue,
            )
            events += fixtureCue(Fixtures.SETTLE, CueRole.SETTLE, cursor + fixture + hold, segment, anchorCue)
            events += anchorCue

            var t = anchorTime + narration
            var placed = 0
            val members = pool
                .asSequence()
                .filter { it.constellation == anchor.constellation && it.id !in spentObjects }
                .sortedByDescending { candidateScore(it, config, seed) }
                .iterator()
            while (placed < tour.objectsPerTour - 1 && members.hasNext()) {
                val member = members.next()
                val transitionTime = t + within
                val memberTime = transitionTime + fixture
                if (memberTime + narration > windowEndMillis) break
                // THE trap in this whole design: a member is spoken up to half an hour after the
                // moment that ranked it, by which point the sky has turned seven degrees. Its
                // position is therefore computed at the time it is actually spoken, and it is
                // dropped if it has fallen through the floor by its turn. Reusing the peak would
                // produce a cue that is simply false.
                val cue = objectCue(member, observer, memberTime, CueRole.MEMBER, segment, config, seed)
                if (cue.altitudeDegrees < config.minAltitudeDegrees) continue

                events += fixtureCue(
                    Fixtures.TRANSITION_WITHIN, CueRole.TRANSITION, transitionTime, segment, cue,
                )
                events += cue
                spentObjects += member.id
                t = memberTime + narration
                placed++
            }

            val releaseTime = t + within
            if (releaseTime + fixture > windowEndMillis) break
            events += fixtureCue(Fixtures.RELEASE, CueRole.RELEASE, releaseTime, segment, anchorCue)
            cursor = releaseTime + fixture + between
            segment++
            tours++
        }

        return events.sortedBy { it.timeUtcMillis }
    }

    /** One planet, alone, between tours. Returns the new cursor, or null if nothing was placed. */
    private fun appendInterlude(
        events: MutableList<SkyEvent>,
        pool: List<SkyObject>,
        spentObjects: MutableSet<String>,
        observer: Observer,
        cursor: Long,
        windowEndMillis: Long,
        config: NightPlanConfig,
        seed: Long,
        index: Int,
    ): Long? {
        val tour = config.tour
        val fixture = tour.nominalFixtureSeconds * 1000L
        val narration = tour.nominalNarrationSeconds * 1000L
        val at = cursor + fixture + tour.holdGapSeconds * 1000L + fixture
        if (at + narration > windowEndMillis) return null

        val wanderer = pool
            .filter { it.kind == ObjectKind.PLANET || it.kind == ObjectKind.MOON }
            .filter { it.id !in spentObjects }
            .filter { positionOf(it, observer, Time.fromMillisecondsSince1970(at)).altitude >= config.minAltitudeDegrees }
            .maxByOrNull { candidateScore(it, config, seed) }
            ?: return null

        val cue = objectCue(wanderer, observer, at, CueRole.INTERLUDE, index, config, seed)
        events += fixtureCue(Fixtures.direction(cue.cueSlot), CueRole.DIRECTION, cursor, index, cue)
        events += fixtureCue(Fixtures.SETTLE, CueRole.SETTLE, cursor + fixture + tour.holdGapSeconds * 1000L, index, cue)
        events += cue
        spentObjects += wanderer.id
        return at + narration + tour.betweenTourGapMinutes * 60_000L
    }

    /**
     * The best-placed shape that has not been visited tonight and still has something inside it.
     *
     * A shape with no available members is not a tour, it is one narration with a long silence
     * after it, so it is passed over in favour of one that is.
     */
    private fun pickAnchor(
        shapes: List<SkyObject>,
        spentShapes: Set<String>,
        observer: Observer,
        atMillis: Long,
        config: NightPlanConfig,
        seed: Long,
    ): SkyObject? {
        val time = Time.fromMillisecondsSince1970(atMillis)
        return shapes
            .filter { it.id !in spentShapes }
            .filter { positionOf(it, observer, time).altitude >= config.minAltitudeDegrees }
            .maxByOrNull { candidateScore(it, config, seed) }
    }

    /** A cue for a real object, positioned at the moment it will actually be spoken. */
    private fun objectCue(
        obj: SkyObject,
        observer: Observer,
        atMillis: Long,
        role: CueRole,
        tourIndex: Int,
        config: NightPlanConfig,
        seed: Long,
    ): SkyEvent {
        val time = Time.fromMillisecondsSince1970(atMillis)
        val hor = positionOf(obj, observer, time)
        val magnitude = if (obj.isFixed) {
            obj.magnitude
        } else {
            runCatching { illumination(obj.body!!, time).mag }.getOrDefault(obj.magnitude)
        }
        return SkyEvent(
            objectId = obj.id,
            displayName = obj.displayName,
            kind = trendAt(obj, observer, atMillis),
            timeUtcMillis = atMillis,
            altitudeDegrees = hor.altitude,
            azimuthDegrees = hor.azimuth,
            magnitude = magnitude,
            score = candidateScore(obj, config, seed),
            spanDegrees = obj.spanDegrees,
            role = role,
            tourIndex = tourIndex,
        )
    }

    /**
     * A cue for stock text. [about] is the object the words describe, whose position the fixture
     * borrows — a direction cue that did not carry the anchor's az/alt could not name its own slot.
     *
     * [SkyEvent.displayName] is the fixture id rather than a pretty label: what to *show* for a
     * fixture is a decision for whatever is doing the showing, and inventing a name here would make
     * it in the wrong module.
     */
    private fun fixtureCue(
        id: String,
        role: CueRole,
        atMillis: Long,
        tourIndex: Int?,
        about: SkyEvent? = null,
    ) = SkyEvent(
        objectId = id,
        displayName = id,
        kind = about?.kind ?: EventKind.CULMINATING,
        timeUtcMillis = atMillis,
        altitudeDegrees = about?.altitudeDegrees ?: 0.0,
        azimuthDegrees = about?.azimuthDegrees ?: 0.0,
        magnitude = about?.magnitude ?: 0.0,
        score = about?.score ?: 0.0,
        spanDegrees = about?.spanDegrees,
        role = role,
        tourIndex = tourIndex,
    )

    /**
     * Rising, culminating or descending, read off the altitude ten minutes either side of the cue.
     * More honest than the sampled version for a tour, where the moment is chosen by the grammar
     * rather than by the object's own peak.
     */
    private fun trendAt(obj: SkyObject, observer: Observer, atMillis: Long): EventKind {
        val before = positionOf(obj, observer, Time.fromMillisecondsSince1970(atMillis - TREND_WINDOW)).altitude
        val after = positionOf(obj, observer, Time.fromMillisecondsSince1970(atMillis + TREND_WINDOW)).altitude
        return when {
            after > before + TREND_EPSILON -> EventKind.RISING
            before > after + TREND_EPSILON -> EventKind.DESCENDING
            else -> EventKind.CULMINATING
        }
    }

    /**
     * How much this object wants to be next, before anything about *when* is considered.
     *
     * Appeal, the existing recent-nights penalty, and a date-seeded nudge. The nudge is what stops
     * a fortnight of identical tours from an almost identical sky — and it is *seeded* rather than
     * random because a plan that cannot be regenerated from (date, place, history) cannot be
     * pre-rendered against and cannot be resumed. Same night asked twice, same tours.
     */
    private fun candidateScore(obj: SkyObject, config: NightPlanConfig, seed: Long): Double =
        obj.appeal * repeatFactor(obj, config) * nudge(obj.id, seed, config.tour.jitter)

    private fun nudge(id: String, seed: Long, amount: Double): Double {
        if (amount == 0.0) return 1.0
        val random = Random(seed * 31L + id.hashCode().toLong())
        return 1.0 + amount * (random.nextDouble() * 2.0 - 1.0)
    }

    /**
     * One number per night per place. The day index of the dark window's start, so it turns over
     * with the night rather than with UTC midnight in the middle of one.
     */
    private fun tourSeed(windowStartMillis: Long, observer: Observer): Long {
        val day = Math.floorDiv(windowStartMillis, 86_400_000L)
        val place = (observer.latitude * 100).toLong() * 1_000L + (observer.longitude * 100).toLong()
        return day * 1_000_003L + place
    }

    private fun solarSystemHorizon(
        body: Body,
        observer: Observer,
        time: Time,
        refraction: Refraction = Refraction.Normal,
    ): Topocentric {
        val eq = equator(body, time, observer, EquatorEpoch.OfDate, Aberration.Corrected)
        return horizon(time, observer, eq.ra, eq.dec, refraction)
    }

    /**
     * Astronomy Engine models fixed objects by binding RA/Dec to one of eight process-global star
     * slots, so every use has to be serialised. See `astronomy/README.md`.
     */
    private fun fixedEquatorial(obj: SkyObject, observer: Observer, time: Time): Equatorial =
        synchronized(STAR_SLOT_LOCK) {
            defineStar(STAR_SLOT, obj.raHours!!, obj.decDegrees!!, FIXED_OBJECT_DISTANCE_LY)
            equator(STAR_SLOT, time, observer, EquatorEpoch.OfDate, Aberration.Corrected)
        }

    private fun sampleTimes(startMillis: Long, endMillis: Long, stepMinutes: Int): List<Time> {
        if (endMillis <= startMillis) return emptyList()
        val stepMillis = stepMinutes * 60_000L
        val times = ArrayList<Time>(((endMillis - startMillis) / stepMillis).toInt() + 2)
        var t = startMillis
        while (t < endMillis) {
            times += Time.fromMillisecondsSince1970(t)
            t += stepMillis
        }
        times += Time.fromMillisecondsSince1970(endMillis)
        return times
    }

    private companion object {
        /** How far ahead to look for dusk/dawn. More than a day covers "started the app at noon". */
        const val SEARCH_LIMIT_DAYS = 1.5

        /** Any distance works for objects treated as infinitely far; this just has to be large. */
        const val FIXED_OBJECT_DISTANCE_LY = 1000.0

        /** Deep-sky objects fainter than this are hopeless under a bright Moon. */
        const val MOON_WASHOUT_MAGNITUDE = 6.0

        /** How far either side of a tour cue to look when deciding which way it is going. */
        const val TREND_WINDOW = 10 * 60_000L

        /** Altitude change smaller than this is a culmination, not a direction. */
        const val TREND_EPSILON = 0.05

        val STAR_SLOT = Body.Star1
        val STAR_SLOT_LOCK = Any()
    }
}
