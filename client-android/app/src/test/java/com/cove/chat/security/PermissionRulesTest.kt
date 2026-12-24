package com.cove.chat.security

import android.Manifest
import org.junit.Assert.assertEquals
import org.junit.Test

class PermissionRulesTest {
    @Test fun startOnlyEverAsksForNotifications() {
        assertEquals(listOf(Manifest.permission.POST_NOTIFICATIONS), PermissionRules.atLaunch(33, notificationsGranted = false))
        assertEquals(emptyList<String>(), PermissionRules.atLaunch(33, notificationsGranted = true))
        assertEquals(emptyList<String>(), PermissionRules.atLaunch(32, notificationsGranted = false))
    }

    @Test fun aVoiceCallNeverAsksForTheCamera() {
        assertEquals(listOf(Manifest.permission.RECORD_AUDIO), PermissionRules.forCall(false, micGranted = false, cameraGranted = false))
        assertEquals(emptyList<String>(), PermissionRules.forCall(false, micGranted = true, cameraGranted = false))
    }

    @Test fun aVideoCallAsksForWhatIsMissing() {
        assertEquals(listOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA), PermissionRules.forCall(true, false, false))
        assertEquals(listOf(Manifest.permission.CAMERA), PermissionRules.forCall(true, true, false))
    }

    @Test fun refusals() {
        assertEquals(PermissionRules.CallStart.Refused, PermissionRules.callStart(true, micGranted = false, cameraGranted = true))
        assertEquals(PermissionRules.CallStart.Audio, PermissionRules.callStart(true, micGranted = true, cameraGranted = false))
        assertEquals(PermissionRules.CallStart.Audio, PermissionRules.callStart(false, micGranted = true, cameraGranted = true))
        assertEquals(PermissionRules.CallStart.Video, PermissionRules.callStart(true, micGranted = true, cameraGranted = true))
    }
}
