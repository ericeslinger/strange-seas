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

        val candidates = catalog.mapNotNull { obj ->
            if (enforceVisibility && obj.magnitude > config.magnitudeLimit) return@mapNotNull null
            if (moonIsBright && obj.washesOutUnderMoon && obj.magnitude > MOON_WASHOUT_MAGNITUDE) {
                return@mapNotNull null
            }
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

        val STAR_SLOT = Body.Star1
        val STAR_SLOT_LOCK = Any()
    }
}
