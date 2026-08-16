package com.eslinger.nightsky.narration

import com.eslinger.nightsky.sky.EventKind
import com.eslinger.nightsky.sky.ViewingMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Parses the real script files the way the app does.
 *
 * NarrationScriptLibrary needs an AssetManager, so the parsing rules are re-stated here and checked
 * against the actual content. That is a duplication, but the alternative is that a malformed script
 * is only discovered by a sleeping user hearing silence.
 */
class ScriptFrontMatterTest {

    private val scriptsDir = File("../content/scripts")

    private data class Parsed(val meta: Map<String, String>, val body: String, val file: File)

    private fun parseAll(): List<Parsed> = scriptsDir.listFiles { f -> f.extension == "md" }
        .orEmpty()
        .sorted()
        .map { file ->
            val raw = file.readText()
            assertTrue("${file.name} must start with front matter", raw.startsWith("---"))
            val parts = raw.split("---", limit = 3)
            assertEquals("${file.name} has unterminated front matter", 3, parts.size)
            val meta = parts[1].lineSequence()
                .mapNotNull { line ->
                    val trimmed = line.trim()
                    if (trimmed.isEmpty()) return@mapNotNull null
                    val key = trimmed.substringBefore(':')
                    val value = trimmed.substringAfter(':', "").trim().trim('"')
                    if (value.isEmpty()) null else key.trim() to value
                }
                .toMap()
            Parsed(meta, parts[2].trim(), file)
        }

    @Test
    fun `every script parses into something speakable`() {
        val scripts = parseAll()
        assertTrue("expected scripts in ${scriptsDir.absolutePath}", scripts.isNotEmpty())

        for ((meta, body, file) in scripts) {
            assertTrue("${file.name} has no id", meta["id"]?.isNotBlank() == true)
            assertTrue("${file.name} has an empty body", body.length > 200)

            meta["kind"]?.takeUnless { it == "any" }?.let { kind ->
                assertTrue(
                    "${file.name} has unknown kind '$kind'",
                    EventKind.entries.any { it.name.equals(kind, ignoreCase = true) },
                )
            }
            meta["mode"]?.takeUnless { it == "any" }?.let { mode ->
                assertTrue(
                    "${file.name} has unknown mode '$mode'",
                    ViewingMode.entries.any { it.name.equals(mode, ignoreCase = true) },
                )
            }

            // Front matter must never reach the synthesiser — it would be read aloud verbatim.
            assertNull("${file.name} body still contains front matter", Regex("^\\w+:\\s").find(body))
        }
    }

    @Test
    fun `sleep scripts never tell a sleeping listener to look`() {
        // Directives only. "whether you look or not" and "more than it has any right to look" are
        // fine — the first actively reinforces the sleep framing — so this matches instructions to
        // point the eyes and claims about what is visible, not the word "look" on its own.
        val pointing = Regex(
            """\blook (?:up|for|at|toward|towards|to the)\b""" +
                """|\byou (?:can|could|will|'ll) see\b""" +
                """|\bnaked eye\b""" +
                """|\bvisible\b""" +
                """|\bif you (?:look|glance)\b""",
            RegexOption.IGNORE_CASE,
        )
        val offenders = parseAll()
            .filter { it.meta["mode"] == "sleep" }
            .filter { pointing.containsMatchIn(it.body) }
            .map { it.file.name }
        assertTrue("sleep scripts should not point: $offenders", offenders.isEmpty())
    }

    @Test
    fun `every catalogued sleep cue can actually be spoken`() {
        // Sleep is the default mode, so an object with only a stargazing script is silent out of
        // the box. This asserts the pairing exists for everything that has any script at all.
        val byId = parseAll().groupBy { it.meta.getValue("id") }
        val stargazingOnly = byId.filterValues { scripts ->
            scripts.none { it.meta["mode"] == "sleep" || it.meta["mode"] == "any" }
        }.keys
        assertTrue(
            "these objects would be silent in the default mode: $stargazingOnly",
            stargazingOnly.isEmpty(),
        )
    }

    @Test
    fun `script length stays inside the ninety second budget`() {
        for ((_, body, file) in parseAll()) {
            val words = body.split(Regex("\\s+")).size
            assertTrue("${file.name} is $words words, too short to say anything", words >= 150)
            assertTrue("${file.name} is $words words, too long for a sleepy listener", words <= 230)
        }
    }
}
