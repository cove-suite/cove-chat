package com.cove.chat.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import kotlin.math.log10
import kotlin.math.roundToInt

/** One microphone the person can pick. [key] survives restarts; the system's device ids do not. */
data class MicOption(val key: String, val name: String)

/** A connected input as the system describes it. */
data class MicInput(val type: Int, val product: String)

const val MIC_METER_SEGMENTS = 24

object MicLogic {
    /** Kinds of input a person would recognise as a microphone; telephony and loopback inputs are left out. */
    fun kind(type: Int): String? = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Phone microphone"
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired headset"
        AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET -> "USB microphone"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 26 /* TYPE_BLE_HEADSET */ -> "Bluetooth headset"
        else -> null
    }

    /** The phone's own inputs report the phone's name, so they are one choice however many there are. */
    fun key(input: MicInput): String =
        if (input.type == AudioDeviceInfo.TYPE_BUILTIN_MIC) "${input.type}" else "${input.type}:${input.product}"

    /** The index of the saved microphone among [inputs], or null when it is the default or not connected. */
    fun pick(saved: String, inputs: List<MicInput>): Int? =
        inputs.indexOfFirst { saved.isNotEmpty() && kind(it.type) != null && key(it) == saved }.takeIf { it >= 0 }

    /** Lit segments for an RMS level of 0..1, over the 60 dB a voice moves in. */
    fun segments(rms: Double): Int {
        if (rms <= 0.0) return 0
        val share = ((20 * log10(rms) + 60) / 60).coerceIn(0.0, 1.0)
        return (share * MIC_METER_SEGMENTS).roundToInt()
    }
}

object MicDevices {
    private fun inputs(context: Context): List<AudioDeviceInfo> =
        (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).getDevices(AudioManager.GET_DEVICES_INPUTS).toList()

    private fun AudioDeviceInfo.asInput() = MicInput(type, productName?.toString().orEmpty())

    /** The connected microphones; [name] turns a kind into display text. */
    fun options(context: Context, name: (String) -> String): List<MicOption> = inputs(context).mapNotNull { device ->
        val input = device.asInput()
        val kind = MicLogic.kind(input.type) ?: return@mapNotNull null
        val own = input.type == AudioDeviceInfo.TYPE_BUILTIN_MIC || input.product.isBlank()
        MicOption(MicLogic.key(input), if (own) name(kind) else "${name(kind)} (${input.product})")
    }.distinctBy { it.key }

    /** The device to ask the system for, or null to leave the choice to it. */
    fun preferred(context: Context, saved: String): AudioDeviceInfo? {
        if (saved.isEmpty()) return null
        val devices = inputs(context)
        return MicLogic.pick(saved, devices.map { it.asInput() })?.let { devices[it] }
    }
}
