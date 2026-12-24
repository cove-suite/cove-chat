package com.cove.chat.ui.screens

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FormatMarksTest {
    /** `{` and `}` mark the selection. */
    private fun m(s: String): Marked {
        val start = s.indexOf('{')
        val end = s.indexOf('}') - 1
        return Marked(s.replace("{", "").replace("}", ""), start, end)
    }

    private fun show(m: Marked) = StringBuilder(m.text).insert(m.end, '}').insert(m.start, '{').toString()

    private fun check(before: String, f: Format, after: String) = assertEquals(after, show(toggle(m(before), f)))

    @Test
    fun switchesEachMarkOnAndOff() {
        val marks = mapOf(Format.Bold to "**", Format.Italic to "_", Format.Underline to "++", Format.Strike to "~~", Format.Hidden to "||", Format.Code to "`")
        for ((f, d) in marks) {
            check("a {word} b", f, "a $d{word}$d b")
            assertTrue(f.name, isOn(m("a $d{word}$d b"), f))
            check("a $d{word}$d b", f, "a {word} b")
        }
    }

    @Test
    fun nestsAndRemovesOnlyItsOwnMark() {
        check("**{a}**", Format.Italic, "**_{a}_**")
        check("**{a}**", Format.Code, "**`{a}`**")
        check("**_{a}_**", Format.Bold, "_{a}_")
        check("_{a}_", Format.Bold, "_**{a}**_")
        check("*{a}*", Format.Bold, "*__{a}__*")
        check("||{a}||", Format.Underline, "||++{a}++||")
        assertFalse(isOn(m("**{a** b}"), Format.Bold))
    }

    @Test
    fun removingPartKeepsTheRest() {
        check("**hello {world}**", Format.Bold, "**hello** {world}")
        check("{**a** b}", Format.Bold, "**{a b}**")
        check("**hello _{world}_**", Format.Bold, "**hello** _{world}_")
    }

    @Test
    fun hiddenAndUnderlineTakeWholeWords() {
        check("he{ll}o there", Format.Hidden, "||{hello}|| there")
        check("{ hello }there", Format.Underline, " ++{hello}++ there")
    }

    @Test
    fun selectionAcrossMarksAndLines() {
        check("*ab c{d* ef}", Format.Bold, "__{*ab cd* ef}__")
        check("{one\ntwo}", Format.Hidden, "||{one||\n||two}||")
    }

    @Test
    fun quotes() {
        check("{one\ntwo}", Format.Quote, "> {one\n> two}")
        assertTrue(isOn(m("> {one\n> two}"), Format.Quote))
        check("> {one\n> two}", Format.Quote, "{one\ntwo}")
    }

    @Test
    fun links() {
        assertNull(linkAddress("javascript:alert(1)"))
        assertEquals("[site](https://a.example/%28x%29)", addLink(m("{site}"), "https://a.example/(x)").text)
        assertEquals("{site}", show(addLink(m("{site}"), "file:///x")))
        assertTrue(isOn(m("[{site}](https://a.example)"), Format.Link))
        check("[{site}](https://a.example)", Format.Link, "{site}")
    }
}
