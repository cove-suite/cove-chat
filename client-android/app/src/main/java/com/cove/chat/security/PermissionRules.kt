package com.cove.chat.security

import android.Manifest

/** Which permissions are asked for, and when. Camera and microphone are only asked at the moment they are used. */
object PermissionRules {
    enum class CallStart { Video, Audio, Refused }

    /** Asked when the app starts: notifications only. */
    fun atLaunch(sdk: Int, notificationsGranted: Boolean): List<String> =
        if (sdk >= 33 && !notificationsGranted) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()

    /** What still has to be asked before a voice ([video] false) or video call starts. */
    fun forCall(video: Boolean, micGranted: Boolean, cameraGranted: Boolean): List<String> = buildList {
        if (!micGranted) add(Manifest.permission.RECORD_AUDIO)
        if (video && !cameraGranted) add(Manifest.permission.CAMERA)
    }

    /** How the call starts after the answer: no microphone, no call; a refused camera leaves a voice call. */
    fun callStart(video: Boolean, micGranted: Boolean, cameraGranted: Boolean): CallStart = when {
        !micGranted -> CallStart.Refused
        video && cameraGranted -> CallStart.Video
        else -> CallStart.Audio
    }
}
