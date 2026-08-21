package com.pfooti.nightsky.journey

import android.Manifest
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.rule.GrantPermissionRule
import com.pfooti.nightsky.MainActivity
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The same journeys, driven through the screens a person actually touches.
 *
 * [NightJourneyTest] drives `SessionController` directly, which proves the machinery works. These
 * prove the machinery is *reachable* — that the plan renders, that a long-press is wired to the
 * preview, that Begin starts a night and End stops it. Both layers are worth having: a screen can
 * be perfect over a broken engine, and an engine perfect behind a button that does nothing.
 */
@RunWith(AndroidJUnit4::class)
class UiJourneyTest {

    /**
     * Empty rather than `createAndroidComposeRule<MainActivity>()`, which launches the Activity as
     * the rule is applied — before the fakes are installed. The Activity reads the container at
     * `setContent`, so the test has to get there first.
     */
    @get:Rule val compose = createEmptyComposeRule()

    /** Begin asks for this on Android 13+; granting up front keeps a dialog out of the journey. */
    @get:Rule val notifications: GrantPermissionRule =
        GrantPermissionRule.grant(Manifest.permission.POST_NOTIFICATIONS)

    private lateinit var harness: JourneyHarness
    private var scenario: ActivityScenario<MainActivity>? = null

    @Before fun setUp() { harness = JourneyHarness() }

    @After fun tearDown() {
        scenario?.close()
        if (::harness.isInitialized) harness.stop()
    }

    private fun launch() {
        scenario = ActivityScenario.launch(MainActivity::class.java)
    }

    /** Waits for text to appear, polling rather than requiring the whole tree to go idle. */
    private fun awaitText(text: String, substring: Boolean = true, timeoutMillis: Long = 20_000) {
        compose.waitUntil(timeoutMillis) {
            compose.onAllNodesWithText(text, substring = substring)
                .fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun the_tonight_screen_shows_the_night_it_planned() {
        harness.start()
        launch()

        awaitText("Dark from")
        // The affordance has to be discoverable, or the feature may as well not exist.
        compose.onNodeWithText("Long-press a cue to hear it now.").assertExists()
        // The posture is worn in the header, and the register in the footer — both from the
        // settled design's Tonight mock.
        compose.onNodeWithText("EYES CLOSED").assertExists()
        compose.onNodeWithText("Far Country").assertExists()
        awaitText("Dawn ")

        val plan = harness.planTonight()
        val firstCue = plan.events.first().displayName
        awaitText(firstCue)
    }

    @Test
    fun long_pressing_a_cue_speaks_it() {
        harness.start()
        launch()
        awaitText("Dark from")

        val plan = harness.planTonight()
        val cue = plan.events.first {
            harness.container.catalog.hasScriptFor(it.objectId, SLEEP)
        }.displayName
        awaitText(cue)

        val before = harness.speech.callCount
        compose.onNodeWithText(cue, substring = true).performTouchInput { longClick() }

        // The audible outcome, not merely a state flag: something was actually synthesised.
        compose.waitUntil(30_000) { harness.speech.callCount > before }
        assertTrue("a long-press should synthesise once", harness.speech.callCount > before)
    }

    @Test
    fun beginning_a_night_and_ending_it_again() {
        harness.start()
        launch()
        awaitText("Dark from")

        compose.onNodeWithText("Begin").performClick()

        // A running night always sinks the screen to the void (eyes-closed is the product);
        // the timeline — and "End the night" — live behind a peek. Waiting on the void (not on
        // the button, which flashes past during Preparing) is what makes this deterministic.
        compose.waitUntil(20_000) {
            compose.onAllNodesWithContentDescription("Show the timeline")
                .fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithContentDescription("Show the timeline").performClick()

        awaitText("End the night")
        compose.onNodeWithText("End the night").performClick()
        awaitText("Begin", substring = false)
    }

    @Test
    fun settings_has_the_three_panels_and_remembers_the_playlist() {
        harness.start()
        launch()
        awaitText("Dark from")

        compose.onNodeWithContentDescription("Settings").performClick()
        awaitText("Narration", substring = false)
        compose.onNodeWithText("Advanced").assertExists()
        compose.onNodeWithText("Music").assertExists()

        // The register list is the narration panel's first section, defaulting to Far Country.
        // (The posture control above the tabs left with the Eyes-open posture, N6.)
        awaitText("Far Country", substring = true)
        compose.onNodeWithText("Eyes open").assertDoesNotExist()

        // Advanced owns the sky knobs the posture would otherwise set.
        compose.onNodeWithText("Advanced").performClick()
        awaitText("Ignore anything below")

        // Music shows the confirmed playlist rather than a raw URI.
        compose.onNodeWithText("Music").performClick()
        awaitText("Fixture Bed")
        compose.onNodeWithText("Duck the music").assertExists()
        compose.onNodeWithText("Pause it").assertExists()
    }

    @Test
    fun about_holds_the_name_and_its_provenance() {
        harness.start()
        launch()
        awaitText("Dark from")

        compose.onNodeWithContentDescription("Settings").performClick()
        awaitText("Narration", substring = false)
        compose.onNodeWithText("About Strange Seas").performScrollTo().performClick()

        // The epigraph is the name's provenance; About is its home in the app.
        awaitText("Voyaging through strange seas", substring = true)
        compose.onNodeWithText("A sea of stars.").assertExists()
    }

    @Test
    fun signed_out_shows_the_gate_and_signing_in_opens_the_night() {
        // The gate is the first thing a new tester meets, and it is the only screen that can be
        // reached without an account — so it is worth proving it both blocks and gets out of the way.
        harness.startSignedOut()
        launch()
        awaitText("Sign in", substring = true)
        compose.onNodeWithText("Strange Seas").assertExists()

        // "Sign in" also appears in the explanatory paragraph, so match the clickable one rather
        // than the copy — which also keeps the test from breaking when the wording is tuned.
        compose.onNode(hasText("Sign in", substring = true) and hasClickAction()).performClick()
        awaitText("Dark from")
    }

    @Test
    fun signing_out_returns_to_the_gate() {
        harness.start()
        launch()
        awaitText("Dark from")

        compose.onNodeWithContentDescription("Settings").performClick()
        awaitText("Narration", substring = false)
        compose.onNodeWithText("Sign out").performClick()

        awaitText("Strange Seas")
    }

    @Test
    fun a_first_run_with_no_network_says_so_rather_than_showing_an_empty_sky() {
        harness.startWithNoNarration()
        launch()

        awaitText("No narration downloaded yet")
        compose.onNodeWithText("Download narration").assertExists()
        // The distinction that matters: not an empty timeline, which would read as a sky with
        // nothing in it rather than an app that has not finished setting itself up.
        compose.onNodeWithText("Long-press a cue to hear it now.").assertDoesNotExist()
    }

    @Test
    fun an_empty_corpus_is_not_reported_as_a_missing_download() {
        // The walkthrough failure, pinned: `listScripts` succeeds and returns zero rows. That is
        // an answer about the corpus, not a broken connection, and saying "the first run needs a
        // connection" over a connection that worked sent an evening chasing a bug that was not
        // there. The two empty states must never render the same screen again.
        harness.startWithAnEmptyCorpus()
        launch()

        awaitText("Nothing written yet")
        compose.onNodeWithText("No narration downloaded yet").assertDoesNotExist()
        // And the sky stays on screen: there is nothing to say about it, but it is still up there.
        awaitText("Dark from")
    }

    @Test
    fun a_cue_with_no_script_admits_the_silence() {
        harness.startWithAnEmptyCorpus()
        launch()
        awaitText("Dark from")

        // Nothing is written for any object, so every cue names its silence. (There is one kind
        // of silence since N6 — the posture split went with the Eyes-open posture; the console's
        // queue view owns the backlog nuance.)
        awaitText("no narration yet")
    }

    @Test
    fun the_local_voice_test_toggle_reveals_the_button() {
        // N12 (temporary): off by default — no "local" clutter on a normal timeline — and on when
        // the Testing toggle says so. The actual on-device render is not exercised here: whether
        // the AVD image ships a speech engine is not this suite's business.
        harness.start { it.copy(localVoiceTest = true) }
        launch()
        awaitText("Dark from")
        awaitText("local", substring = false)
    }

    @Test
    fun the_shifted_clock_says_so_on_the_face_of_it() {
        // Silently showing 22:14 at three in the afternoon is indistinguishable from a bug, so the
        // banner is part of the contract rather than decoration.
        harness.start { it.copy(clockOffsetHours = 5) }
        launch()
        awaitText("Clock shifted")
    }

    private companion object {
        val SLEEP = com.pfooti.nightsky.sky.ViewingMode.SLEEP
    }
}
