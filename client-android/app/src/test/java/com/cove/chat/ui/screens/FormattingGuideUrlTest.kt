package com.cove.chat.ui.screens

import org.junit.Assert.assertEquals
import org.junit.Test

class FormattingGuideUrlTest {
    @Test fun theGuideIsInTheAppLanguageWhenTheSiteHasIt() {
        assertEquals("https://covechat.dev/fa/docs/clients/message-formatting/", formattingGuideUrl("fa"))
        assertEquals("https://covechat.dev/docs/clients/message-formatting/", formattingGuideUrl("en-US"))
    }
}
