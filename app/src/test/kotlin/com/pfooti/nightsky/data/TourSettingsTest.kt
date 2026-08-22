package com.pfooti.nightsky.data

import com.pfooti.nightsky.sky.ViewingMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The settings half of the tour grammar (PLAN N13 step 6). What matters here is not that the
 * numbers survive the trip — it is that the two silences stay two, and that the feature is off
 * until the stock corpus is publishable.
 */
class TourSettingsTest {

    @Test
    fun `tours are off out of the box`() {
        // The 248 fixture clips exist but are all disabled, and listScripts filters on `enabled`.
        // Switching this on before they are published would turn most of a night into silent
        // cues, which is a worse first impression than the flat list it replaces.
        assertFalse(UserSettings().tours)
        assertFalse(UserSettings().toPlanConfig(emptyList()).tour.enabled)
    }

    @Test
    fun `the two gaps stay two numbers all the way to the engine`() {
        val settings = UserSettings(
            tours = true,
            objectsPerTour = 5,
            withinTourGapMinutes = 2,
            betweenTourGapMinutes = 15,
        )
        val config = settings.toPlanConfig(emptyList())
        assertTrue(config.tour.enabled)
        assertEquals(5, config.tour.objectsPerTour)
        assertEquals(2, config.tour.withinTourGapMinutes)
        assertEquals(15, config.tour.betweenTourGapMinutes)
        // The untoured spacing is carried too and is simply not consulted on this path — it is
        // the list night's control, and collapsing the two into one is the mistake the whole
        // design exists to avoid.
        assertEquals(settings.minGapMinutes, config.minGapMinutes)
    }

    @Test
    fun `a tour night still plans in sleep mode and keeps the altitude floor`() {
        val config = UserSettings(tours = true, minAltitudeDegrees = 15f).toPlanConfig(emptyList())
        assertEquals(ViewingMode.SLEEP, config.mode)
        assertEquals(15.0, config.minAltitudeDegrees, 1e-9)
    }
}
