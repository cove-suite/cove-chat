package com.cove.chat.ui.screens

import com.cove.chat.ui.components.t
import dev.cove.kit.icons.CoveStyledIcons
import android.widget.Toast
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.offset
import androidx.compose.ui.unit.sp
import com.cove.chat.data.remote.ApiException
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.BubbleClaim
import com.cove.chat.ui.components.LocalBubble
import com.cove.chat.ui.components.bubblePadding
import com.cove.chat.ui.components.bubblePalette
import com.cove.chat.ui.components.countOf
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.data.remote.ApiStandard
import com.cove.chat.data.model.CreateChannelRequest
import com.cove.chat.data.model.InvitePreview
import com.cove.chat.data.model.UserSummary
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.ChannelAvatar
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveListRow
import com.cove.chat.ui.components.EmptyState
import com.cove.chat.ui.doodles.Doodle
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import com.cove.chat.ui.theme.CoveTextStyle

/** The host names of this server (see [InviteLinks.ownHosts]), following what the server says about its web address. */
@Composable
internal fun rememberOwnHosts(): Set<String> {
    val app = CoveApp.instance
    val web by app.serverFeatures.webAddress.collectAsState()
    return remember(web) { InviteLinks.ownHosts(app.preferencesManager.serverUrl, web) }
}

/** Finds this server's channel invite links (`.../join/<code>`) in message text. */
object InviteLinks {
    private val pattern = Regex("/join/([a-zA-Z0-9-]+)")

    /** The invite code of the first `/join/<code>` link in [text], or null. */
    fun code(text: String): String? = pattern.find(text)?.groupValues?.get(1)

    /** The host of an address with or without a scheme, lower case and without the port; "" when there is none. */
    private fun host(address: String): String =
        address.substringAfter("://").takeWhile { it !in "/?#\\" }.substringAfterLast('@')
            .replace(Regex(":\\d*$"), "").trim('[', ']').lowercase()

    /**
     * The hosts whose invite links are this server's: its own address and its web client's. Empty when the server does
     * not name its web address: it may be a different one, so no link can be told to be foreign.
     */
    fun ownHosts(server: String, web: String): Set<String> =
        if (host(web).isEmpty()) emptySet() else setOf(host(server), host(web)).filter { it.isNotEmpty() }.toSet()

    /** The code of the first invite link in [text] that is on one of [hosts] (empty: any), or a bare `/join/<code>` path; else null. */
    fun codeOn(text: String, hosts: Set<String>): String? = pattern.findAll(text).firstOrNull { m ->
        val before = text.substring(0, m.range.first).takeLastWhile { !it.isWhitespace() && it !in "<>()" }
        val address = if ("://" in before) before else before.trimStart { !it.isLetterOrDigit() }
        hosts.isEmpty() || address.isEmpty() || host(address) in hosts
    }?.groupValues?.get(1)

    /** The code when the link [href] is an invite of the server this app is signed in to. */
    fun ownCode(href: String): String? {
        val app = CoveApp.instance
        return codeOn(href, ownHosts(app.preferencesManager.serverUrl, app.serverFeatures.webAddress.value))
    }

    /**
     * An invite link inside a typed message: its code, and the text to show next to the invite card. The link is left
     * out when it opens or closes the message ([text] is "" when the message is only the link); one in the middle of a
     * sentence stays. Only what is shown changes: copy, edit and reply keep the original.
     */
    data class InText(val code: String, val text: String)

    /** The first invite link of a message that is on one of [hosts] (empty: any), or null: a link to anywhere else stays plain text. */
    fun find(text: String, hosts: Set<String>): InText? {
        val code = codeOn(text, hosts) ?: return null
        // A whole link (with a scheme, a host, or a bare /join/ path) standing on its own between spaces, with any
        // punctuation left hanging on it.
        val link = """(?:(?:https?://|www\.)[^\s<>()]*?|[\w-]+(?:\.[\w-]+)+(?::\d+)?)?/join/$code/?(?:[?#]\S*?)?[\\.,;:!?]*"""
        val shown = text.replace(Regex("""^\s*$link(?=\s|$)"""), "").replace(Regex("""(^|\s)$link\s*$"""), "").trim()
        if (shown == text.trim()) return InText(code, text)
        // Only list or quote marks left over count as nothing.
        return InText(code, if (shown.matches(Regex("""[\s>*_~|`#\\.,-]*"""))) "" else shown)
    }

    /** Whether [url] is the invite link of [code]: its link preview would only repeat the card. */
    fun isInviteUrl(url: String?, code: String): Boolean = url != null && Regex("""/join/$code(?![a-zA-Z0-9-])""").containsMatchIn(url)

    private val pasted = Regex("/join/([a-zA-Z0-9-]+)/?(?:[?#].*)?$")

    /**
     * The invite code when [text] is a pasted invite link (the whole text, "https://chat.example.org/join/abc123"), else null.
     * The app has no web address to follow, so pasting the link into the search is how an invite from outside Cove opens.
     */
    fun codeOfPastedLink(text: String): String? = pasted.find(text.trim())?.groupValues?.get(1)

    /** A pasted invite link, or a bare invite code of at least 8 characters, typed into the "Join with invite link" field. */
    fun codeOfPastedInput(text: String): String? =
        codeOfPastedLink(text) ?: text.trim().takeIf { Regex("[a-zA-Z0-9-]{8,}").matches(it) }

    /** The text sent to a friend (or shared) for an invite [url]. */
    fun shareText(channelName: String, url: String) = t("Join $channelName on Cove: $url")
}

/**
 * Invite card for a join link: the channel's photo, name and member count over a full-width action (join, or open when
 * you are already a member). Joining refreshes the channel list and opens the chat. Inside a message bubble the bubble
 * is the card and the action reaches its edges; elsewhere it has its own frame (web `JoinPreview`).
 *
 * @param underText The message text sits above: a hairline separates them.
 * @param showTime The card carries the bubble's time and ticks, at the end of the name.
 * @param onDead The server does not know the code (it expired, or was never one of its own).
 * @param bleedBottom Nothing follows the card in the bubble, so the action reaches the bottom edge.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun InviteCard(
    code: String,
    onOpenChannel: (channelId: String, name: String) -> Unit,
    modifier: Modifier = Modifier,
    underText: Boolean = false,
    showTime: Boolean = false,
    bleedBottom: Boolean = false,
    onDead: () -> Unit = {},
    onLongPress: (() -> Unit)? = null
) {
    val bubble = LocalBubble.current
    val c = CoveTheme.extendedColors
    val pal = bubblePalette()
    val ink = pal.text
    val muted = ink.copy(alpha = 0.7f)
    val link = if (bubble?.own == true) ink else c.link
    val hairline = ink.copy(alpha = 0.16f)
    val app = CoveApp.instance
    val api = app.apiClient
    val me = app.preferencesManager.userId
    val scope = rememberCoroutineScope()
    var attempt by remember(code) { mutableStateOf(0) }
    var preview by remember(code) { mutableStateOf<InvitePreview?>(null) }
    var loadError by remember(code) { mutableStateOf<Throwable?>(null) }
    var joining by remember(code) { mutableStateOf(false) }
    var joinError by remember(code) { mutableStateOf<String?>(null) }

    LaunchedEffect(code, attempt) {
        loadError = null
        api.previewInvite(code).fold(onSuccess = { preview = it }, onFailure = { loadError = it; if (isDeadInvite(it)) onDead() })
    }

    // The bubble's own padding, which the hairline and the action reach across.
    val padding = bubblePadding(if (bubble != null) bubble.claim else BubbleClaim.Inline)
    val edge = padding.calculateLeftPadding(LayoutDirection.Ltr)
    val bottomEdge = if (bubble == null || bleedBottom) padding.calculateBottomPadding() else 0.dp
    val frame = when {
        bubble == null -> modifier.widthIn(max = 320.dp).fillMaxWidth().clip(CoveShapes.lg).background(c.card)
            .border(1.dp, c.border, CoveShapes.lg).padding(padding)
        underText -> modifier.fillMaxWidth()
        else -> modifier.width(272.dp)
    }
    val time: (@Composable () -> Unit)? = if (showTime) bubble?.time else null

    Column(frame) {
        if (underText && bubble != null) {
            Spacer(Modifier.height(10.dp))
            Box(Modifier.bleed(edge).fillMaxWidth().height(1.dp).background(hairline))
            Spacer(Modifier.height(11.dp))
        }
        @Composable
        fun Action(content: (@Composable () -> Unit)?, onClick: () -> Unit = {}) {
            Column(Modifier.padding(top = 10.dp).bleed(edge, bottomEdge).fillMaxWidth()) {
                Box(Modifier.fillMaxWidth().height(1.dp).background(hairline))
                Box(
                    Modifier.fillMaxWidth().heightIn(min = 44.dp)
                        .then(
                            if (content == null) Modifier else Modifier
                                .clip(if (bottomEdge > 0.dp) RoundedCornerShape(bottomStart = 15.dp, bottomEnd = 15.dp) else RectangleShape)
                                .combinedClickable(enabled = !joining, role = Role.Button, onClick = onClick, onLongClick = onLongPress)
                                .padding(horizontal = 8.dp, vertical = 6.dp)
                        ),
                    contentAlignment = Alignment.Center
                ) { content?.invoke() }
            }
        }
        @Composable
        fun Label(text: String) = Text(text, color = link.copy(alpha = if (joining) 0.75f else 1f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        @Composable
        fun Line(avatar: @Composable () -> Unit, title: @Composable () -> Unit, subline: @Composable () -> Unit) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                avatar()
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Row {
                        Box(Modifier.weight(1f).alignByBaseline()) { title() }
                        if (time != null) {
                            Spacer(Modifier.width(8.dp))
                            Box(Modifier.align(Alignment.CenterVertically)) { time() }
                        }
                    }
                    subline()
                }
            }
        }
        @Composable
        fun Title(text: String) = Text(
            text, color = ink, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
            overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = TextDirection.Content)
        )
        @Composable
        fun Subline(text: String) = Text(text, color = muted, fontSize = 13.sp, lineHeight = 20.sp)

        val p = preview
        val error = loadError
        when {
            p != null -> {
                Line(
                    avatar = { ChannelAvatar(p.id, p.name, p.avatarId, size = 42.dp) },
                    title = { Title(p.name) },
                    subline = {
                        val kind = t(if (p.isPrivate) "Private group" else "Public group")
                        val members = t(countOf(p.memberCount, "member"))
                        Subline(kind + (if (AppLanguage.code == "fa" || AppLanguage.code == "ar") "، " else ", ") + members)
                    }
                )
                if (p.description.isNotBlank()) Text(
                    p.description, color = ink, fontSize = 14.sp, lineHeight = 20.sp, maxLines = 3, overflow = TextOverflow.Ellipsis,
                    style = CoveTextStyle.copy(textDirection = TextDirection.Content), modifier = Modifier.padding(top = 9.dp)
                )
                joinError?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 8.dp))
                }
                Action(
                    content = {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (joining) CircularProgressIndicator(Modifier.size(14.dp), color = link, strokeWidth = 2.dp)
                            Label(if (p.alreadyMember) "Open group" else if (joining) "Joining" else "Join group")
                        }
                    },
                    onClick = {
                        if (p.alreadyMember) onOpenChannel(p.id, p.name) else {
                            joining = true
                            scope.launch {
                                api.joinChannel(code).fold(
                                    onSuccess = { ch -> joinError = null; onOpenChannel(ch.id, ch.displayName(me)) },
                                    onFailure = { joinError = it.message ?: "Couldn't join." }
                                )
                                joining = false
                            }
                        }
                    }
                )
            }
            error != null -> {
                val dead = isDeadInvite(error)
                Line(
                    avatar = {
                        Box(
                            Modifier.size(42.dp).drawBehind {
                                val w = 1.5.dp.toPx()
                                drawCircle(ink.copy(alpha = 0.7f), radius = (size.minDimension - w) / 2, style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx()))))
                            },
                            contentAlignment = Alignment.Center
                        ) { Icon(CoveStyledIcons.Users, null, tint = muted, modifier = Modifier.size(20.dp)) }
                    },
                    title = { Title(if (dead) "Invite expired" else "Could not load invite") },
                    subline = { Subline(if (dead) "Ask for a new link" else if (error is java.io.IOException) "Check your connection" else error.message.orEmpty()) }
                )
                if (!dead) Action(content = { Label("Retry") }, onClick = { attempt++ })
            }
            else -> {
                val loading = t("Loading invite")
                val bar = ink.copy(alpha = 0.12f)
                Column(Modifier.semantics { contentDescription = loading }) {
                    Line(
                        avatar = { Box(Modifier.size(42.dp).clip(CircleShape).background(bar)) },
                        title = { Box(Modifier.padding(vertical = 4.dp).width(128.dp).height(12.dp).clip(CoveShapes.sm).background(bar)) },
                        subline = { Box(Modifier.padding(vertical = 4.dp).width(176.dp).height(12.dp).clip(CoveShapes.sm).background(bar)) }
                    )
                    Action(content = null)
                }
            }
        }
    }
}

/** These answers mean the code itself is no good; anything else may work on a second try. */
private fun isDeadInvite(e: Throwable): Boolean = (e as? ApiException)?.status in listOf(400, 404, 410)

/** Draws past the bubble's padding: [horizontal] on both sides and [bottom] below, without making the bubble larger. */
private fun Modifier.bleed(horizontal: Dp, bottom: Dp = 0.dp): Modifier = layout { measurable, constraints ->
    val h = horizontal.roundToPx()
    val placeable = measurable.measure(constraints.offset(horizontal = 2 * h))
    layout((placeable.width - 2 * h).coerceAtLeast(0), (placeable.height - bottom.roundToPx()).coerceAtLeast(0)) { placeable.place(-h, 0) }
}

/** A message's text over the invite card of its link: the card is as wide as the text, and both at least card width. */
@Composable
internal fun TextWithInvite(text: @Composable () -> Unit, card: @Composable () -> Unit) {
    Layout(contents = listOf(text, card)) { (texts, cards), constraints ->
        val min = 272.dp.roundToPx().coerceAtMost(constraints.maxWidth)
        val top = texts.first().measure(constraints.copy(minWidth = min, minHeight = 0))
        val bottom = cards.first().measure(Constraints.fixedWidth(top.width))
        layout(top.width, top.height + bottom.height) {
            top.place(0, 0)
            bottom.place(0, top.height)
        }
    }
}

/**
 * Lets the user pick friends and sends each of them an `invite` message with [inviteBody] (see `encodeInvite`), which
 * the receiving client draws as a card with a Join button. A new DM's channel key arrives over the socket a moment
 * after the DM is created, so sending retries briefly.
 */
@Composable
fun FriendPickerDialog(inviteBody: String, onDismiss: () -> Unit) {
    val c = com.cove.chat.ui.components.bubbleColors(CoveTheme.extendedColors)
    val app = CoveApp.instance
    val api = app.apiClient
    val me = app.preferencesManager.userId.orEmpty()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var friends by remember { mutableStateOf<List<UserSummary>?>(null) }
    val picked = remember { mutableStateListOf<String>() }
    var sending by remember { mutableStateOf(false) }
    // Gate on the advertised capability, not the version: an older server rejects `invite` messages (docs/api-standard.md).
    var canInvite by remember { mutableStateOf<Boolean?>(null) }

    LaunchedEffect(Unit) {
        api.getVersion().onSuccess { canInvite = ApiStandard.hasCapability(it.capabilities, "invite_messages") }
    }
    LaunchedEffect(Unit) {
        api.getRelationships().fold(
            onSuccess = { list -> friends = list.filter { it.type == "friend" }.mapNotNull { it.user } },
            onFailure = { friends = emptyList() }
        )
    }

    suspend fun sendTo(friendId: String): Boolean {
        val dm = api.createChannel(CreateChannelRequest(name = "", members = listOf(me, friendId), isPrivate = true)).getOrNull() ?: return false
        repeat(8) {
            if (app.webSocketManager.sendChatMessage(dm.id, inviteBody, type = "invite")) return true
            delay(300)
        }
        return false
    }

    CoveDialog(onDismiss, title = "Send to friends") {
        Column(Modifier.padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            if (canInvite == false) Text("This server does not support sharing invites in chat yet.", color = c.textMuted, fontSize = CoveType.caption.fontSize)
            when (val list = friends) {
                null -> CircularProgressIndicator(strokeWidth = 2.dp)
                else -> if (list.isEmpty()) {
                    EmptyState(title = "You have no friends to invite", doodle = Doodle.NoFriends, modifier = Modifier.padding(vertical = 0.dp))
                } else LazyColumn(Modifier.heightIn(max = 360.dp)) {
                    items(list, key = { it.id }) { u ->
                        CoveListRow(
                            title = u.username,
                            contentPadding = PaddingValues(vertical = Spacing.xs),
                            onClick = { if (u.id in picked) picked.remove(u.id) else picked.add(u.id) },
                            leading = { UserAvatar(u.id, size = 36.dp, avatarId = u.avatarId) },
                            trailing = { if (u.id in picked) Icon(CoveStyledIcons.Check, "Selected", tint = MaterialTheme.colorScheme.primary) }
                        )
                    }
                }
            }
            CoveButton(
                "Send", modifier = Modifier.fillMaxWidth(), loading = sending, enabled = picked.isNotEmpty() && canInvite != false,
                onClick = {
                    sending = true
                    val targets = picked.toList()
                    scope.launch {
                        var ok = 0
                        targets.forEach { if (sendTo(it)) ok++ }
                        I18nToast.make(context, if (ok == targets.size) "Invitation sent" else "Couldn't send to everyone.", Toast.LENGTH_SHORT).show()
                        sending = false
                        if (ok > 0) onDismiss()
                    }
                }
            )
        }
    }
}
