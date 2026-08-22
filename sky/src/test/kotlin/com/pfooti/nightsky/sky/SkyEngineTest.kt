package com.pfooti.nightsky.sky

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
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
            assertTrue("${shape.id} missing from ALL", SkyCatalog.ALL.any { it.id == shape.id })
        }
    }

    @Test
    fun `planets belong to no shape, which is why tours exclude them`() {
        val wanderers = SkyCatalog.ALL.filter { it.kind == ObjectKind.PLANET || it.kind == ObjectKind.MOON }
        assertEquals(7, wanderers.size)
        assertTrue(wanderers.all { it.constellation == null })
    }

    // --- the tour grammar's scheduler (PLAN N13 step 3) ----------------------------------------

    private val tourConfig = NightPlanConfig(
        tour = TourConfig(enabled = true),
        recentlyNarratedIds = emptyList(),
    )

    private fun tourPlan(
        site: SiteLocation = SF,
        startUtcMillis: Long = AUG_15_2026_UTC,
        config: NightPlanConfig = tourConfig,
    ) = engine.planNight(site, startUtcMillis, config)

    @Test
    fun `a shape is never an ordinary candidate, so the untoured plan is unchanged by them`() {
        val plan = engine.planNight(SF, AUG_15_2026_UTC)
        assertTrue(plan.events.isNotEmpty())
        assertTrue(plan.events.none { it.objectId.startsWith("con-") })
        assertTrue(plan.events.all { it.role == CueRole.SOLO })
        // …and the catalogue really does contain them, so this is exclusion rather than absence.
        assertTrue(SkyCatalog.ALL.any { it.kind.isPattern })
    }

    @Test
    fun `a tour night opens once, and every tour reads in grammatical order`() {
        val plan = tourPlan()
        val events = plan.events
        assertEquals(1, events.count { it.role == CueRole.OPENING })
        assertEquals(CueRole.OPENING, events.first().role)
        assertEquals(Fixtures.OPENING, events.first().objectId)

        val tours = events.filter { it.tourIndex != null }.groupBy { it.tourIndex!! }
        assertTrue("no tours were planned", tours.isNotEmpty())
        for ((index, cues) in tours) {
            val roles = cues.sortedBy { it.timeUtcMillis }.map { it.role }
            // Anchor tours always start direction → settle → anchor. An interlude shares the head
            // but has no anchor, so it is identified by what it ends with.
            assertEquals("tour $index", CueRole.DIRECTION, roles.first())
            assertEquals("tour $index", CueRole.SETTLE, roles[1])
            assertTrue("tour $index", roles[2] == CueRole.ANCHOR || roles[2] == CueRole.INTERLUDE)
            if (roles[2] == CueRole.ANCHOR) {
                assertEquals("tour $index", CueRole.RELEASE, roles.last())
                // Every member is introduced.
                assertEquals(
                    "tour $index",
                    roles.count { it == CueRole.MEMBER },
                    roles.count { it == CueRole.TRANSITION },
                )
            }
        }
    }

    @Test
    fun `every member really is inside the shape its tour is anchored on`() {
        val plan = tourPlan()
        val byTour = plan.events.filter { it.tourIndex != null }.groupBy { it.tourIndex!! }
        var checked = 0
        for (cues in byTour.values) {
            val anchor = cues.firstOrNull { it.role == CueRole.ANCHOR } ?: continue
            val shape = SkyCatalog[anchor.objectId]!!
            for (member in cues.filter { it.role == CueRole.MEMBER }) {
                assertEquals(shape.constellation, SkyCatalog[member.objectId]!!.constellation)
                checked++
            }
        }
        assertTrue("no members to check", checked > 0)
    }

    @Test
    fun `a member's position is the one it has when it is spoken, not when it was ranked`() {
        // The trap the whole design turns on. Recomputing each cue independently must reproduce
        // exactly what the plan carries — if any position had been copied forward from a peak
        // half an hour earlier, this drifts by degrees.
        val plan = tourPlan()
        val narrations = plan.events.filter { !it.role.isFixture && it.role != CueRole.OPENING }
        assertTrue(narrations.isNotEmpty())
        for (cue in narrations) {
            val obj = SkyCatalog[cue.objectId]!!
            val actual = engine.positionOf(obj, SF, cue.timeUtcMillis)
            assertEquals(cue.objectId, actual.altitudeDegrees, cue.altitudeDegrees, 1e-9)
            assertEquals(cue.objectId, actual.azimuthDegrees, cue.azimuthDegrees, 1e-9)
            // And it is above the floor at that moment, not merely at some point in the night.
            assertTrue(
                "${cue.objectId} is ${cue.altitudeDegrees}° when spoken",
                cue.altitudeDegrees >= tourConfig.minAltitudeDegrees,
            )
        }
    }

    @Test
    fun `the two silences are two numbers and the plan honours both`() {
        val config = tourConfig.copy(
            tour = TourConfig(enabled = true, withinTourGapMinutes = 2, betweenTourGapMinutes = 15),
        )
        val plan = tourPlan(config = config)
        val tours = plan.events.filter { it.tourIndex != null }.groupBy { it.tourIndex!! }
        assertTrue(tours.size >= 2)

        // Inside a tour, consecutive narrations sit a couple of minutes apart plus the clips
        // themselves; between the last cue of one tour and the first of the next, a quarter hour.
        val ordered = tours.toSortedMap().values.toList()
        for (i in 0 until ordered.size - 1) {
            val endOfThis = ordered[i].maxOf { it.timeUtcMillis }
            val startOfNext = ordered[i + 1].minOf { it.timeUtcMillis }
            val gapMinutes = (startOfNext - endOfThis) / 60_000.0
            assertTrue("gap between tours was $gapMinutes min", gapMinutes >= 15.0)
        }
        for (cues in ordered) {
            val narrations = cues.filter { !it.role.isFixture }.sortedBy { it.timeUtcMillis }
            for (i in 0 until narrations.size - 1) {
                val gapMinutes =
                    (narrations[i + 1].timeUtcMillis - narrations[i].timeUtcMillis) / 60_000.0
                assertTrue("gap inside a tour was $gapMinutes min", gapMinutes < 15.0)
            }
        }
    }

    @Test
    fun `the same night asked twice gives the same tours, and a different night does not`() {
        // Seeded, not random: a plan that cannot be regenerated cannot be pre-rendered against.
        val first = tourPlan().events.map { it.objectId }
        val again = tourPlan().events.map { it.objectId }
        assertEquals(first, again)

        val tomorrow = tourPlan(startUtcMillis = AUG_15_2026_UTC + DAY).events.map { it.objectId }
        assertNotEquals(first, tomorrow)
    }

    @Test
    fun `no shape and no object is visited twice in one night`() {
        val plan = tourPlan()
        val narrated = plan.events.filter { !it.role.isFixture && it.role != CueRole.OPENING }
            .map { it.objectId }
        assertEquals(narrated.size, narrated.toSet().size)
    }

    @Test
    fun `planets are interludes and never members of a shape`() {
        val plan = tourPlan()
        val wanderers = plan.events.filter {
            SkyCatalog[it.objectId]?.kind.let { k -> k == ObjectKind.PLANET || k == ObjectKind.MOON }
        }
        assertTrue("no interludes were planned", wanderers.isNotEmpty())
        assertTrue(wanderers.all { it.role == CueRole.INTERLUDE })
    }

    @Test
    fun `every fixture the engine emits is one the corpus will contain`() {
        val plan = tourPlan()
        val emitted = plan.events.filter { it.role.isFixture }.map { it.objectId }.toSet()
        assertTrue(emitted.isNotEmpty())
        assertTrue("unknown fixtures: ${emitted - Fixtures.ALL.toSet()}", Fixtures.ALL.containsAll(emitted))
        // 49 directions + opening, settle, release, transition.
        assertEquals(53, Fixtures.ALL.size)
        assertEquals(53, Fixtures.ALL.toSet().size)
    }

    @Test
    fun `a direction cue names the slot its anchor is actually in`() {
        val plan = tourPlan()
        val ordered = plan.events.sortedBy { it.timeUtcMillis }
        var checked = 0
        for ((i, cue) in ordered.withIndex()) {
            if (cue.role != CueRole.DIRECTION) continue
            // The narration this cue introduces is the next non-fixture event in the same tour.
            val target = ordered.drop(i + 1)
                .first { !it.role.isFixture && it.tourIndex == cue.tourIndex }
            assertEquals(Fixtures.direction(target.cueSlot), cue.objectId)
            assertEquals(target.cueSlot, cue.cueSlot)
            checked++
        }
        assertTrue(checked > 0)
    }

    @Test
    fun `narrations are the cues about something, and their ids are unique`() {
        // What everything object-keyed downstream depends on: an object is narrated at most once
        // a night, while fx-settle occurs in every tour. A list keyed by object id over the whole
        // plan would have duplicate keys, and a "already narrated" set built from it would mark every
        // later settle done the first time one played.
        val plan = tourPlan()
        assertTrue(plan.narrations.isNotEmpty())
        assertTrue(plan.narrations.size < plan.events.size)
        assertTrue(plan.narrations.none { it.role.isFixture })
        val ids = plan.narrations.map { it.objectId }
        assertEquals(ids.size, ids.toSet().size)
        // …whereas the fixtures very much do repeat, which is the point of them.
        val fixtureIds = plan.events.filter { it.role.isFixture }.map { it.objectId }
        assertTrue(fixtureIds.size > fixtureIds.toSet().size)
    }

    @Test
    fun `an untoured plan is all narration, so narrations changes nothing there`() {
        val plan = engine.planNight(SF, AUG_15_2026_UTC)
        assertEquals(plan.events, plan.narrations)
    }

    @Test
    fun `a night of tours fills the dark window rather than stopping at maxEvents`() {
        val plan = tourPlan()
        val narrations = plan.events.count { !it.role.isFixture }
        assertTrue("only $narrations narrations", narrations > tourConfig.maxEvents)
        assertTrue(plan.events.all { it.timeUtcMillis in plan.windowStartUtcMillis..plan.windowEndUtcMillis })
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
