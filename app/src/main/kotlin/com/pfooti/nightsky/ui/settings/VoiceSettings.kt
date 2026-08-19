package com.pfooti.nightsky.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.pfooti.nightsky.tts.ClusterInfo
import com.pfooti.nightsky.tts.Registers

/**
 * The four registers, offline. Labels only — descriptions are the server's to word — so the
 * picker still works on a night with no network, just with less to say about each choice.
 */
val FALLBACK_REGISTERS: List<ClusterInfo> = listOf(
    ClusterInfo(Registers.FIELDNOTE, "Fieldnote", "", null),
    ClusterInfo(Registers.DEEP_FIELD, "Deep Field", "", null),
    ClusterInfo(Registers.FAR_COUNTRY, "Far Country", "", null),
    ClusterInfo(Registers.CLOSE, "Close", "", null),
)

/** The register's display label, from the server list when it is loaded. */
fun List<ClusterInfo>.labelFor(clusterId: String): String =
    firstOrNull { it.id == clusterId }?.label
        ?: FALLBACK_REGISTERS.firstOrNull { it.id == clusterId }?.label
        ?: clusterId

/**
 * One selectable register row: radio, label, and the server's description underneath.
 *
 * A radio list rather than a dropdown because there are only five choices and the descriptions
 * are the point — how a register *reads* is what someone is choosing between, and a menu would
 * hide exactly that.
 */
@Composable
fun RegisterRow(
    label: String,
    description: String,
    selected: Boolean,
    onSelect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .selectable(selected = selected, onClick = onSelect, role = Role.RadioButton)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RadioButton(selected = selected, onClick = null)
        Column {
            Text(label, style = MaterialTheme.typography.bodyLarge)
            if (description.isNotBlank()) {
                Text(
                    description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** The register list: "matched to posture" first, then the four registers by name. */
@Composable
fun RegisterList(
    clusters: List<ClusterInfo>,
    selectedCluster: String?,
    postureCluster: String,
    onSelect: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.selectableGroup()) {
        RegisterRow(
            label = "Matched to posture (${clusters.labelFor(postureCluster)})",
            description = "Eyes closed gets Far Country; eyes open gets Fieldnote.",
            selected = selectedCluster == null,
            onSelect = { onSelect(null) },
        )
        clusters.forEach { cluster ->
            RegisterRow(
                label = cluster.label,
                description = cluster.description,
                selected = selectedCluster == cluster.id,
                onSelect = { onSelect(cluster.id) },
            )
        }
    }
}

@Composable
fun VoiceStatusLine(text: String, isError: Boolean = false) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        horizontalArrangement = Arrangement.Start,
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodySmall,
            color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
