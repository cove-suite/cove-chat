package com.cove.chat.ui.theme

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class AppFontTest {
    @Test fun `the shared text styles carry the app font`() {
        for (style in listOf(CoveTextStyle, CoveType.title, CoveType.body, CoveType.caption, CoveType.label, uiTextBase()))
            assertEquals(CoveFontFamily, style.fontFamily)
    }

    /** A bare TextStyle(...) shows Persian in the phone's own font. Formulas choose their own fonts. */
    @Test fun `no screen builds a text style without the app font`() {
        val root = File("src/main/java/com/cove/chat")
        assertTrue(root.isDirectory)
        val bare = Regex("""(?<![A-Za-z])TextStyle\(""")
        val found = root.walk().filter { it.extension == "kt" && it.name !in setOf("Theme.kt", "MathLayout.kt") }.flatMap { f ->
            f.readLines().mapIndexedNotNull { i, line -> if (bare.containsMatchIn(line)) "${f.name}:${i + 1}" else null }
        }.toList()
        assertEquals(emptyList<String>(), found)
    }
}
