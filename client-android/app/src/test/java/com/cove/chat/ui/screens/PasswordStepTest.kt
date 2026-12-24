package com.cove.chat.ui.screens

import org.junit.Assert.assertEquals
import org.junit.Test

class PasswordStepTest {
    @Test fun anAccountWithAPasswordIsAlwaysAskedForIt() {
        assertEquals(PasswordStep.Ask, passwordStep(hasPassword = true, confirmed = false))
        assertEquals(PasswordStep.Ask, passwordStep(hasPassword = true, confirmed = true))
        assertEquals(PasswordStep.Ask, passwordStep(hasPassword = null, confirmed = true))
    }

    @Test fun withoutAPasswordOnlyAConfirmedSessionGoesOn() {
        assertEquals(PasswordStep.Confirmed, passwordStep(hasPassword = false, confirmed = true))
        assertEquals(PasswordStep.Website, passwordStep(hasPassword = false, confirmed = false))
    }
}
