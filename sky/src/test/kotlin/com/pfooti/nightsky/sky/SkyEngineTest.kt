package com.pfooti.nightsky.sky

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class SkyEngineTest {

    private val engine = SkyEngine()

    @Test
    fun `culmination altitude matches the classical formula`() {
        // For a fixed object, peak altitude = 90 - |latitude - declination|, plus a little
        // refraction near the horizon. Sweeping the real engine over a full day has to agree.
        val checks = listOf(
            SkyCatalog["vega"]!! to SF,
            SkyCatalog["sirius"]!! to SF,
            SkyCatalog["m13"]!! to SF,
            SkyCatalog["antares"]!! to SYDNEY,
        )
        for ((obj, site) in checks) {
            val expected = 90.0 - abs(site.latitudeDegrees - obj.decDegrees!!)
            val actual = peakAltitudeOverADay(obj, site, AUG_15_2026_UTC)
            assertTrue(
                "${obj.id} from ${site.latitudeDegrees}: expected ~$expected, got $actual",
                abs(actual - expected) < 1.0,
            )
        }
    }

    @Test
    fun `circumpolar objects never set and never-risers never appear`() {
        // Polaris sits within a degree of the pole: from San Francisco it is always up, at an
        // altitude within a degree or so of the observer's latitude.
        val polaris = SkyCatalog["polaris"]!!
        val altitudes = (0 until 24).map { hour ->
            engine.positionOf(polaris, SF, AUG_15_2026_UTC + hour * HOUR).altitudeDegrees
        }
        assertTrue("Polaris should never set from SF", altitudes.all { it > 0.0 })
        assertTrue(
            "Polaris altitude should track latitude, got ${altitudes.min()}..${altitudes.max()}",
            altitudes.all { abs(it - SF.latitudeDegrees) < 2.5 },
        )

        // The Ptolemy Cluster is at -34.8 declination; from 60N it is permanently below the horizon.
        val m7 = SkyCatalog["m7"]!!
        val peak = peakAltitudeOverADay(m7, ANCHORAGE, AUG_15_2026_UTC)
        assertTrue("M7 should never rise from 61N, peaked at $peak", peak < 0.0)
    }

    @Test
    fun `a planned night respects its own constraints`() {
        val config = NightPlanConfig(
            minAltitudeDegrees = 25.0,
            minGapMinutes = 12,
            maxEvents = 10,
            planHorizonMillis = 6 * HOUR,
        )
        val plan = engine.planNight(SF, AUG_15_2026_UTC, config)

        assertTrue("expected darkness in SF in August", plan.hasDarkness)
        assertTrue("expected some events, got none", plan.events.isNotEmpty())
        assertTrue(plan.events.size <= config.maxEvents)

        val times = plan.events.map { it.timeUtcMillis }
        assertEquals("events must be time ordered", times.sorted(), times)
        assertEquals(
            "an object should be narrated at most once a night",
            plan.events.map { it.objectId }.distinct().size,
            plan.events.size,
        )

        for (event in plan.events) {
            assertTrue(
                "${event.objectId} at ${event.altitudeDegrees} is below the floor",
                event.altitudeDegrees >= config.minAltitudeDegrees - 0.5,
            )
            assertTrue(
                "${event.objectId} falls outside the window",
                event.timeUtcMillis in plan.windowStartUtcMillis..plan.windowEndUtcMillis,
            )
        }
        for ((a, b) in plan.events.zipWithNext()) {
            assertTrue(
                "${a.objectId} and ${b.objectId} are too close together",
                b.timeUtcMillis - a.timeUtcMillis >= config.minGapMinutes * 60_000L,
            )
        }
    }

    @Test
    fun `the window starts dark and ends by dawn or the plan horizon`() {
        val config = NightPlanConfig(planHorizonMillis = 12 * HOUR)
        val plan = engine.planNight(SF, AUG_15_2026_UTC, config)

        // The Sun must be at or below the twilight threshold for the whole window.
        for (fraction in listOf(0.0, 0.25, 0.5, 0.75, 1.0)) {
            val t = plan.windowStartUtcMillis +
                ((plan.windowEndUtcMillis - plan.windowStartUtcMillis) * fraction).toLong()
            val sunAltitude = engine.sunAltitude(SF, t)
            assertTrue(
                "sun is at $sunAltitude degrees at fraction $fraction of the window",
                sunAltitude <= config.twilightAltitudeDegrees + 0.2,
            )
        }
    }

    @Test
    fun `a horizon shorter than the night truncates the window`() {
        val short = engine.planNight(SF, AUG_15_2026_UTC, NightPlanConfig(planHorizonMillis = 2 * HOUR))
        val long = engine.planNight(SF, AUG_15_2026_UTC, NightPlanConfig(planHorizonMillis = 12 * HOUR))
        assertEquals(short.windowStartUtcMillis, long.windowStartUtcMillis)
        assertTrue(short.windowEndUtcMillis < long.windowEndUtcMillis)
        assertTrue(short.events.size <= long.events.size)
    }

    @Test
    fun `a plan built in daylight still covers the coming night`() {
        // The regression this guards: the window used to end a fixed few hours after *now*, so a
        // plan built at noon closed before dusk had opened it. That left an inverted range, no
        // samples, and an empty timeline for the whole afternoon — the app looked broken in
        // daylight. Planning has to reach forward to tonight, not give up at teatime.
        val noon = AUG_15_2026_UTC - 9 * HOUR // 2026-08-14 12:00 PDT
        val plan = engine.planNight(SF, noon, NightPlanConfig())

        assertTrue("noon should not be dark", engine.sunAltitude(SF, noon) > 0.0)
        assertTrue(plan.hasDarkness)
        assertTrue("a daytime plan must still find tonight's cues", plan.events.isNotEmpty())
        assertTrue(
            "the window must not open until dusk, hours after planning",
            plan.windowStartUtcMillis > noon + 6 * HOUR,
        )
        assertTrue(
            "every cue must be in the future",
            plan.events.all { it.timeUtcMillis > noon },
        )
    }

    @Test
    fun `the default plan runs the whole night rather than a fixed few hours`() {
        val plan = engine.planNight(SF, AUG_15_2026_UTC, NightPlanConfig())
        val windowHours = (plan.windowEndUtcMillis - plan.windowStartUtcMillis) / HOUR.toDouble()

        // Mid-August in SF gives roughly seven hours between nautical dusk and dawn. Asserting
        // ">= 6" pins the intent (the whole night) without pinning the ephemeris to the minute.
        assertTrue("window was only ${"%.1f".format(windowHours)}h", windowHours >= 6.0)
        assertTrue(
            "the window must still end by dawn",
            engine.sunAltitude(SF, plan.windowEndUtcMillis) <= NightPlanConfig().twilightAltitudeDegrees + 0.2,
        )
    }

    @Test
    fun `no astronomical darkness inside the arctic summer`() {
        // Tromso in late June: the Sun never gets 12 degrees below the horizon.
        val plan = engine.planNight(TROMSO, JUNE_21_2026_UTC, NightPlanConfig())
        assertFalse(plan.hasDarkness)
        assertTrue(plan.events.isEmpty())
    }

    @Test
    fun `sleep mode ignores visibility and stargazing mode enforces it`() {
        // A deliberately punishing set of visibility rules: nothing fainter than third magnitude
        // survives them, which in stargazing mode rules out every deep-sky object in the catalog.
        val strict = NightPlanConfig(
            magnitudeLimit = 3.0,
            minAltitudeDegrees = 10.0,
            maxEvents = 20,
            minGapMinutes = 4,
            planHorizonMillis = 6 * HOUR,
        )

        val looking = engine.planNight(SF, AUG_15_2026_UTC, strict.copy(mode = ViewingMode.STARGAZING))
        val sleeping = engine.planNight(SF, AUG_15_2026_UTC, strict.copy(mode = ViewingMode.SLEEP))

        assertTrue(
            "stargazing mode must respect the magnitude limit",
            looking.events.all { SkyCatalog[it.objectId]!!.magnitude <= 3.0 },
        )
        assertTrue(
            "sleep mode should narrate things you could never see",
            sleeping.events.any { SkyCatalog[it.objectId]!!.magnitude > 3.0 },
        )
        assertTrue(
            "relaxing the filters cannot lose candidates",
            sleeping.events.size >= looking.events.size,
        )
    }

    @Test
    fun `sleep mode still only narrates objects that are genuinely up`() {
        // Relaxing visibility must not relax the truth: every cue still has to be above the floor
        // at the moment it fires, or the narration is simply lying to a sleeping person.
        val config = NightPlanConfig(
            mode = ViewingMode.SLEEP,
            minAltitudeDegrees = 15.0,
            planHorizonMillis = 6 * HOUR,
        )
        val plan = engine.planNight(SF, AUG_15_2026_UTC, config)
        assertTrue(plan.events.isNotEmpty())
        for (event in plan.events) {
            assertTrue(
                "${event.objectId} is only ${event.altitudeDegrees} degrees up",
                event.altitudeDegrees >= config.minAltitudeDegrees - 0.5,
            )
        }
    }

    @Test
    fun `a bright moon suppresses faint deep sky objects when stargazing`() {
        // Moonlight only matters to someone with their eyes open, so this is a stargazing rule.
        val stargazing = NightPlanConfig(mode = ViewingMode.STARGAZING)

        // Find a night with a nearly full Moon by scanning forward, then confirm the filter bites.
        val fullMoonNight = (0 until 40).map { AUG_15_2026_UTC + it * DAY }
            .firstOrNull { start ->
                val p = engine.planNight(SF, start, stargazing)
                p.hasDarkness && p.moonAboveHorizon && p.moonIlluminatedFraction > 0.9
            }
        assertNotNull("expected a bright-moon night within 40 days", fullMoonNight)

        val plan = engine.planNight(SF, fullMoonNight!!, stargazing)
        val faintDeepSky = plan.events.filter { event ->
            val obj = SkyCatalog[event.objectId]!!
            obj.washesOutUnderMoon && obj.magnitude > 6.0
        }
        assertTrue("faint deep sky survived a bright Moon: $faintDeepSky", faintDeepSky.isEmpty())

        // The same night in sleep mode should keep them: the Moon is not in the way of anything.
        val dreaming = engine.planNight(SF, fullMoonNight, stargazing.copy(mode = ViewingMode.SLEEP))
        assertTrue(
            "sleep mode should not care about moonlight",
            dreaming.events.any { SkyCatalog[it.objectId]!!.washesOutUnderMoon },
        )
    }

    @Test
    fun `recently narrated objects give way to fresh ones`() {
        val base = NightPlanConfig(planHorizonMillis = 4 * HOUR)
        val firstNight = engine.planNight(SF, AUG_15_2026_UTC, base)
        val narrated = firstNight.events.map { it.objectId }
        assertTrue(narrated.size >= 5)

        val repeated = engine.planNight(
            SF,
            AUG_15_2026_UTC + DAY,
            base.copy(recentlyNarratedIds = narrated),
        )
        val overlap = repeated.events.count { it.objectId in narrated }
        assertTrue(
            "expected the second night to rotate in new objects, got $overlap/${repeated.events.size} repeats",
            overlap < repeated.events.size,
        )

        // With the penalty disabled the sky barely changes overnight, so the lists should agree.
        val unpenalised = engine.planNight(
            SF,
            AUG_15_2026_UTC + DAY,
            base.copy(recentlyNarratedIds = narrated, repeatPenalty = 0.0),
        )
        assertTrue(
            "disabling the penalty should restore the unfiltered ranking",
            unpenalised.events.count { it.objectId in narrated } > overlap,
        )
    }

    @Test
    fun `position phrases avoid meaningless compass points near the zenith`() {
        assertEquals("almost directly overhead", sampleEvent(azimuth = 20.0, altitude = 89.0).positionPhrase)
        assertEquals("high in the south", sampleEvent(azimuth = 180.0, altitude = 60.0).positionPhrase)
        assertEquals("low in the east", sampleEvent(azimuth = 90.0, altitude = 20.0).positionPhrase)
    }

    @Test
    fun `catalog entries are well formed`() {
        val ids = SkyCatalog.ALL.map { it.id }
        assertEquals("duplicate ids in catalog", ids.distinct().size, ids.size)
        assertTrue(SkyCatalog.ALL.all { it.appeal in 0.0..1.0 })
        assertTrue(SkyCatalog.ALL.none { it.id.contains(' ') })
        // The init block enforces the coordinate/body invariants; this just proves it ran.
        assertTrue(SkyCatalog.DEEP_SKY.all { it.isFixed })
        assertTrue(SkyCatalog.SOLAR_SYSTEM.none { it.isFixed })
    }

    @Test
    fun `compass points read the way a narrator would say them`() {
        fun pointAt(azimuth: Double) = sampleEvent(azimuth).compassPoint
        assertEquals("north", pointAt(0.0))
        assertEquals("east", pointAt(90.0))
        assertEquals("south", pointAt(180.0))
        assertEquals("west", pointAt(270.0))
        assertEquals("southeast", pointAt(135.0))
        assertEquals("north", pointAt(359.0))
    }

    // --- the tour grammar's half of :sky (docs/tour-grammar.md, PLAN N13 step 2) ---------------

    @Test
    fun `there are exactly forty-nine cue slots and nothing can land outside them`() {
        // The whole economics of the stock corpus rests on this number: three bands across sixteen
        // compass points plus overhead, permanently, whatever the catalogue grows into.
        assertEquals(49, SkyEvent.ALL_CUE_SLOTS.size)
        assertEquals(49, SkyEvent.ALL_CUE_SLOTS.toSet().size)

        for (azimuth in 0 until 360) {
            for (altitude in 0..90) {
                val slot = sampleEvent(azimuth.toDouble(), altitude.toDouble()).cueSlot
                assertTrue("$azimuth/$altitude produced $slot", slot in SkyEvent.ALL_CUE_SLOTS)
            }
        }
    }

    @Test
    fun `the cue slot and the spoken phrase never disagree`() {
        // They are the fixture lookup key and the words read over it, so a divergence would play a
        // clip that contradicts the narration around it.
        for (azimuth in 0 until 360 step 3) {
            for (altitude in 0..90 step 3) {
                val event = sampleEvent(azimuth.toDouble(), altitude.toDouble())
                val expected = when {
                    event.cueSlot == SkyEvent.OVERHEAD_SLOT -> "almost directly overhead"
                    event.cueSlot.startsWith("high-") -> "high in the ${event.compassPoint}"
                    event.cueSlot.startsWith("mid-") -> "in the ${event.compassPoint}"
                    else -> "low in the ${event.compassPoint}"
                }
                assertEquals(expected, event.positionPhrase)
            }
        }
    }

    @Test
    fun `overhead drops the compass point from both the phrase and the slot`() {
        val zenith = sampleEvent(azimuth = 200.0, altitude = 85.0)
        assertEquals(SkyEvent.OVERHEAD_SLOT, zenith.cueSlot)
        assertEquals("almost directly overhead", zenith.positionPhrase)
    }

    @Test
    fun `a wide pattern widens the phrase and leaves the anchor alone`() {
        val serpens = SkyCatalog.CONSTELLATIONS.single { it.id == "con-serpens" }
        val lyra = SkyCatalog.CONSTELLATIONS.single { it.id == "con-lyra" }
        val wide = sampleEvent(azimuth = 270.0, altitude = 45.0).copy(spanDegrees = serpens.spanDegrees)
        val compact = sampleEvent(azimuth = 270.0, altitude = 45.0).copy(spanDegrees = lyra.spanDegrees)

        assertEquals("spread right across the west", wide.spanPhrase)
        assertEquals(null, compact.spanPhrase)
        // The anchor is untouched either way — that is the asymmetry the design turns on.
        assertEquals("in the west", wide.positionPhrase)
        assertEquals(wide.cueSlot, compact.cueSlot)
        assertEquals(null, sampleEvent(270.0).spanPhrase)
    }

    @Test
    fun `every constellation anchor has members and is not itself planned yet`() {
        assertTrue(SkyCatalog.CONSTELLATIONS.isNotEmpty())
        for (shape in SkyCatalog.CONSTELLATIONS) {
            assertEquals(ObjectKind.CONSTELLATION, shape.kind)
            assertTrue("${shape.id} has no span", (shape.spanDegrees ?: 0.0) > 0.0)
            val members = SkyCatalog.membersOf(shape.displayName)
            assertTrue("${shape.id} has no members", members.isNotEmpty())
            // The anchor must never come back as one of its own members.
            assertFalse(members.any { it.id == shape.id })
            // Step 3 turns these on; until then the plan must not contain a scriptless shape.
            assertFalse("${shape.id} leaked into ALL", SkyCatalog.ALL.any { it.id == shape.id })
        }
    }

    @Test
    fun `planets belong to no shape, which is why tours exclude them`() {
        val wanderers = SkyCatalog.ALL.filter { it.kind == ObjectKind.PLANET || it.kind == ObjectKind.MOON }
        assertEquals(7, wanderers.size)
        assertTrue(wanderers.all { it.constellation == null })
    }

    private fun sampleEvent(azimuth: Double, altitude: Double = 45.0) = SkyEvent(
        objectId = "x", displayName = "x", kind = EventKind.CULMINATING,
        timeUtcMillis = 0L, altitudeDegrees = altitude, azimuthDegrees = azimuth,
        magnitude = 0.0, score = 0.0,
    )

    private fun peakAltitudeOverADay(obj: SkyObject, site: SiteLocation, startUtcMillis: Long): Double =
        (0 until 24 * 60).maxOf { minute ->
            engine.positionOf(obj, site, startUtcMillis + minute * MINUTE).altitudeDegrees
        }

    private companion object {
        const val MINUTE = 60_000L
        const val HOUR = 60 * MINUTE
        const val DAY = 24 * HOUR

        /** 2026-08-15T04:00:00Z — 2026-08-14 21:00 PDT, a plausible "started the app" moment. */
        const val AUG_15_2026_UTC = 1_786_766_400_000L

        /** 2026-06-21T22:00:00Z — midsummer midnight in Tromsø. */
        const val JUNE_21_2026_UTC = 1_782_079_200_000L

        val SF = SiteLocation(37.7749, -122.4194)
        val SYDNEY = SiteLocation(-33.8688, 151.2093)
        val ANCHORAGE = SiteLocation(61.2181, -149.9003)
        val TROMSO = SiteLocation(69.6492, 18.9553)
    }
}
