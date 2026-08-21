package com.pfooti.nightsky.tts

import android.util.Base64
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.functions.FirebaseFunctionsException
import com.pfooti.nightsky.BuildConfig
import com.pfooti.nightsky.narration.ScriptMeta
import com.pfooti.nightsky.narration.toKindOrNull
import com.pfooti.nightsky.narration.toModeOrNull
import kotlinx.coroutines.tasks.await

/**
 * Speech from the Cloud Function proxy.
 *
 * This is why the app no longer carries a Google credential. It used to ship a service-account
 * private key in `assets/`, recoverable from the APK with `unzip` and spendable against the
 * project's Text-to-Speech bill; now the only thing it holds is the signed-in user's token, and
 * the credential that can actually buy speech never leaves Google's infrastructure.
 *
 * It also cannot ask for arbitrary speech. It names a script the server already has and says how it
 * would like it read. The worst an allowed account can do is re-render a fixed catalogue.
 */
class CallableSpeechApi : SpeechApi {

    private val functions: FirebaseFunctions = FirebaseFunctions.getInstance(REGION).apply {
        if (BuildConfig.USE_FIREBASE_EMULATOR) {
            // 10.0.2.2 is the host as seen from the Android emulator; a physical device cannot
            // reach it. See PROGRESS.md §8.
            useEmulator(EMULATOR_HOST, EMULATOR_FUNCTIONS_PORT)
        }
    }

    override suspend fun synthesize(scriptId: String, voice: VoiceSelection): Spoken {
        // A register and nothing else: the server refuses a cluster mixed with explicit knobs,
        // because the mapping is its to own.
        val payload = mapOf(
            "item" to scriptId,
            "language" to voice.languageCode,
            "voiceParams" to mapOf("cluster" to voice.cluster),
        )
        val result = call("synthesize", payload)
        val audio = result["audioContent"] as? String
            ?: throw TtsException(0, "The narration service returned no audio.")

        // The server's account of what it actually rendered, not what was asked for. Sorted so the
        // same render always produces the same key regardless of map ordering.
        val rendered = (result["rendered"] as? Map<*, *>).orEmpty()
        val signature = rendered.entries
            .filterNot { it.key == "fixture" }
            .sortedBy { it.key.toString() }
            .joinToString("|") { "${it.key}=${it.value}" }

        return Spoken(Base64.decode(audio, Base64.DEFAULT), signature)
    }

    override suspend fun listClusters(languageCode: String): List<ClusterInfo> {
        val result = call("listClusters", mapOf("language" to languageCode))
        val clusters = result["clusters"] as? List<*> ?: return emptyList()
        return clusters.filterIsInstance<Map<*, *>>().mapNotNull { entry ->
            val id = entry["id"] as? String ?: return@mapNotNull null
            ClusterInfo(
                id = id,
                label = entry["label"] as? String ?: id,
                description = entry["description"] as? String ?: "",
                renderKey = entry["renderKey"] as? String,
            )
        }
    }

    override suspend fun listScripts(languageCode: String): List<ScriptMeta> {
        val result = call("listScripts", mapOf("language" to languageCode))
        val scripts = result["scripts"] as? List<*> ?: return emptyList()
        return scripts.filterIsInstance<Map<*, *>>().mapNotNull { entry ->
            val id = entry["id"] as? String ?: return@mapNotNull null
            ScriptMeta(
                id = id,
                objectId = entry["objectId"] as? String ?: "",
                mode = (entry["mode"] as? String).toModeOrNull(),
                kind = (entry["kind"] as? String).toKindOrNull(),
                variant = entry["variant"] as? String ?: "01",
                tags = (entry["tags"] as? List<*>)?.filterIsInstance<String>().orEmpty(),
                // Callables hand numbers back as Double or Integer depending on the value.
                revision = (entry["revision"] as? Number)?.toInt() ?: 1,
            )
        }
    }

    override suspend fun fetchScriptText(scriptId: String): ScriptText {
        val result = call("getScriptText", mapOf("item" to scriptId))
        val text = result["text"] as? String
            ?: throw TtsException(0, "The narration service returned no text.")
        return ScriptText(text = text, revision = (result["revision"] as? Number)?.toInt() ?: 1)
    }

    @Suppress("UNCHECKED_CAST")
    private suspend fun call(name: String, payload: Map<String, Any?>): Map<String, Any?> = try {
        val response = functions.getHttpsCallable(name).call(payload).await()
        response.getData() as? Map<String, Any?> ?: emptyMap()
    } catch (error: FirebaseFunctionsException) {
        throw TtsException(error.code.toHttpStatus(), error.message.orEmpty())
    }

    /**
     * Maps callable status codes onto HTTP, because [TtsException] already speaks HTTP and the UI
     * already says something useful per status. Keeping one vocabulary beats teaching it a second.
     */
    private fun FirebaseFunctionsException.Code.toHttpStatus(): Int = when (this) {
        FirebaseFunctionsException.Code.UNAUTHENTICATED -> 401
        FirebaseFunctionsException.Code.PERMISSION_DENIED -> 403
        FirebaseFunctionsException.Code.NOT_FOUND -> 404
        FirebaseFunctionsException.Code.RESOURCE_EXHAUSTED -> 429
        FirebaseFunctionsException.Code.INVALID_ARGUMENT,
        FirebaseFunctionsException.Code.FAILED_PRECONDITION -> 400
        else -> 500
    }

    private fun Map<*, *>?.orEmpty(): Map<*, *> = this ?: emptyMap<Any, Any>()

    private companion object {
        const val REGION = "us-central1"
        const val EMULATOR_HOST = "10.0.2.2"
        const val EMULATOR_FUNCTIONS_PORT = 5001
    }
}
