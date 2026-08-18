package com.pfooti.nightsky.sky

import java.io.File

/**
 * Exports [SkyCatalog] as JSON for the admin console (frontend/PLAN.md §8/M7).
 *
 * The console's corpus-health panel and the scriptwriting fact-checker both need
 * the object list — which lives here, in Kotlin — so this main writes it into
 * `packages/schema/src/catalog.json`, a generated-but-committed file that
 * `@nightsky/schema` re-exports typed. Run via `./gradlew :sky:exportCatalog`
 * whenever the catalog changes; the file's header says the same.
 *
 * JSON is emitted by hand: the values are ids, names and numbers, and a
 * serialization plugin is a heavy dependency for a build-time list.
 */
object ExportCatalog {

    private fun escape(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"")

    private fun SkyObject.toJson(): String {
        val fields = mutableListOf(
            "\"id\": \"${escape(id)}\"",
            "\"displayName\": \"${escape(displayName)}\"",
            "\"kind\": \"${kind.name}\"",
            "\"magnitude\": $magnitude",
            "\"appeal\": $appeal",
        )
        constellation?.let { fields.add("\"constellation\": \"${escape(it)}\"") }
        return "  { ${fields.joinToString(", ")} }"
    }

    @JvmStatic
    fun main(args: Array<String>) {
        val out = args.firstOrNull()?.removePrefix("--out=")
        val json = buildString {
            appendLine("[")
            appendLine(SkyCatalog.ALL.joinToString(",\n") { it.toJson() })
            appendLine("]")
        }
        if (out == null) {
            print(json)
        } else {
            File(out).writeText(json)
            println("wrote ${SkyCatalog.ALL.size} objects to $out")
        }
    }
}
