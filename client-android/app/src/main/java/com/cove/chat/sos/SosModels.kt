package com.cove.chat.sos

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * The moving part of an `sos` message as history lists it (`sos_state`) and as `sos_update` events change it
 * (docs/api-standard.md, "SOS"). For an SOS [id] is the SOS record; for an emergency-contact request line [kind] is
 * `contact_request` and [status] is `waiting | accepted | closed`. A position is present only once one was sent.
 */
@Serializable
data class SosState(
    val id: String = "",
    val kind: String = "",
    @SerialName("user_id") val userId: String = "",
    val status: String = "",
    @SerialName("started_at") val startedAt: String = "",
    @SerialName("expires_at") val expiresAt: String = "",
    @SerialName("ended_at") val endedAt: String = "",
    val lat: Double? = null,
    val lng: Double? = null,
    val acc: Double? = null,
    @SerialName("updated_at") val updatedAt: String = "",
    @SerialName("on_my_way") val onMyWay: List<String> = emptyList()
)

/** One emergency-contact link: a person I asked (`GET /safety/contacts`) or who asked me (`GET /safety/requests`). */
@Serializable
data class SosContact(
    @SerialName("user_id") val userId: String,
    val username: String = "",
    val domain: String = "",
    @SerialName("avatar_id") val avatarId: String? = null,
    val status: String = "waiting",
    @SerialName("created_at") val createdAt: String = ""
) {
    val accepted: Boolean get() = status == "accepted"
}

@Serializable
data class SosContacts(val items: List<SosContact> = emptyList())

/** `GET/PUT /api/safety/settings`: the local emergency number (shown, and dialled by hand) and whether my saved phone goes to contacts. */
@Serializable
data class SosSettings(
    @SerialName("emergency_number") val emergencyNumber: String = "",
    @SerialName("share_phone") val sharePhone: Boolean = false
)

/** The body of the settings PUT: no defaults, so an empty number is sent and clears it. */
@Serializable
data class SosSettingsRequest(
    @SerialName("emergency_number") val emergencyNumber: String,
    @SerialName("share_phone") val sharePhone: Boolean
)

@Serializable
data class SosStartRequest(val note: String? = null)

@Serializable
data class SosPosition(val lat: Double, val lng: Double, val acc: Double? = null)

@Serializable
data class SosPosted(
    @SerialName("channel_id") val channelId: String = "",
    @SerialName("message_id") val messageId: String = ""
)

/** The answer of the SOS endpoints: the state, whether a position was kept, and where a new SOS was posted. */
@Serializable
data class SosEnvelope(
    @SerialName("sos_state") val sosState: SosState? = null,
    val accepted: Boolean = true,
    val messages: List<SosPosted> = emptyList()
)

/** Payload of the `sos_update` event. */
@Serializable
data class SosUpdateEvent(
    @SerialName("channel_id") val channelId: String = "",
    @SerialName("message_id") val messageId: String = "",
    @SerialName("sos_state") val sosState: SosState? = null
)

/** Payload of the `safety_contact` event: [status] is waiting, accepted, declined, removed or stopped. */
@Serializable
data class SafetyContactEvent(
    @SerialName("owner_id") val ownerId: String = "",
    @SerialName("contact_id") val contactId: String = "",
    val status: String = ""
)

/** The decrypted body of an `sos` message. [kind] is `contact_request` for a request line, empty for an SOS. */
data class SosBody(
    val kind: String = "",
    val note: String = "",
    val startedAt: String = "",
    /** Present only in an accepted contact's DM, when the sender chose to share their phone. */
    val phone: String = ""
) {
    val isRequest: Boolean get() = kind == "contact_request"
}
