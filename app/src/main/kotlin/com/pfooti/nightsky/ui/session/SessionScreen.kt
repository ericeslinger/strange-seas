package com.pfooti.nightsky.ui.session

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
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
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

// Built per call rather than held in a field: a cached formatter would keep whatever locale was
// current when the class loaded, and get it wrong if the user changes locale while the app runs.
private fun clockFormat(): DateTimeFormatter =
    DateTimeFormatter.ofPattern("h:mm a", Locale.getDefault())

@OptIn(ExperimentalMaterial3Api::class)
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
    val syncingCatalog by viewModel.syncingCatalog.collectAsStateWithLifecycle()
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

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Tonight") },
                actions = {
                    IconButton(onClick = onOpenSettings) {
                        Icon(Icons.Filled.Settings, contentDescription = "Settings")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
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

            // Nothing can be narrated until the catalogue has been fetched once. Said plainly
            // rather than shown as an empty timeline, which would look like a sky with nothing in
            // it — the app deliberately ships no bundled snapshot, so this is a real, if rare,
            // first-run state.
            if (catalogScripts.isEmpty()) {
                NoNarrationYet(
                    syncing = syncingCatalog,
                    error = catalogError,
                    onRetry = viewModel::syncCatalog,
                )
                return@Column
            }

            val plan = (sessionState as? SessionState.Running)?.plan
                ?: (preview as? PreviewState.Ready)?.plan
            val completed = (sessionState as? SessionState.Running)?.completedObjectIds.orEmpty()
            val nowNarrating = (sessionState as? SessionState.Running)?.nowNarrating

            when {
                plan != null -> EventList(
                    plan = plan,
                    completedObjectIds = completed,
                    nowNarratingId = nowNarrating?.objectId,
                    narratedObjectIds = narratedIds,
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
    state.nowNarrating?.let { event ->
        Spacer(Modifier.height(12.dp))
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
            Column(Modifier.padding(16.dp)) {
                Text("Now", style = MaterialTheme.typography.labelMedium)
                Text(event.displayName, style = MaterialTheme.typography.headlineSmall)
                Text(event.positionPhrase, style = MaterialTheme.typography.bodyMedium)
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
    preview: PreviewNarration?,
    onNarrateNow: (SkyEvent) -> Unit,
    onCancelPreview: () -> Unit,
) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        item {
            Text(
                "Long-press a cue to hear it now.",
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
                hasAudio = event.objectId in narratedObjectIds,
                preview = preview?.takeIf { it.event.objectId == event.objectId },
                onNarrateNow = { onNarrateNow(event) },
                onCancelPreview = onCancelPreview,
            )
        }
    }
}

@Composable
private fun EventRow(
    event: SkyEvent,
    isDone: Boolean,
    isCurrent: Boolean,
    hasAudio: Boolean,
    preview: PreviewNarration?,
    onNarrateNow: () -> Unit,
    onCancelPreview: () -> Unit,
) {
    val emphasis = when {
        isCurrent -> MaterialTheme.colorScheme.primary
        isDone -> MaterialTheme.colorScheme.outline
        else -> MaterialTheme.colorScheme.onBackground
    }
    val haptics = LocalHapticFeedback.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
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
            )
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            formatTime(event.timeUtcMillis),
            style = MaterialTheme.typography.bodyMedium,
            color = emphasis,
        )
        Column(Modifier.padding(start = 16.dp).weight(1f)) {
            Text(event.displayName, style = MaterialTheme.typography.bodyLarge, color = emphasis)
            Text(
                "${verb(event.kind)} · ${event.positionPhrase}" + if (hasAudio) "" else " · no narration yet",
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
        when (preview) {
            is PreviewNarration.Synthesising -> CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
            )
            is PreviewNarration.Speaking -> TextButton(onClick = onCancelPreview) { Text("Stop") }
            else -> Unit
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
