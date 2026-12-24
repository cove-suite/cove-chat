package com.cove.chat.ui.screens

import com.cove.chat.ui.components.adminError
import org.junit.Assert.assertFalse
import org.junit.Test

class LoginErrorTextTest {
    @Test
    fun `sign-in refusals read as sentences, not as keys`() {
        for (key in listOf("auth.errors.invalid_credentials", "auth.errors.too_many_attempts")) {
            assertFalse(key, adminError(key).startsWith("auth."))
        }
    }
}
