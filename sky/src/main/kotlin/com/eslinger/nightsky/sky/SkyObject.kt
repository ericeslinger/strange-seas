package com.eslinger.nightsky.sky

import io.github.cosinekitty.astronomy.Body

/** Broad categories, mostly so narration and UI can talk about objects differently. */
enum class ObjectKind {
    MOON,
    PLANET,
    STAR,
    DEEP_SKY,
}

/**
 * One thing the app might narrate.
 *
 * Solar-system objects carry a [body] and let Astronomy Engine supply their position. Everything
 * else is fixed on the celestial sphere and carries J2000 [raHours] / [decDegrees], which
 * [SkyEngine] binds to a star slot at plan time.
 *
 * [id] is the stable key used to find the narration audio in `app/src/main/assets/narration/`, so
 * renaming one orphans its clip.
 */
data class SkyObject(
    val id: String,
    val displayName: String,
    val kind: ObjectKind,
    /** Nominal visual magnitude. Solar-system magnitudes are recomputed per event. */
    val magnitude: Double,
    val body: Body? = null,
    /** J2000 right ascension in sidereal hours (0..24). Fixed objects only. */
    val raHours: Double? = null,
    /** J2000 declination in degrees (-90..+90). Fixed objects only. */
    val decDegrees: Double? = null,
    val constellation: String? = null,
    /**
     * Hand-tuned 0..1 weight for "how much does a half-asleep listener care about this".
     * Breaks ties when several objects are well placed at the same moment.
     */
    val appeal: Double = 0.5,
    /** Faint extended objects are lost under a bright Moon; point sources mostly survive it. */
    val washesOutUnderMoon: Boolean = kind == ObjectKind.DEEP_SKY,
) {
    init {
        require((body != null) != (raHours != null)) {
            "$id must have either a Body (solar system) or J2000 coordinates (fixed), not both"
        }
        if (raHours != null) {
            require(raHours in 0.0..24.0) { "$id: raHours=$raHours out of range" }
            require(decDegrees != null && decDegrees in -90.0..90.0) { "$id: bad declination" }
        }
    }

    val isFixed: Boolean get() = body == null
}
