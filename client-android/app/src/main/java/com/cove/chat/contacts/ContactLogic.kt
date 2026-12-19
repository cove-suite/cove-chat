package com.cove.chat.contacts

import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.Relationship
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

/** The private phone and email of the signed-in person (`GET/PUT /api/me/contact-details`); empty when not saved. */
@Serializable
data class ContactDetails(val phone: String = "", val email: String = "")

/** The decrypted body of a `contact` message (docs/api-standard.md, "Contact messages"). */
data class ContactBody(
    val userId: String,
    val username: String,
    val domain: String,
    /** Present only on the sender's own card, and only when they ticked it. */
    val phone: String = "",
    val email: String = ""
)

/** A detail of an own card that can be ticked. */
enum class CardField { Phone, Email }

/** The account on a card. */
data class CardTarget(val id: String, val username: String, val domain: String)

/** One person in the picker. */
data class ContactCandidate(
    val id: String,
    val username: String,
    val domain: String,
    val avatarId: String?,
    val remote: Boolean,
    val friend: Boolean
)

/** Contact cards: the body, the field rules, the picker list and the links. Pure, so it is unit tested (mirrors client-web `domains/contacts`). */
object ContactLogic {
    const val MAX_FIELD = 254

    /**
     * Reads a decrypted body; null when it is not a valid card (so a bubble can say it cannot be shown). An empty or
     * oversized phone or email is dropped.
     */
    fun parseBody(text: String?): ContactBody? {
        if (text.isNullOrBlank()) return null
        val o = runCatching { Json.parseToJsonElement(text) as? JsonObject }.getOrNull() ?: return null
        if ((o["v"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull != 1) return null
        fun str(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull.orEmpty()
        val id = str("user_id")
        val name = str("username")
        val domain = str("domain")
        if (id.isEmpty() || name.isEmpty() || domain.isEmpty()) return null
        fun detail(k: String) = str(k).takeIf { it.isNotEmpty() && it.length <= MAX_FIELD }.orEmpty()
        return ContactBody(id, name, domain, detail("phone"), detail("email"))
    }

    /** The fields that can be offered on an own card: only what is saved, so nothing unsaved can ever be ticked. */
    fun offeredFields(details: ContactDetails?): List<CardField> = buildList {
        if (!details?.phone.isNullOrEmpty()) add(CardField.Phone)
        if (!details?.email.isNullOrEmpty()) add(CardField.Email)
    }

    /**
     * Builds the JSON a `contact` message carries. Phone and email go in only for an own card, only when saved and
     * only when ticked; someone else's card never carries them.
     */
    fun buildBody(target: CardTarget, own: Boolean, details: ContactDetails? = null, chosen: Set<CardField> = emptySet()): String =
        buildJsonObject {
            put("v", 1)
            put("user_id", target.id)
            put("username", target.username)
            put("domain", target.domain)
            if (own && details != null) {
                if (CardField.Phone in chosen && details.phone.isNotEmpty()) put("phone", details.phone)
                if (CardField.Email in chosen && details.email.isNotEmpty()) put("email", details.email)
            }
        }.toString()

    /** `name@domain` for an account of another server, the plain name for one of this server. */
    fun shownAddress(username: String, domain: String, ownDomain: String?): String =
        if (domain.isEmpty() || domain == ownDomain) username else "$username@$domain"

    /** The `tel:` link of a stored phone number (digits and a leading plus only). */
    fun telUri(phone: String): String = "tel:" + phone.filter { it.isDigit() || it == '+' }

    /** The `mailto:` link of an email address. */
    fun mailUri(email: String): String = "mailto:$email"

    /** One line for the chat list, notifications and reply quotes. */
    fun previewText(text: String?): String =
        parseBody(text)?.let { if (it.userId in deletedIds.value) "Contact: Deleted account" else "Contact: ${it.username}" } ?: "Sent a contact"

    /** Accounts a card names that no longer exist, learned when a bubble or the chat list looked them up; previews then say "Deleted account". */
    val deletedIds = kotlinx.coroutines.flow.MutableStateFlow<Set<String>>(emptySet())

    /** Remembers that [userId] was deleted (or cannot be found). */
    fun markDeleted(userId: String) { if (userId !in deletedIds.value) deletedIds.value = deletedIds.value + userId }

    /** Which muted line a card bubble shows under the name. */
    sealed interface Subline {
        data class Server(val name: String) : Subline
        data class Phone(val number: String) : Subline
        data object YourCard : Subline
    }

    /**
     * The one muted line of a card bubble: the other server's name, else a received card's shared phone, else "Your
     * card", else nothing. This server's own name is never shown, and a deleted account has no line.
     */
    fun subline(deleted: Boolean, remote: Boolean, domain: String, ownDomain: String?, mine: Boolean, received: Boolean, phone: String): Subline? = when {
        deleted -> null
        remote && domain.isNotEmpty() && domain != ownDomain -> Subline.Server(domain)
        received && phone.isNotEmpty() -> Subline.Phone(phone)
        mine -> Subline.YourCard
        else -> null
    }

    /** Whether a phone number is acceptable: 5 to 20 characters of digits, spaces, `+` (first only), `-` and brackets, 4 to 15 digits. Empty is fine. */
    fun validPhone(raw: String): Boolean {
        val v = raw.trim()
        if (v.isEmpty()) return true
        if (v.length < 5 || v.length > 20 || !Regex("^\\+?[\\d\\s\\-()]+$").matches(v)) return false
        val digits = v.count { it.isDigit() }
        return digits in 4..15
    }

    /** Whether an email address looks right: one `@`, a dot in the domain, no spaces, at most 254 characters. Empty is fine. */
    fun validEmail(raw: String): Boolean {
        val v = raw.trim()
        if (v.isEmpty()) return true
        return v.length <= MAX_FIELD && Regex("^[^\\s@<>,;\"]+@[^\\s@<>,;\"]+\\.[^\\s@<>,;\".]+$").matches(v)
    }

    /**
     * The people a card can be made for: friends first, then the other members of the chat. The sender is never
     * listed (their own card is the "Share my contact" row), nor the server's built-in account, and nobody twice.
     */
    fun candidates(relationships: List<Relationship>, channel: Channel, meId: String, myDomain: String): List<ContactCandidate> {
        val out = mutableListOf<ContactCandidate>()
        val seen = mutableSetOf(meId)
        for (r in relationships) {
            val u = r.user ?: continue
            if (r.type != "friend" || !seen.add(u.id)) continue
            out += ContactCandidate(u.id, u.username, u.domain, u.avatarId, u.isRemote, friend = true)
        }
        for (id in channel.members) {
            if (id in seen || channel.memberSystem[id] == true) continue
            val name = channel.memberNames[id]?.takeIf { it.isNotEmpty() } ?: continue
            seen += id
            val remote = channel.memberRemote[id] == true
            out += ContactCandidate(id, name, if (remote) channel.memberDomains[id].orEmpty() else myDomain, channel.memberAvatars[id], remote, friend = false)
        }
        return out
    }

    /** Filters by a typed name (case-insensitive, any part of `name@server`). */
    fun filter(list: List<ContactCandidate>, query: String): List<ContactCandidate> {
        val q = query.trim().lowercase()
        return if (q.isEmpty()) list else list.filter { "${it.username}@${it.domain}".lowercase().contains(q) }
    }

    /**
     * What a bot's request-contact consent does: the card is the person's own, with exactly the ticked fields.
     * Returns null when the account is unknown (nothing can be sent).
     */
    fun consentBody(me: CardTarget?, details: ContactDetails?, chosen: Set<CardField>): String? =
        me?.let { buildBody(it, own = true, details = details, chosen = chosen.intersect(offeredFields(details).toSet())) }
}
