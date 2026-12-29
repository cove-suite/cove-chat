package com.cove.chat.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.cove.chat.data.model.Channel

/*
 * Links to a chat, a message or a chat's call: `cove://open?server=<origin>&path=</c/id[/m/mid|/call]>` from outside,
 * `https://<server>/c/...` inside a message. Every link is hostile input. A link only ever opens something: nothing
 * here joins a call, rings or asks for a permission.
 */

/** [server] is a normalised origin (see [linkOrigin]); [messageId] and [call] are never both set. */
data class ChatLink(val server: String, val channelId: String, val messageId: String? = null, val call: Boolean = false) {
    /** The host (and port, when it is not the usual one) for the "another server" message. */
    val host: String get() = server.substringAfter("://")
}

private const val MAX_LINK = 1024
private val ORIGIN = Regex("""(https?)://(\[[0-9a-f:.]+]|[^\s/\\?#@:\[\]%]+)(?::(\d{1,5}))?""", RegexOption.IGNORE_CASE)
private val ASCII_HOST = Regex("""\[[0-9a-f:.]+]|[a-z0-9_-]+(\.[a-z0-9_-]+)*\.?""")
private val PATH = Regex("""/c/([A-Za-z0-9_-]{1,128})(?:/m/([A-Za-z0-9_-]{1,128})|/(call))?""")
private val OPEN_LINK = Regex("""cove://open/?\?([^#]*)""")
private const val PLAIN = "-._~:/[]"

/** [address] as `scheme://host[:port]` in lower case without a default port; null when it is anything but an origin. */
fun linkOrigin(address: String): String? {
    val m = ORIGIN.matchEntire(address) ?: return null
    val scheme = m.groupValues[1].lowercase()
    val raw = m.groupValues[2]
    val host = (if (raw.startsWith("[")) raw else runCatching { java.net.IDN.toASCII(raw) }.getOrNull())?.lowercase() ?: return null
    if (host.length > 253 || !ASCII_HOST.matches(host)) return null
    val port = m.groupValues[3].takeIf { it.isNotEmpty() }?.toInt()
    if (port != null && port !in 1..65535) return null
    val usual = if (scheme == "https") 443 else 80
    return "$scheme://$host" + if (port == null || port == usual) "" else ":$port"
}

/** Whether [server] (an origin) is one of [own], the addresses of the server in use. */
fun sameServer(server: String, own: List<String>): Boolean {
    val origin = linkOrigin(server) ?: return false
    return own.any { linkOrigin(it.trim().trimEnd('/')) == origin }
}

private fun chatLink(server: String, path: String): ChatLink? {
    val origin = linkOrigin(server) ?: return null
    val m = PATH.matchEntire(path) ?: return null
    return ChatLink(origin, m.groupValues[1], m.groupValues[2].ifEmpty { null }, m.groupValues[3].isNotEmpty())
}

/** One level of percent decoding into printable ASCII; null for anything else. */
private fun decode(value: String): String? {
    val out = StringBuilder()
    var i = 0
    while (i < value.length) {
        val ch = value[i]
        if (ch == '%') {
            if (i + 2 >= value.length) return null
            val high = Character.digit(value[i + 1], 16)
            val low = Character.digit(value[i + 2], 16)
            val code = high * 16 + low
            if (high < 0 || low < 0 || code !in 0x21..0x7e) return null
            out.append(code.toChar())
            i += 3
        } else {
            if (!(ch in 'a'..'z' || ch in 'A'..'Z' || ch in '0'..'9' || ch in PLAIN)) return null
            out.append(ch)
            i++
        }
    }
    return out.toString()
}

/** A `cove://open` link, or null when it is anything else: exactly `server` and `path`, once each. */
fun parseOpenLink(link: String?): ChatLink? {
    if (link == null || link.length > MAX_LINK) return null
    val query = OPEN_LINK.matchEntire(link)?.groupValues?.get(1) ?: return null
    val params = query.split('&')
    if (params.size != 2) return null
    var server: String? = null
    var path: String? = null
    for (param in params) {
        val value = decode(param.substringAfter('=', "")) ?: return null
        when (param.substringBefore('=')) {
            "server" -> if (server == null) server = value else return null
            "path" -> if (path == null) path = value else return null
            else -> return null
        }
    }
    return chatLink(server ?: return null, path ?: return null)
}

/** `https://<server>/c/...` when it is on one of [own]; any other link is left to the browser. */
fun parseWebChatLink(url: String, own: List<String>): ChatLink? {
    if (url.length > MAX_LINK) return null
    val start = url.indexOf("://")
    if (start < 0) return null
    val slash = url.indexOf('/', start + 3)
    if (slash < 0) return null
    val link = chatLink(url.substring(0, slash), url.substring(slash)) ?: return null
    return link.takeIf { sameServer(it.server, own) }
}

/** The link that waits to be opened. In memory only. */
object ChatLinks {
    var pending by mutableStateOf<ChatLink?>(null)
        private set

    /** The chat whose call the person is being asked about; its ringing dialog waits behind that question. */
    var askingAbout by mutableStateOf<String?>(null)

    /** Takes what the system handed to the app; anything that is not a valid link changes nothing. */
    fun receive(link: String?) {
        parseOpenLink(link)?.let { pending = it }
    }

    fun open(link: ChatLink) {
        pending = link
    }

    /** The waiting link, once, and only when the person is in: signed in and past the passcode. */
    fun take(signedIn: Boolean, locked: Boolean): ChatLink? {
        if (!signedIn || locked) return null
        return pending.also { pending = null }
    }
}

/** What the flow needs from the app. */
interface ChatLinkApp {
    /** The addresses of the server in use: its own and its web client's. */
    suspend fun ownAddresses(link: ChatLink): List<String>
    suspend fun chats(): Result<List<Channel>>
    /** True only when the server says the message is not there; a failed request is not "gone". */
    suspend fun messageGone(channelId: String, messageId: String): Boolean
    /** Opens [chat], scrolling to [messageId] when given. */
    fun openChat(chat: Channel, messageId: String?)
    fun messageNotHere()
    fun inCallOf(channelId: String): Boolean
    /** Opens the call screen, which joins. */
    fun openCall(chat: Channel)
}

sealed interface ChatLinkResult {
    data object Done : ChatLinkResult
    data class OtherServer(val host: String) : ChatLinkResult
    data object NoAccess : ChatLinkResult
    /** The list of chats could not be read: try again. */
    data object Failed : ChatLinkResult
    /** The chat is open; joining waits for the person's press. */
    data class AskCall(val chat: Channel) : ChatLinkResult
}

/** Same rule as the chat's own call button. */
fun chatHasCalls(chat: Channel): Boolean = !chat.isSystemChat && !chat.isSaved && chat.otherServers.isEmpty()

suspend fun followChatLink(link: ChatLink, app: ChatLinkApp): ChatLinkResult {
    if (!sameServer(link.server, app.ownAddresses(link))) return ChatLinkResult.OtherServer(link.host)
    val chats = app.chats().getOrElse { return ChatLinkResult.Failed }
    // Unknown and not a member look the same.
    val chat = chats.firstOrNull { it.id == link.channelId } ?: return ChatLinkResult.NoAccess
    val message = link.messageId
    val gone = message != null && app.messageGone(chat.id, message)
    // Already in this chat's call: back to it, nothing to ask.
    if (link.call && app.inCallOf(chat.id)) {
        app.openCall(chat)
        return ChatLinkResult.Done
    }
    app.openChat(chat, message.takeUnless { gone })
    if (gone) app.messageNotHere()
    return if (link.call && chatHasCalls(chat)) ChatLinkResult.AskCall(chat) else ChatLinkResult.Done
}

/** What the call question says: [start] when nobody is there, else who is, without me. */
data class CallQuestion(val start: Boolean, val others: List<String>)

fun callQuestion(roster: List<String>, me: String): CallQuestion =
    CallQuestion(start = roster.isEmpty(), others = roster.filter { it != me }.distinct())
