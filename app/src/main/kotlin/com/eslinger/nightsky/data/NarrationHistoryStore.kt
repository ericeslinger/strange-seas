package com.eslinger.nightsky.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.historyStore: DataStore<Preferences> by preferencesDataStore(name = "narration_history")

/**
 * Remembers which objects were narrated recently so [com.eslinger.nightsky.sky.SkyEngine] can
 * demote them. The sky barely changes from one night to the next, so without this the app would
 * tell you about Vega every single night.
 *
 * Stored newest-first as a plain delimited string — a list this short does not justify a database.
 */
class NarrationHistoryStore(private val context: Context) {

    val recentIds: Flow<List<String>> = context.historyStore.data.map { prefs ->
        prefs[KEY]?.split(SEPARATOR)?.filter { it.isNotBlank() } ?: emptyList()
    }

    suspend fun recordNarrated(objectId: String) {
        context.historyStore.edit { prefs ->
            val current = prefs[KEY]?.split(SEPARATOR)?.filter { it.isNotBlank() } ?: emptyList()
            val updated = (listOf(objectId) + current.filterNot { it == objectId }).take(MAX_HISTORY)
            prefs[KEY] = updated.joinToString(SEPARATOR)
        }
    }

    suspend fun snapshot(): List<String> = recentIds.first()

    suspend fun clear() {
        context.historyStore.edit { it.remove(KEY) }
    }

    private companion object {
        val KEY = stringPreferencesKey("recent_object_ids")
        const val SEPARATOR = ","

        /** Roughly two weeks of nights at ten narrations each. */
        const val MAX_HISTORY = 140
    }
}
