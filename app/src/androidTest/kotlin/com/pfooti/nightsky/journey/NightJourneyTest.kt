package com.pfooti.nightsky.journey

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.pfooti.nightsky.data.MusicUnderNarration
import com.pfooti.nightsky.session.SessionState
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.flow.first
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The journeys that matter, run against the real session machinery.
 *
 * These exist because every regression this project has had so far was found by hand, on a phone,
 * at night: a wake lock released a tenth of a second into the night, a session that silently never
 * started its music, a clip that kept talking after the headphones were gone. All three are
 * interaction bugs invisible to unit tests and invisible on screen.
 */
@RunWith(AndroidJUnit4::class)
class NightJourneyTest {

    private lateinit var harness: JourneyHarness

    @Before fun setUp() { harness = JourneyHarness() }

    @After fun tearDown() { if (::harness.isInitialized) harness.stop() }

    @Test
    fun a_night_can_be_planned_from_the_evening() {
        harness.start()
        val plan = harness.planTonight()

        assertTrue("expected darkness tonight over SF", plan.hasDarkness)
        assertTrue("expected cues, got none", plan.events.isNotEmpty())
        assertTrue(
            "every cue should fall inside the window",
            plan.events.all { it.timeUtcMillis in plan.windowStartUtcMillis..plan.windowEndUtcMillis },
        )
    }

    @Test
    fun a_cue_synthesises_speaks_and_releases() = runBlocking {
        harness.start()
        val plan = harness.planTonight()
        val first = plan.events.first { harness.container.library.hasScriptFor(it.objectId, MODE_SLEEP) }

        // Stand just before the cue so the session has almost nothing to wait for.
        harness.standJustBefore(first.timeUtcMillis, millisBefore = 1_500)
        harness.container.sessionController.start()

        val narrating = awaitRunning { it.nowNarrating != null }
        assertEquals(
            "the wrong cue fired",
            first.objectId,
            narrating.nowNarrating?.objectId,
        )
        assertTrue("nothing was synthesised", harness.speech.callCount >= 1)

        // And it must end: a cue that never releases holds ducking focus for the rest of the night.
        //
        // Waiting on completion itself rather than on `nowNarrating == null`, which is true both
        // before the clip starts *and* in the gap after it clears but before the cue is marked
        // done. Waiting on the proxy raced that gap and failed about half the time.
        val finished = awaitRunning(timeoutMillis = 30_000) {
            it.completedObjectIds.contains(first.objectId)
        }
        assertEquals("nothing should still be speaking", null, finished.nowNarrating)
    }

    @Test
    fun the_music_bed_starts_and_is_handed_back_when_the_night_stops() = runBlocking {
        harness.start()
        harness.container.sessionController.start()
        awaitRunning { true }

        withTimeout(15_000) {
            while (harness.music.callsMatching("playLoop").isEmpty()) delay(100)
        }
        assertTrue("the bed should have been connected", harness.music.calls.contains("connect"))

        harness.container.sessionController.stop()
        withTimeout(10_000) {
            while (!harness.music.calls.contains("disconnect")) delay(100)
        }
    }

    @Test
    fun pausing_stops_the_clip_and_resuming_carries_on() = runBlocking {
        harness.start()
        val plan = harness.planTonight()
        val first = plan.events.first { harness.container.library.hasScriptFor(it.objectId, MODE_SLEEP) }

        harness.standJustBefore(first.timeUtcMillis, millisBefore = 1_500)
        harness.container.sessionController.start()
        awaitRunning { it.nowNarrating != null }

        // The case this is really about: earbuds powering off mid-sentence.
        harness.container.sessionController.pause("test: headphones disconnected")
        val paused = awaitRunning { it.isPaused }
        assertNotNull("a pause should say why", paused.pauseReason)

        // The clip must actually stop, not merely be flagged.
        val stopped = awaitRunning(timeoutMillis = 15_000) { it.nowNarrating == null }
        assertTrue(stopped.isPaused)

        harness.container.sessionController.resume()
        val resumed = awaitRunning { !it.isPaused }
        assertFalse(resumed.isPaused)
    }

    @Test
    fun in_pause_mode_the_bed_is_stopped_around_the_cue_and_restarted_after() = runBlocking {
        harness.start { it.copy(musicUnderNarration = MusicUnderNarration.PAUSE) }
        val plan = harness.planTonight()
        val first = plan.events.first { harness.container.library.hasScriptFor(it.objectId, MODE_SLEEP) }

        harness.standJustBefore(first.timeUtcMillis, millisBefore = 1_500)
        harness.container.sessionController.start()
        awaitRunning { it.nowNarrating != null }
        awaitRunning(timeoutMillis = 30_000) { it.nowNarrating == null }

        // Order is the whole point: pausing *after* the words start, or resuming before they end,
        // both sound broken while a call-count assertion would pass either way.
        val relevant = harness.music.calls.filter { it == "pause" || it == "resume" }
        assertTrue("expected the bed to be paused for the cue, got $relevant", relevant.isNotEmpty())
        assertEquals("pause must come first", "pause", relevant.first())
        assertTrue("the bed must be given back", relevant.contains("resume"))
    }

    @Test
    fun a_failed_synthesis_does_not_end_the_night() = runBlocking {
        harness.start()
        val plan = harness.planTonight()
        val first = plan.events.first { harness.container.library.hasScriptFor(it.objectId, MODE_SLEEP) }

        harness.speech.failNext = true
        harness.standJustBefore(first.timeUtcMillis, millisBefore = 1_500)
        harness.container.sessionController.start()

        // The night must survive: one bad clip is not a reason to stop narrating to someone asleep.
        val state = awaitRunning(timeoutMillis = 30_000) { it.completedObjectIds.isNotEmpty() }
        assertTrue(state.completedObjectIds.contains(first.objectId))
    }

    /** Waits for the session to reach a Running state satisfying [predicate]. */
    private suspend fun awaitRunning(
        timeoutMillis: Long = 20_000,
        predicate: (SessionState.Running) -> Boolean,
    ): SessionState.Running = withTimeout(timeoutMillis) {
        harness.container.sessionController.state
            .first { it is SessionState.Running && predicate(it) } as SessionState.Running
    }

    private companion object {
        val MODE_SLEEP = com.pfooti.nightsky.sky.ViewingMode.SLEEP
    }
}
