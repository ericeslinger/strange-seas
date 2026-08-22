package com.pfooti.nightsky.sky

import io.github.cosinekitty.astronomy.Body

/**
 * The season-one object list: things that are bright enough to matter from a suburban/urban
 * backyard at mid-northern latitudes, and that have something worth saying about them.
 *
 * Coordinates are J2000 (RA in sidereal hours, Dec in degrees). Magnitudes are nominal visual;
 * for solar-system bodies [SkyEngine] recomputes the real magnitude at event time.
 *
 * Adding an object here does nothing until a narration clip with the matching `id` exists in
 * `app/src/main/assets/narration/`.
 */
object SkyCatalog {

    val SOLAR_SYSTEM: List<SkyObject> = listOf(
        SkyObject("moon", "the Moon", ObjectKind.MOON, -12.7, body = Body.Moon, appeal = 0.95,
            washesOutUnderMoon = false),
        SkyObject("venus", "Venus", ObjectKind.PLANET, -4.2, body = Body.Venus, appeal = 0.9),
        SkyObject("jupiter", "Jupiter", ObjectKind.PLANET, -2.4, body = Body.Jupiter, appeal = 0.95),
        SkyObject("saturn", "Saturn", ObjectKind.PLANET, 0.6, body = Body.Saturn, appeal = 0.95),
        SkyObject("mars", "Mars", ObjectKind.PLANET, 0.7, body = Body.Mars, appeal = 0.9),
        SkyObject("mercury", "Mercury", ObjectKind.PLANET, 0.0, body = Body.Mercury, appeal = 0.6),
        SkyObject("uranus", "Uranus", ObjectKind.PLANET, 5.7, body = Body.Uranus, appeal = 0.5),
    )

    val STARS: List<SkyObject> = listOf(
        star("sirius", "Sirius", 6.7525, -16.7161, -1.46, "Canis Major", 0.95),
        star("arcturus", "Arcturus", 14.2610, 19.1824, -0.05, "Boötes", 0.8),
        star("vega", "Vega", 18.6156, 38.7837, 0.03, "Lyra", 0.9),
        star("capella", "Capella", 5.2782, 45.9980, 0.08, "Auriga", 0.7),
        star("rigel", "Rigel", 5.2423, -8.2016, 0.13, "Orion", 0.85),
        star("procyon", "Procyon", 7.6551, 5.2250, 0.34, "Canis Minor", 0.6),
        star("betelgeuse", "Betelgeuse", 5.9195, 7.4071, 0.50, "Orion", 0.95),
        star("altair", "Altair", 19.8464, 8.8683, 0.77, "Aquila", 0.75),
        star("aldebaran", "Aldebaran", 4.5987, 16.5093, 0.85, "Taurus", 0.8),
        star("antares", "Antares", 16.4901, -26.4320, 1.09, "Scorpius", 0.9),
        star("spica", "Spica", 13.4199, -11.1613, 0.97, "Virgo", 0.7),
        star("pollux", "Pollux", 7.7553, 28.0262, 1.14, "Gemini", 0.6),
        star("fomalhaut", "Fomalhaut", 22.9608, -29.6222, 1.16, "Piscis Austrinus", 0.65),
        star("deneb", "Deneb", 20.6905, 45.2803, 1.25, "Cygnus", 0.85),
        star("regulus", "Regulus", 10.1395, 11.9672, 1.36, "Leo", 0.65),
        star("castor", "Castor", 7.5767, 31.8883, 1.58, "Gemini", 0.55),
        star("bellatrix", "Bellatrix", 5.4189, 6.3497, 1.64, "Orion", 0.5),
        star("alnilam", "Alnilam", 5.6036, -1.2019, 1.69, "Orion", 0.7),
        star("polaris", "Polaris", 2.5303, 89.2641, 1.98, "Ursa Minor", 0.8),
        star("albireo", "Albireo", 19.5121, 27.9597, 3.05, "Cygnus", 0.7),
    )

    val DEEP_SKY: List<SkyObject> = listOf(
        deepSky("m45", "the Pleiades", 3.7900, 24.1167, 1.6, "Taurus", 0.95),
        deepSky("m7", "the Ptolemy Cluster", 17.8975, -34.7917, 3.3, "Scorpius", 0.6),
        deepSky("m31", "the Andromeda Galaxy", 0.7123, 41.2692, 3.4, "Andromeda", 0.95),
        deepSky("m44", "the Beehive Cluster", 8.6733, 19.6167, 3.7, "Cancer", 0.7),
        deepSky("m42", "the Orion Nebula", 5.5881, -5.3911, 4.0, "Orion", 0.95),
        deepSky("m6", "the Butterfly Cluster", 17.6722, -32.2167, 4.2, "Scorpius", 0.55),
        deepSky("ngc869", "the Double Cluster", 2.3333, 57.1333, 4.3, "Perseus", 0.75),
        deepSky("m22", "the Sagittarius Cluster", 18.6067, -23.9047, 5.1, "Sagittarius", 0.6),
        deepSky("m35", "M35", 6.1483, 24.3333, 5.3, "Gemini", 0.5),
        deepSky("m5", "M5", 15.3092, 2.0810, 5.6, "Serpens", 0.55),
        deepSky("m33", "the Triangulum Galaxy", 1.5641, 30.6602, 5.7, "Triangulum", 0.7),
        deepSky("m13", "the Hercules Cluster", 16.6948, 36.4613, 5.8, "Hercules", 0.9),
        deepSky("m4", "M4", 16.3931, -26.5258, 5.9, "Scorpius", 0.5),
        deepSky("m8", "the Lagoon Nebula", 18.0603, -24.3833, 6.0, "Sagittarius", 0.8),
        deepSky("m16", "the Eagle Nebula", 18.3133, -13.7833, 6.0, "Serpens", 0.85),
        deepSky("m17", "the Omega Nebula", 18.3406, -16.1717, 6.0, "Sagittarius", 0.7),
        deepSky("m3", "M3", 13.7032, 28.3773, 6.2, "Canes Venatici", 0.5),
        deepSky("m15", "M15", 21.4995, 12.1670, 6.2, "Pegasus", 0.55),
        deepSky("m11", "the Wild Duck Cluster", 18.8514, -6.2667, 6.3, "Scutum", 0.6),
        deepSky("m20", "the Trifid Nebula", 18.0397, -23.0167, 6.3, "Sagittarius", 0.7),
        deepSky("m81", "Bode's Galaxy", 9.9259, 69.0653, 6.9, "Ursa Major", 0.7),
        deepSky("m27", "the Dumbbell Nebula", 19.9934, 22.7211, 7.4, "Vulpecula", 0.75),
        deepSky("m14", "M14", 17.6267, -3.2458, 7.6, "Ophiuchus", 0.5),
        deepSky("m101", "the Pinwheel Galaxy", 14.0535, 54.3488, 7.9, "Ursa Major", 0.7),
        deepSky("m104", "the Sombrero Galaxy", 12.6665, -11.6231, 8.0, "Virgo", 0.75),
        deepSky("m1", "the Crab Nebula", 5.5755, 22.0145, 8.4, "Taurus", 0.85),
        deepSky("m51", "the Whirlpool Galaxy", 13.4980, 47.1953, 8.4, "Canes Venatici", 0.85),
        deepSky("m57", "the Ring Nebula", 18.8931, 33.0292, 8.8, "Lyra", 0.8),
    )

    /**
     * The shapes the tours are anchored on (`docs/tour-grammar.md`): one row per constellation that
     * something in [STARS] or [DEEP_SKY] actually belongs to, so every anchor here has members.
     *
     * Positions are the brightness-weighted centroids `tools/catalog/build_catalog.mjs` computes,
     * copied from `catalog-import.json` rather than re-derived — the importer has the full HYG star
     * list and this file has fifty-five rows, so recomputing here would give a different and worse
     * answer. `magnitude` is the *brightest member*, which is the honest scalar for a pattern: it is
     * the star you find the shape by.
     *
     * **Deliberately not in [ALL] yet.** Nothing narrates a constellation until `schedule()` learns
     * about tours (PLAN N13 step 3); folding them into the general candidate pool before then would
     * just put twenty-eight high-appeal objects with no scripts into tonight's plan. The data lands
     * first so step 3 is wiring rather than a second import.
     */
    val CONSTELLATIONS: List<SkyObject> = listOf(
        pattern("con-andromeda", "Andromeda", 0.75868, 38.10007, 2.07, 20.14, 0.7),
        pattern("con-aquila", "Aquila", 19.63581, 5.48156, 0.76, 16.41, 0.65),
        pattern("con-auriga", "Auriga", 5.44975, 43.10044, 0.08, 16.7, 0.6),
        pattern("con-bootes", "Boötes", 14.47652, 27.49277, -0.05, 24.37, 0.65),
        pattern("con-cancer", "Cancer", 8.60516, 16.21546, 3.53, 12.77, 0.5),
        pattern("con-canes-venatici", "Canes Venatici", 12.91517, 40.5935, 2.89, 10.94, 0.35),
        pattern("con-canis-major", "Canis Major", 6.86942, -23.52405, -1.44, 11.5, 0.8),
        pattern("con-canis-minor", "Canis Minor", 7.61337, 6.12423, 0.4, 7.39, 0.45),
        pattern("con-cygnus", "Cygnus", 20.52915, 41.0488, 1.25, 19.21, 0.85),
        pattern("con-gemini", "Gemini", 7.11159, 24.92867, 1.16, 14.37, 0.75),
        pattern("con-hercules", "Hercules", 17.32464, 29.7136, 2.78, 23.02, 0.6),
        pattern("con-leo", "Leo", 10.62381, 16.47386, 1.36, 22.69, 0.75),
        pattern("con-lyra", "Lyra", 18.78509, 37.36314, 0.03, 6.76, 0.8),
        pattern("con-ophiuchus", "Ophiuchus", 17.20455, -5.64615, 2.08, 24.48, 0.5),
        pattern("con-orion", "Orion", 5.49448, 1.23808, 0.18, 19.97, 0.98),
        pattern("con-pegasus", "Pegasus", 22.65414, 19.56502, 2.38, 22.83, 0.7),
        pattern("con-perseus", "Perseus", 3.45994, 44.98698, 1.79, 18.24, 0.65),
        pattern("con-piscis-austrinus", "Piscis Austrinus", 22.73508, -30.73288, 1.17, 12.75, 0.35),
        pattern("con-sagittarius", "Sagittarius", 18.82916, -29.53699, 1.79, 18.08, 0.8),
        pattern("con-scorpius", "Scorpius", 16.83552, -33.08122, 1.06, 16.6, 0.9),
        pattern("con-scutum", "Scutum", 18.62045, -7.17937, 3.85, 3.79, 0.25),
        pattern("con-serpens", "Serpens", 16.42196, 2.94942, 2.63, 29.57, 0.3),
        pattern("con-taurus", "Taurus", 4.35305, 18.46119, 0.87, 21.08, 0.8),
        pattern("con-triangulum", "Triangulum", 2.07894, 32.91559, 3.0, 4.16, 0.3),
        pattern("con-ursa-major", "Ursa Major", 11.30373, 54.37172, 1.76, 23.32, 0.9),
        pattern("con-ursa-minor", "Ursa Minor", 15.19624, 80.13953, 1.97, 10.59, 0.75),
        pattern("con-virgo", "Virgo", 13.22564, -1.17089, 0.98, 27.53, 0.55),
        pattern("con-vulpecula", "Vulpecula", 20.14832, 26.69543, 4.44, 9.64, 0.15),
    )

    val ALL: List<SkyObject> = SOLAR_SYSTEM + STARS + DEEP_SKY

    private val byId: Map<String, SkyObject> = ALL.associateBy { it.id }

    operator fun get(id: String): SkyObject? = byId[id]

    /**
     * The things inside a named shape — a tour's members, in the order the scheduler will rank.
     *
     * A query rather than an import: every row already carries its constellation, so the grouping
     * costs nothing to keep in step. The anchor itself is never returned (it is not in [ALL]), and
     * neither are the planets, which have no constellation because they do not stay in one — which
     * is exactly why tours exclude them.
     */
    fun membersOf(constellation: String): List<SkyObject> =
        ALL.filter { it.constellation == constellation }

    private fun pattern(
        id: String,
        name: String,
        raHours: Double,
        decDegrees: Double,
        magnitude: Double,
        spanDegrees: Double,
        appeal: Double,
    ) = SkyObject(
        id = id,
        displayName = name,
        kind = ObjectKind.CONSTELLATION,
        magnitude = magnitude,
        raHours = raHours,
        decDegrees = decDegrees,
        constellation = name,
        spanDegrees = spanDegrees,
        appeal = appeal,
        // A pattern is found by its brightest member, and that member is a star. Moonlight dims the
        // faint fill but never takes the shape away.
        washesOutUnderMoon = false,
    )

    private fun star(
        id: String,
        name: String,
        raHours: Double,
        decDegrees: Double,
        magnitude: Double,
        constellation: String,
        appeal: Double,
    ) = SkyObject(
        id = id,
        displayName = name,
        kind = ObjectKind.STAR,
        magnitude = magnitude,
        raHours = raHours,
        decDegrees = decDegrees,
        constellation = constellation,
        appeal = appeal,
    )

    private fun deepSky(
        id: String,
        name: String,
        raHours: Double,
        decDegrees: Double,
        magnitude: Double,
        constellation: String,
        appeal: Double,
    ) = SkyObject(
        id = id,
        displayName = name,
        kind = ObjectKind.DEEP_SKY,
        magnitude = magnitude,
        raHours = raHours,
        decDegrees = decDegrees,
        constellation = constellation,
        appeal = appeal,
    )
}
