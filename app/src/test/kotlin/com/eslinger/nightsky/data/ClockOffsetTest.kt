package com.eslinger.nightsky.data

import com.eslinger.nightsky.sky.SiteLocation
import com.eslinger.nightsky.sky.SkyEngine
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
    fun `shifting the clock turns a dead afternoon into a usable night`() {
        val settings = UserSettings(sessionHours = 4f)

        // Mid-afternoon: dusk is still hours away, so a four-hour session ends before dark and
        // there is nothing to narrate. This is the frustration the offset exists to remove.
        val asItIs = engine.planNight(sf, daytime, settings.toPlanConfig(emptyList()))
        assertTrue("expected an unusable afternoon, got ${asItIs.events.size} cues", asItIs.events.isEmpty())

        // Same instant, clock pushed forward seven hours to 10pm local.
        val shifted = UserSettings(sessionHours = 4f, clockOffsetHours = 7)
        val asIfLater = engine.planNight(
            sf,
            daytime + shifted.clockOffsetMillis,
            shifted.toPlanConfig(emptyList()),
        )
        assertTrue("shifting to 10pm should produce cues", asIfLater.events.isNotEmpty())
        assertTrue(asIfLater.hasDarkness)
    }

    @Test
    fun `a later start eats into the session rather than moving the sky`() {
        val base = UserSettings(sessionHours = 4f, clockOffsetHours = 7)
        val plusOne = base.copy(clockOffsetHours = 8)

        val first = engine.planNight(sf, daytime + base.clockOffsetMillis, base.toPlanConfig(emptyList()))
        val second = engine.planNight(sf, daytime + plusOne.clockOffsetMillis, plusOne.toPlanConfig(emptyList()))

        assertTrue(first.events.isNotEmpty() && second.events.isNotEmpty())
        // Starting an hour later cannot start the night earlier, and the session's fixed length
        // carries the far end of the window along with it.
        assertTrue(second.windowStartUtcMillis >= first.windowStartUtcMillis)
        assertTrue(
            "a later start should close the window later",
            second.windowEndUtcMillis > first.windowEndUtcMillis,
        )
    }

    @Test
    fun `a negative offset rewinds the sky`() {
        // Nine hours past the reference instant is midnight — the middle of a usable night.
        val midnight = daytime + 9 * 3_600_000L
        val unshifted = UserSettings(sessionHours = 4f)
        val rewound = UserSettings(sessionHours = 4f, clockOffsetHours = -6)
        assertTrue(abs(rewound.clockOffsetMillis) == 6 * 3_600_000L)

        val atMidnight = engine.planNight(sf, midnight, unshifted.toPlanConfig(emptyList()))
        // Rewinding six hours lands at 6pm. Dusk hasn't happened yet, so most of the four-hour
        // session is spent in daylight and only its tail overlaps the dark.
        val atSixPm = engine.planNight(
            sf,
            midnight + rewound.clockOffsetMillis,
            rewound.toPlanConfig(emptyList()),
        )

        assertTrue(atMidnight.events.isNotEmpty())
        assertTrue(
            "rewinding into the evening should leave less usable night than midnight did " +
                "(${atSixPm.events.size} vs ${atMidnight.events.size})",
            atSixPm.events.size < atMidnight.events.size,
        )
        assertTrue(
            "the rewound window should be shorter",
            (atSixPm.windowEndUtcMillis - atSixPm.windowStartUtcMillis) <
                (atMidnight.windowEndUtcMillis - atMidnight.windowStartUtcMillis),
        )
    }
}
