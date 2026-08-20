package com.pfooti.nightsky.ui.session

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.session.LocationSource
import com.pfooti.nightsky.session.PreviewNarration
import com.pfooti.nightsky.session.ResolvedSite
import com.pfooti.nightsky.session.SessionState
import com.pfooti.nightsky.session.SleepSessionService
import com.pfooti.nightsky.sky.EventKind
import com.pfooti.nightsky.sky.NightPlan
import com.pfooti.nightsky.sky.SkyEvent
import com.pfooti.nightsky.sky.ViewingMode
import com.pfooti.nightsky.ui.settings.FALLBACK_REGISTERS
import com.pfooti.nightsky.ui.settings.labelFor
import com.pfooti.nightsky.ui.theme.NightPalette
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

// 24-hour by design, not by locale: the mock's timeline reads as an ephemeris, and an ephemeris
// does not say "a.m.". Built per call so a locale change while the app runs still takes effect
// in the (locale-sensitive) month/day formatting Compose may add around it later.
private fun clockFormat(): DateTimeFormatter =
    DateTimeFormatter.ofPattern("HH:mm", Locale.getDefault())

@Composable
fun SessionScreen(
    container: AppContainer,
    onOpenSettings: () -> Unit,
) {
    val viewModel: SessionViewModel = viewModel(factory = SessionViewModel.factory(container))
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()
    val preview by viewModel.preview.collectAsStateWithLifecycle()
    val narratedIds by viewModel.narratedObjectIds.collectAsStateWithLifecycle()
    val clockOffsetHours by viewModel.clockOffsetHours.collectAsStateWithLifecycle()
    val previewNarration by viewModel.previewNarration.collectAsStateWithLifecycle()
    val catalogScripts by viewModel.catalogScripts.collectAsStateWithLifecycle()
    val catalogError by viewModel.catalogError.collectAsStateWithLifecycle()
    val catalogSynced by viewModel.catalogSynced.collectAsStateWithLifecycle()
    val anyScriptIds by viewModel.objectIdsWithAnyScript.collectAsStateWithLifecycle()
    val syncingCatalog by viewModel.syncingCatalog.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val context = LocalContext.current

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { viewModel.refreshPreview() }

    // On Android 13+ a foreground service's notification simply doesn't appear without this, which
    // would hide both the "now narrating" line and the stop button. The session runs either way, so
    // start it whatever the user answers.
    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { SleepSessionService.start(context) }

    val runningState = sessionState as? SessionState.Running

    // A peek surfaces the full timeline over the void; the next cue (or the night ending) sinks
    // the screen back, so a bedside phone never stays lit just because it was glanced at.
    var peeking by remember { mutableStateOf(false) }
    LaunchedEffect(runningState?.nowNarrating?.objectId, runningState == null) { peeking = false }

    // Eyes closed and running: the screen owes the room darkness, not information. Everything —
    // the timeline, the buttons, even errors — waits behind the peek.
    if (runningState != null && settings.viewingMode == ViewingMode.SLEEP && !peeking) {
        VoidPresentation(
            state = runningState,
            clockOffsetHours = clockOffsetHours,
            onPeek = { peeking = true },
        )
        return
    }

    Scaffold(
        topBar = {
            TonightHeader(
                postureLabel = when (settings.viewingMode) {
                    ViewingMode.SLEEP -> "Eyes closed"
                    ViewingMode.STARGAZING -> "Eyes open"
                },
                // While a peeked night runs, the posture label doubles as the way back down.
                onPostureTap = if (runningState != null && settings.viewingMode == ViewingMode.SLEEP) {
                    { peeking = false }
                } else null,
                onOpenSettings = onOpenSettings,
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 20.dp),
        ) {
            if (clockOffsetHours != 0) {
                ShiftedClockBanner(clockOffsetHours)
                Spacer(Modifier.height(12.dp))
            }

            when (val state = sessionState) {
                is SessionState.Running -> RunningHeader(state, onResume = viewModel::resumeSession)
                is SessionState.Preparing -> Text("Working out what's up…", style = MaterialTheme.typography.bodyLarge)
                is SessionState.Failed -> Text(state.message, color = MaterialTheme.colorScheme.error)
                is SessionState.Idle -> IdleHeader(preview, onGrantLocation = {
                    permissionLauncher.launch(
                        arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)
                    )
                }, hasLocationPermission = container.locationProvider.hasPermission())
            }

            Spacer(Modifier.height(16.dp))

            val running = sessionState is SessionState.Running || sessionState is SessionState.Preparing
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (running) {
                    OutlinedButton(
                        onClick = { SleepSessionService.stop(context) },
                        modifier = Modifier.weight(1f),
                    ) { Text("End the night") }
                } else {
                    Button(
                        onClick = {
                            if (needsNotificationPermission(context)) {
                                notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            } else {
                                SleepSessionService.start(context)
                            }
                        },
                        modifier = Modifier.weight(1f),
                    ) { Text("Begin") }
                    OutlinedButton(onClick = viewModel::refreshPreview) { Text("Refresh") }
                }
            }

            Spacer(Modifier.height(20.dp))

            // An empty catalogue is two states, not one, and they want opposite words. Nothing has
            // been fetched yet: the app has not finished setting itself up, so it says so and shows
            // no timeline — an empty list here would read as a sky with nothing in it. That gate is
            // unchanged and deliberate.
            if (catalogScripts.isEmpty() && !catalogSynced) {
                NoNarrationYet(
                    syncing = syncingCatalog,
                    error = catalogError,
                    onRetry = viewModel::syncCatalog,
                )
                return@Column
            }

            // The other state: the fetch worked and came back with nothing. That is a real answer
            // about the corpus, not a failure of the app, so the sky is still shown and the notice
            // sits above it. Before the two were distinguishable this rendered as the message
            // above, so a successful download looked exactly like a broken one and "Download
            // narration" appeared to do nothing (PROGRESS §3, walkthrough item 1).
            if (catalogScripts.isEmpty()) {
                NothingWrittenYet(
                    syncing = syncingCatalog,
                    error = catalogError,
                    onRetry = viewModel::syncCatalog,
                )
                Spacer(Modifier.height(16.dp))
            }

            val plan = runningState?.plan ?: (preview as? PreviewState.Ready)?.plan
            val completed = runningState?.completedObjectIds.orEmpty()
            val nowNarrating = runningState?.nowNarrating

            Box(Modifier.weight(1f)) {
                when {
                    plan != null -> EventList(
                        plan = plan,
                        completedObjectIds = completed,
                        nowNarratingId = nowNarrating?.objectId,
                        narratedObjectIds = narratedIds,
                        anyScriptObjectIds = anyScriptIds,
                        postureLabel = when (settings.viewingMode) {
                            ViewingMode.SLEEP -> "eyes closed"
                            ViewingMode.STARGAZING -> "eyes open"
                        },
                        preview = previewNarration,
                        onNarrateNow = viewModel::narrateNow,
                        onCancelPreview = viewModel::cancelNarrationPreview,
                    )
                    preview is PreviewState.Loading -> Loading()
                    preview is PreviewState.Failed -> Text(
                        (preview as PreviewState.Failed).message,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }

            if (plan != null && plan.hasDarkness) {
                RegisterFooter(
                    registerLabel = FALLBACK_REGISTERS.labelFor(settings.voiceSelection.cluster),
                    dawnUtcMillis = plan.windowEndUtcMillis,
                )
            }
        }
    }
}

/**
 * The mock's header: the screen's name in serif on the left, the posture in mono small caps on
 * the right, a hairline under both. The posture sits here because it is the answer to "why does
 * the timeline look like this" — it is state worn on the sleeve, not a control.
 */
@Composable
private fun TonightHeader(
    postureLabel: String,
    onPostureTap: (() -> Unit)?,
    onOpenSettings: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().statusBarsPadding()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 4.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Tonight", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.weight(1f))
            Text(
                postureLabel.uppercase(Locale.getDefault()),
                style = MaterialTheme.typography.labelMedium,
                color = NightPalette.Ink2,
                modifier = if (onPostureTap != null) {
                    Modifier.clickable(onClickLabel = "Back to the dark screen") { onPostureTap() }
                } else Modifier,
            )
            IconButton(onClick = onOpenSettings) {
                Icon(Icons.Filled.Settings, contentDescription = "Settings")
            }
        }
        HorizontalDivider(color = NightPalette.Line)
        // The rule needs air under it as well as over it. Without this the summary line sits flush
        // against the divider while the gap below the summary is visibly larger, so the whole block
        // reads as clinging to the bar (PROGRESS §3, walkthrough item 5). Owned by the header
        // rather than added to the body, so every screen state clears the rule by the same amount.
        Spacer(Modifier.height(16.dp))
    }
}

/**
 * The eyes-closed running screen: void, with only what is true right now.
 *
 * While a cue is being spoken, its name and position in ember — the one thing happening. Between
 * cues, a single timestamp in ink-3, deliberately the palette's dimmest step: legible from the
 * pillow if sought, invisible if not. A tap anywhere peeks the full timeline (where "End the
 * night" and any errors live); the next cue sinks it back.
 */
@Composable
private fun VoidPresentation(
    state: SessionState.Running,
    clockOffsetHours: Int,
    onPeek: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(NightPalette.Void)
            // No ripple: a flash of light on tap would defeat the screen's entire purpose.
            .semantics { contentDescription = "Show the timeline" }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onPeek,
            ),
        contentAlignment = Alignment.Center,
    ) {
        val now = state.nowNarrating
        if (now != null) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(horizontal = 32.dp),
            ) {
                Text(
                    now.displayName,
                    style = MaterialTheme.typography.headlineMedium,
                    color = NightPalette.Ember,
                    textAlign = TextAlign.Center,
                )
                Text(
                    now.positionPhrase,
                    style = MaterialTheme.typography.bodyLarge,
                    color = NightPalette.Ember,
                    textAlign = TextAlign.Center,
                )
            }
        } else {
            val line = when {
                state.isPaused -> "paused"
                else -> state.remainingEvents.firstOrNull()
                    ?.let { "next ${formatTime(it.timeUtcMillis)}" }
                    ?: "dawn ${formatTime(state.plan.windowEndUtcMillis)}"
            }
            Text(line, style = MaterialTheme.typography.labelMedium, color = NightPalette.Ink3)
        }
        if (clockOffsetHours != 0) {
            // The testing clock must never be mistakable for the real one, even here.
            Text(
                "clock shifted %+dh".format(clockOffsetHours),
                style = MaterialTheme.typography.labelSmall,
                color = NightPalette.Ink3,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 24.dp),
            )
        }
    }
}

/** The mock's footer: which register is speaking, and when the night ends. Metadata, so mono ink-3. */
@Composable
private fun RegisterFooter(registerLabel: String, dawnUtcMillis: Long) {
    Column {
        HorizontalDivider(color = NightPalette.Line)
        Row(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
            Text(registerLabel, style = MaterialTheme.typography.labelMedium, color = NightPalette.Ink3)
            Spacer(Modifier.weight(1f))
            Text(
                "Dawn ${formatTime(dawnUtcMillis)}",
                style = MaterialTheme.typography.labelMedium,
                color = NightPalette.Ink3,
            )
        }
    }
}

/**
 * Every time shown on this screen is in shifted time when the testing offset is on, so say so
 * loudly. Silently displaying 22:14 at three in the afternoon would be indistinguishable from a bug.
 */
@Composable
private fun ShiftedClockBanner(offsetHours: Int) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
        Column(Modifier.padding(12.dp)) {
            Text(
                "Clock shifted %+d hours".format(offsetHours),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary,
            )
            Text(
                "Times below are what the sky will be doing then, not now. " +
                    "Turn this off in Settings.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun IdleHeader(
    preview: PreviewState,
    hasLocationPermission: Boolean,
    onGrantLocation: () -> Unit,
) {
    when (preview) {
        is PreviewState.Loading -> Text("Working out what's up…", style = MaterialTheme.typography.bodyLarge)
        is PreviewState.Failed -> Text(preview.message, color = MaterialTheme.colorScheme.error)
        is PreviewState.Ready -> {
            PlanSummary(preview.site, preview.plan)
            if (!hasLocationPermission) {
                Spacer(Modifier.height(8.dp))
                OutlinedButton(onClick = onGrantLocation) { Text("Use my location") }
            }
        }
    }
}

@Composable
private fun RunningHeader(state: SessionState.Running, onResume: () -> Unit) {
    PlanSummary(state.site, state.plan)
    if (state.isPaused) {
        Spacer(Modifier.height(12.dp))
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
            Column(Modifier.padding(16.dp)) {
                Text("Paused", style = MaterialTheme.typography.labelMedium)
                Text(
                    state.pauseReason?.replaceFirstChar { it.uppercase() }
                        ?: "The night is holding where it is.",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(
                    "The plan is intact — cues more than ten minutes past will be skipped.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(8.dp))
                Button(onClick = onResume) { Text("Resume") }
            }
        }
    }
    state.lastError?.let { error ->
        Spacer(Modifier.height(8.dp))
        Text(error, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
    }
    if (state.musicKind == "none") {
        Spacer(Modifier.height(8.dp))
        Text(
            "No music app connected — narration will play over whatever is already on.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun PlanSummary(site: ResolvedSite, plan: NightPlan) {
    Column {
        if (!plan.hasDarkness) {
            Text("It never gets properly dark here tonight.", style = MaterialTheme.typography.bodyLarge)
            return
        }
        Text(
            "Dark from ${formatTime(plan.windowStartUtcMillis)} to ${formatTime(plan.windowEndUtcMillis)}",
            style = MaterialTheme.typography.bodyLarge,
        )
        Text(
            buildString {
                append("Moon ${(plan.moonIlluminatedFraction * 100).roundToInt()}% lit")
                append(if (plan.moonAboveHorizon) ", up" else ", below the horizon")
                append(" · ${"%.2f".format(site.site.latitudeDegrees)}, ${"%.2f".format(site.site.longitudeDegrees)}")
            },
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (site.source == LocationSource.FALLBACK) {
            // The sky above the listener and the sky being described may be different skies.
            Text(
                "Your device hasn't got a location fix, so this is the saved one. " +
                    "Set it by hand in Settings if it's wrong.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
    }
}

@Composable
private fun EventList(
    plan: NightPlan,
    completedObjectIds: Set<String>,
    nowNarratingId: String?,
    narratedObjectIds: Set<String>,
    anyScriptObjectIds: Set<String>,
    postureLabel: String,
    preview: PreviewNarration?,
    onNarrateNow: (SkyEvent) -> Unit,
    onCancelPreview: () -> Unit,
) {
    // How many cues will pass without a word. Counted here rather than inferred from the rows,
    // because the number is the point: with three-quarters of the catalog unscripted, a night
    // that says almost nothing is currently normal, and a timeline that did not admit that is
    // indistinguishable from a broken one.
    val silent = plan.events.count { it.objectId !in narratedObjectIds }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        item {
            Text(
                buildString {
                    append("Long-press a cue to hear it now.")
                    if (silent > 0) {
                        append("  ")
                        append("$silent of ${plan.events.size} will pass in silence.")
                    }
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = 8.dp),
            )
        }
        items(plan.events, key = { it.objectId }) { event ->
            EventRow(
                event = event,
                isDone = event.objectId in completedObjectIds,
                isCurrent = event.objectId == nowNarratingId,
                silence = silenceFor(event.objectId, narratedObjectIds, anyScriptObjectIds),
                postureLabel = postureLabel,
                preview = preview?.takeIf { it.event.objectId == event.objectId },
                onNarrateNow = { onNarrateNow(event) },
                onCancelPreview = onCancelPreview,
            )
        }
    }
}

/**
 * Why a cue will pass without a word — or [Silence.NONE] when it won't.
 *
 * The two silences are different problems and the walkthrough asked for them to be named
 * separately (PROGRESS §3, item 2): [WRONG_POSTURE] is an authoring gap on an object somebody has
 * already written about, and it is fixable by writing one more script; [UNWRITTEN] is the whole
 * scriptgen backlog. Reporting both as "no narration" hides the first inside the second.
 */
private enum class Silence { NONE, WRONG_POSTURE, UNWRITTEN }

private fun silenceFor(
    objectId: String,
    narratedObjectIds: Set<String>,
    anyScriptObjectIds: Set<String>,
): Silence = when {
    objectId in narratedObjectIds -> Silence.NONE
    objectId in anyScriptObjectIds -> Silence.WRONG_POSTURE
    else -> Silence.UNWRITTEN
}

/**
 * One timeline row, per the mock: `time | object | status` with the time and status in mono.
 *
 * Every row carries the 2dp left border — transparent except on the current cue — so becoming
 * "now" never reflows the list. The now-row is carried four ways (bar position, raised ground,
 * name weight, ember) so it still reads with the color drained out; done rows drop to ink-3,
 * the disabled step, because a passed cue is exactly that.
 */
@Composable
private fun EventRow(
    event: SkyEvent,
    isDone: Boolean,
    isCurrent: Boolean,
    silence: Silence,
    postureLabel: String,
    preview: PreviewNarration?,
    onNarrateNow: () -> Unit,
    onCancelPreview: () -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    val metaColor = if (isCurrent) NightPalette.Ember else NightPalette.Ink3
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .background(if (isCurrent) NightPalette.Raised else Color.Transparent)
            .combinedClickable(
                // A plain tap stays inert: the timeline is a schedule, not a menu, and a
                // mis-tap in the dark must never start talking.
                onClick = {},
                onLongClick = {
                    // Synthesis can take a few seconds, so the haptic is the only immediate
                    // confirmation the press registered.
                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    onNarrateNow()
                },
                onLongClickLabel = "Play this narration now",
            ),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .width(2.dp)
                .fillMaxHeight()
                .background(if (isCurrent) NightPalette.Ember else Color.Transparent)
        )
        Text(
            formatTime(event.timeUtcMillis),
            style = MaterialTheme.typography.labelMedium,
            color = metaColor,
            modifier = Modifier.padding(start = 10.dp).width(48.dp),
        )
        Column(Modifier.padding(start = 8.dp, top = 6.dp, bottom = 6.dp).weight(1f)) {
            Text(
                event.displayName,
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = if (isCurrent) FontWeight.SemiBold else FontWeight.Normal,
                color = when {
                    isCurrent -> NightPalette.Ink
                    isDone -> NightPalette.Ink3
                    else -> NightPalette.Ink2
                },
            )
            Text(
                event.positionPhrase + when (silence) {
                    Silence.NONE -> ""
                    Silence.WRONG_POSTURE -> " · no script for $postureLabel"
                    Silence.UNWRITTEN -> " · no narration yet"
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (preview is PreviewNarration.Failed) {
                Text(
                    preview.message,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
        Box(Modifier.padding(horizontal = 8.dp)) {
            when (preview) {
                is PreviewNarration.Synthesising -> CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                )
                is PreviewNarration.Speaking -> TextButton(onClick = onCancelPreview) { Text("Stop") }
                else -> Text(
                    if (isCurrent) "now" else verb(event.kind),
                    style = MaterialTheme.typography.labelSmall,
                    color = metaColor,
                )
            }
        }
    }
}

/** First run with no connection: the one state where the app genuinely has nothing to say. */
@Composable
private fun NoNarrationYet(syncing: Boolean, error: String?, onRetry: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        Text("No narration downloaded yet", style = MaterialTheme.typography.titleMedium)
        Text(
            "The words are kept on the server rather than in the app, so the first run needs a " +
                "connection. After that it works from what has been downloaded.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        if (syncing) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        } else {
            Button(onClick = onRetry) { Text("Download narration") }
        }
        error?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        }
    }
}

/**
 * The corpus downloaded and is empty. A different sentence from [NoNarrationYet] on purpose.
 *
 * This one is about the server, not the phone, so it offers no remedy the user can act on beyond
 * checking again — and it says the download worked, because the whole failure it exists to prevent
 * was a working download that looked broken. The timeline stays on screen underneath it: the sky
 * is still worth showing even when nothing can be said about it.
 */
@Composable
private fun NothingWrittenYet(syncing: Boolean, error: String?, onRetry: () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Nothing written yet", style = MaterialTheme.typography.titleMedium)
            Text(
                "The narration list downloaded fine — there is just nothing in it for this " +
                    "language yet. Tonight's sky is below; it will pass in silence.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (syncing) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                OutlinedButton(onClick = onRetry) { Text("Check again") }
            }
            // Reachable when an empty list was cached and a later refresh failed: the copy
            // above is then describing the *last successful* fetch, not this one, and the
            // difference matters enough to show. Without it the screen would claim a
            // download worked while a download was failing.
            error?.let {
                Text(
                    "The last check did not get through: $it",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}

@Composable
private fun Loading() {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CircularProgressIndicator()
        Spacer(Modifier.height(12.dp))
        Text("Computing tonight's sky", textAlign = TextAlign.Center)
    }
}

/** True when this device gates notifications behind a runtime grant we haven't been given yet. */
private fun needsNotificationPermission(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
        PackageManager.PERMISSION_GRANTED

private fun verb(kind: EventKind): String = when (kind) {
    EventKind.RISING -> "rising"
    EventKind.CULMINATING -> "at its highest"
    EventKind.DESCENDING -> "on its way down"
}

private fun formatTime(utcMillis: Long): String =
    clockFormat().format(Instant.ofEpochMilli(utcMillis).atZone(ZoneId.systemDefault()))
