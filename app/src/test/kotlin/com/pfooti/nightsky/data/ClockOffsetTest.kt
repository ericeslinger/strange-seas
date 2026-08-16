package com.pfooti.nightsky.data

import com.pfooti.nightsky.sky.SiteLocation
import com.pfooti.nightsky.sky.SkyEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

/**
 * The testing clock offset has to shift *what the app plans*, not merely what it prints, or it
 * would be a display trick that never actually triggers a narration.
 */
class ClockOffsetTest {

    private val engine = SkyEngine()
    private val sf = SiteLocation(37.7749, -122.4194)

    /** 2026-08-16T22:00:00Z — 3pm PDT, broad daylight in San Francisco. */
    private val daytime = 1_786_917_600_000L

    @Test
    fun `offset converts to milliseconds`() {
        assertEquals(0L, UserSettings(clockOffsetHours = 0).clockOffsetMillis)
        assertEquals(4 * 3_600_000L, UserSettings(clockOffsetHours = 4).clockOffsetMillis)
        assertEquals(-2 * 3_600_000L, UserSettings(clockOffsetHours = -2).clockOffsetMillis)
    }

    @Test
    fun `shifting the clock brings the first cue within reach`() {
        // What the offset is *for* changed when planning grew a 24-hour horizon. It used to be the
        // only way to see anything at all in the afternoon; now the timeline is populated whatever
        // the hour, and the offset's job is to put "now" inside the night so cues fire soon.
        val asItIs = engine.planNight(sf, daytime, UserSettings().toPlanConfig(emptyList()))
        assertTrue("the afternoon should still plan tonight", asItIs.events.isNotEmpty())
        assertTrue(
            "unshifted, the first cue should still be hours off",
            asItIs.events.first().timeUtcMillis - daytime > 4 * 3_600_000L,
        )

        // Same instant, clock pushed forward seven hours to 10pm local: the night is underway and
        // the first cue lands within the hour rather than after dinner.
        val shifted = UserSettings(clockOffsetHours = 7)
        val shiftedNow = daytime + shifted.clockOffsetMillis
        val asIfLater = engine.planNight(sf, shiftedNow, shifted.toPlanConfig(emptyList()))

        assertTrue(asIfLater.hasDarkness)
        assertTrue("shifting to 10pm should produce cues", asIfLater.events.isNotEmpty())
        assertTrue(
            "the first cue should now be minutes away, not hours",
            asIfLater.events.first().timeUtcMillis - shiftedNow < 3_600_000L,
        )
    }

    @Test
    fun `a later start eats into the night from the front, not the back`() {
        val base = UserSettings(clockOffsetHours = 7)
        val plusOne = base.copy(clockOffsetHours = 8)

        val first = engine.planNight(sf, daytime + base.clockOffsetMillis, base.toPlanConfig(emptyList()))
        val second = engine.planNight(sf, daytime + plusOne.clockOffsetMillis, plusOne.toPlanConfig(emptyList()))

        assertTrue(first.events.isNotEmpty() && second.events.isNotEmpty())
        assertTrue(
            "starting an hour later cannot start the night earlier",
            second.windowStartUtcMillis > first.windowStartUtcMillis,
        )
        // The far end is dawn, and no amount of starting late moves it. This is the behaviour that
        // replaced a fixed session length dragging the end of the window along with the start.
        assertSameMoment("the window must still close at dawn", first.windowEndUtcMillis, second.windowEndUtcMillis)
    }

    @Test
    fun `a negative offset rewinds the sky`() {
        // Nine hours past the reference instant is midnight — the middle of a usable night.
        val midnight = daytime + 9 * 3_600_000L
        val rewound = UserSettings(clockOffsetHours = -6)
        assertTrue(abs(rewound.clockOffsetMillis) == 6 * 3_600_000L)

        val atMidnight = engine.planNight(sf, midnight, UserSettings().toPlanConfig(emptyList()))
        // Rewinding six hours lands at 6pm, before dusk. Planning now reaches forward to the whole
        // coming night, so the evening sees *more* of it than midnight does — by midnight half the
        // night has already gone. Under the old fixed-length window this was the other way round.
        val atSixPm = engine.planNight(
            sf,
            midnight + rewound.clockOffsetMillis,
            rewound.toPlanConfig(emptyList()),
        )

        assertTrue(atMidnight.events.isNotEmpty() && atSixPm.events.isNotEmpty())
        assertTrue(
            "the evening plan should cover more of the night than the midnight one",
            (atSixPm.windowEndUtcMillis - atSixPm.windowStartUtcMillis) >
                (atMidnight.windowEndUtcMillis - atMidnight.windowStartUtcMillis),
        )
        assertSameMoment(
            "both windows close at the same dawn",
            atMidnight.windowEndUtcMillis,
            atSixPm.windowEndUtcMillis,
        )
    }

    /**
     * Two searches for the same event, started from different instants, converge to within a few
     * tens of milliseconds rather than to the same long. Comparing exact millis makes a test that
     * fails on the ephemeris solver's tolerance and says nothing about the behaviour under test.
     */
    private fun assertSameMoment(message: String, expected: Long, actual: Long) {
        assertTrue(
            "$message (differed by ${abs(expected - actual)}ms)",
            abs(expected - actual) < 60_000L,
        )
    }
}
