package com.pfooti.nightsky.sky

import io.github.cosinekitty.astronomy.Body

/** Broad categories, mostly so narration and UI can talk about objects differently. */
enum class ObjectKind {
    MOON,
    PLANET,
    STAR,
    DEEP_SKY,

    /**
     * A named pattern rather than a thing: Orion, Lyra. It is the *anchor* of a tour
     * (`docs/tour-grammar.md`) — "here is the shape, now closer in" — so the engine has to be able
     * to plan one, which is why these two kinds finally exist here and not only in
     * `catalogObjects/`.
     */
    CONSTELLATION,

    /** A pattern that is not one of the 88: the Big Dipper, the Summer Triangle. */
    ASTERISM,
    ;

    /** Patterns are extended; everything else is treated as a point. See [SkyObject.spanDegrees]. */
    val isPattern: Boolean get() = this == CONSTELLATION || this == ASTERISM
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
     * How far a pattern reaches from the position given, in degrees. Null for point sources.
     *
     * It never moves the anchor — the anchor is the brightness-weighted centroid the importer
     * computes, and that is what the altitude floor and the direction cue are both measured
     * against. All this does is let narration widen the *phrase*: "spread right across the west"
     * rather than "in the west". Saying a 25-degree shape is at a point would be false in a way
     * the listener can check; moving the point to compensate would be false in a way they cannot.
     */
    val spanDegrees: Double? = null,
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
        if (spanDegrees != null) {
            require(spanDegrees in 0.0..180.0) { "$id: spanDegrees=$spanDegrees out of range" }
        }
        if (raHours != null) {
            require(raHours in 0.0..24.0) { "$id: raHours=$raHours out of range" }
            require(decDegrees != null && decDegrees in -90.0..90.0) { "$id: bad declination" }
        }
    }

    val isFixed: Boolean get() = body == null
}
