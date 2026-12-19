package com.cove.chat.ui.screens

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.contacts.CardField
import com.cove.chat.contacts.CardTarget
import com.cove.chat.contacts.ContactBody
import com.cove.chat.contacts.ContactCandidate
import com.cove.chat.contacts.ContactDetails
import com.cove.chat.contacts.ContactLogic
import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.Relationship
import com.cove.chat.data.model.UserSummary
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.LocalBubble
import com.cove.chat.ui.components.LocalBubbleMeta
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.bubblePalette
import com.cove.chat.ui.components.ltr
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

// Contact cards: the card bubble, the picker with the own-card step, the bot's consent sheet and the Settings section.
// Mirrors client-web `domains/contacts`; the rules (what a card may carry) live in [ContactLogic].

/** Who I am for a card: id, name and server. Null until the profile has been read. */
@Composable
private fun rememberMe(): CardTarget? {
    val prefs = CoveApp.instance.preferencesManager
    var me by remember { mutableStateOf<CardTarget?>(null) }
    LaunchedEffect(Unit) {
        CoveApp.instance.apiClient.getMe().onSuccess { me = CardTarget(it.id, it.username, it.domain) }
    }
    return me ?: prefs.userId?.let { id -> prefs.username?.let { CardTarget(id, it, "") } }
}

/** Friends and pending requests, read once and shared by every card on screen (a card offers Add friend only to strangers). */
private object CardFriends {
    val ids = MutableStateFlow<Set<String>?>(null)

    suspend fun ensure() {
        if (ids.value != null) return
        CoveApp.instance.apiClient.getRelationships().onSuccess { list ->
            ids.value = list.filter { it.type == "friend" || it.type == "requested" || it.type == "blocked" }.map { it.toUserId }.toSet()
        }
    }

    fun add(id: String) { ids.value = (ids.value ?: emptySet()) + id }
}

private fun copyToClipboard(context: Context, label: String, value: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText(label, value))
    I18nToast.make(context, "Copied", Toast.LENGTH_SHORT).show()
}

private fun openLink(context: Context, action: String, uri: String) {
    runCatching { context.startActivity(Intent(action, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        .onFailure { if (it is ActivityNotFoundException) I18nToast.make(context, "Couldn't open that.", Toast.LENGTH_SHORT).show() }
}

// ── The card in a chat ──────────────────────────────────────────────────────────────────────────────────────────

private sealed interface CardUser {
    data object Loading : CardUser
    data object Deleted : CardUser
    data class Ready(val user: UserSummary) : CardUser
}

/**
 * A `contact` message: picture and name read live (so they never go stale), the server for someone of another
 * server, and Message and Add friend or View profile. Phone and email rows, with copy and a dialler or mail link, only
 * appear on the sender's own card ([showDetails] is the server's `self` flag, never the body) and only when the card
 * carries them. A deleted account reads "Deleted account" and has no actions.
 */
@Composable
internal fun ContactBubble(
    body: ContactBody?,
    showDetails: Boolean,
    onMessage: (userId: String, name: String) -> Unit,
    onViewProfile: (userId: String, name: String, avatarId: String?) -> Unit,
    modifier: Modifier = Modifier
) {
    val c = CoveTheme.extendedColors
    val pal = bubblePalette()
    val bubble = LocalBubble.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val textColor = if (bubble != null) pal.text else c.textPrimary
    val muted = if (bubble != null) pal.muted else c.textMuted
    val accent = if (bubble != null) pal.accent else c.link
    if (body == null) {
        Text("This contact could not be shown.", color = muted, fontSize = CoveType.label.fontSize, modifier = modifier.padding(12.dp))
        return
    }
    val me = rememberMe()
    var card by remember(body.userId) { mutableStateOf<CardUser>(CardUser.Loading) }
    LaunchedEffect(body.userId) {
        CoveApp.instance.apiClient.getUserById(body.userId).fold(
            onSuccess = { card = if (it.status == "deleted") CardUser.Deleted else CardUser.Ready(it) },
            onFailure = { card = CardUser.Deleted }
        )
        CardFriends.ensure()
    }
    val known by CardFriends.ids.collectAsState()
    val ready = (card as? CardUser.Ready)?.user
    val deleted = card is CardUser.Deleted
    val name = ready?.username ?: body.username
    val domain = ready?.domain ?: body.domain
    val remote = ready?.isRemote ?: (me != null && me.domain.isNotEmpty() && domain != me.domain)
    val mine = body.userId == me?.id
    val canAdd = ready != null && !mine && !remote && !ready.isBot && known != null && body.userId !in known.orEmpty()
    var requested by remember(body.userId) { mutableStateOf(false) }

    LaunchedEffect(deleted) { if (deleted) ContactLogic.markDeleted(body.userId) }
    val subline = ContactLogic.subline(deleted, remote, domain, me?.domain, mine, received = showDetails && !mine, phone = body.phone)
    val phoneInLine = subline is ContactLogic.Subline.Phone

    Column(modifier.width(272.dp)) {
        Row(Modifier.padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = if (showDetails && !deleted && (body.phone.isNotEmpty() || body.email.isNotEmpty())) 2.dp else 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (deleted) {
                Box(Modifier.size(42.dp).clip(CircleShape).background(muted.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                    Icon(CoveStyledIcons.User, null, tint = muted, modifier = Modifier.size(22.dp))
                }
            } else UserAvatar(body.userId, size = 42.dp, avatarId = ready?.avatarId)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (deleted) "Deleted account" else name, color = if (deleted) muted else textColor, fontWeight = FontWeight.Medium, fontSize = 15.sp,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f)
                    )
                    if (bubble != null && bubble.overlayTime) {
                        Spacer(Modifier.width(8.dp))
                        androidx.compose.runtime.CompositionLocalProvider(LocalBubbleMeta provides pal.muted) { bubble.time() }
                    }
                }
                if (subline is ContactLogic.Subline.Phone) {
                    // The phone under the name: tap opens the dialler, long-press offers Copy, like the email line.
                    var phoneMenu by remember { mutableStateOf(false) }
                    Box {
                        Text(
                            ltr(subline.number), color = muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.combinedClickable(
                                onClick = { openLink(context, Intent.ACTION_DIAL, ContactLogic.telUri(subline.number)) },
                                onLongClick = { phoneMenu = true }
                            )
                        )
                        DropdownMenu(expanded = phoneMenu, onDismissRequest = { phoneMenu = false }) {
                            DropdownMenuItem(text = { Text("Copy phone number") }, onClick = { phoneMenu = false; copyToClipboard(context, "Phone", subline.number) })
                        }
                    }
                } else {
                    val line = when (subline) {
                        is ContactLogic.Subline.Server -> subline.name
                        ContactLogic.Subline.YourCard -> "Your card"
                        else -> null
                    }
                    if (line != null) Text(line, color = muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        if (showDetails && !deleted && ((body.phone.isNotEmpty() && !phoneInLine) || body.email.isNotEmpty())) {
            Column(Modifier.padding(start = 66.dp, end = 12.dp).padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (body.phone.isNotEmpty() && !phoneInLine) DetailLine(
                    CoveStyledIcons.Phone, body.phone, accent, muted, "Copy phone number",
                    onOpen = { openLink(context, Intent.ACTION_DIAL, ContactLogic.telUri(body.phone)) },
                    onCopy = { copyToClipboard(context, "Phone", body.phone) }
                )
                if (body.email.isNotEmpty()) DetailLine(
                    CoveStyledIcons.AtSign, body.email, accent, muted, "Copy email address",
                    onOpen = { openLink(context, Intent.ACTION_SENDTO, ContactLogic.mailUri(body.email)) },
                    onCopy = { copyToClipboard(context, "Email", body.email) }
                )
            }
        }

        if (ready != null && !mine) {
            Box(Modifier.fillMaxWidth().height(0.5.dp).background(muted.copy(alpha = 0.3f)))
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                CardAction("Message", accent, Modifier.weight(1f)) { onMessage(body.userId, name) }
                Box(Modifier.width(0.5.dp).fillMaxHeight().background(muted.copy(alpha = 0.3f)))
                if (canAdd && !requested) CardAction("Add friend", accent, Modifier.weight(1f)) {
                    scope.launch {
                        CoveApp.instance.apiClient.relationshipAction(body.userId, "request").fold(
                            onSuccess = { requested = true; CardFriends.add(body.userId); I18nToast.make(context, "Friend request sent", Toast.LENGTH_SHORT).show() },
                            onFailure = { I18nToast.make(context, it.message ?: "Couldn't send the request.", Toast.LENGTH_SHORT).show() }
                        )
                    }
                } else CardAction("View profile", accent, Modifier.weight(1f)) { onViewProfile(body.userId, name, ready.avatarId) }
            }
        } else if (ready == null || mine) Spacer(Modifier.height(if (subline == null && !deleted) 0.dp else 4.dp))
    }
}

/** A phone or email line: muted leading icon, the value in the link colour; tap opens it, long-press offers Copy. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun DetailLine(icon: ImageVector, value: String, linkColor: Color, muted: Color, copyLabel: String, onOpen: () -> Unit, onCopy: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 26.dp).combinedClickable(onClick = onOpen, onLongClick = { menu = true }),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, null, tint = muted, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(8.dp))
            Text(ltr(value), color = linkColor, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(text = { Text(copyLabel) }, onClick = { menu = false; onCopy() })
        }
    }
}

/** A text-only action of the flat row at the bottom of a card. */
@Composable
private fun CardAction(label: String, color: Color, modifier: Modifier, onClick: () -> Unit) {
    Box(modifier.heightIn(min = 44.dp).clickable(onClick = onClick, role = Role.Button).padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
        Text(label, color = color, fontWeight = FontWeight.Medium, fontSize = 14.sp, maxLines = 1)
    }
}

// ── The own card: preview and a box per saved detail ────────────────────────────────────────────────────────────

/**
 * What an own card shows and what the person may add to it: the preview of the card, a checkbox for each saved field
 * (all off), no line at all for a field that is not saved, and a link to add them in Settings while any is missing.
 */
@Composable
internal fun OwnCardFields(
    me: CardTarget,
    avatarId: String?,
    details: ContactDetails?,
    chosen: Set<CardField>,
    onToggle: (CardField) -> Unit,
    onOpenSettings: (() -> Unit)?,
    note: String? = null
) {
    val c = CoveTheme.extendedColors
    val offered = ContactLogic.offeredFields(details)
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).border(1.dp, c.border, RoundedCornerShape(12.dp)).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            UserAvatar(me.id, size = 44.dp, avatarId = avatarId)
            Spacer(Modifier.width(12.dp))
            Column {
                Text(me.username, color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (me.domain.isNotEmpty()) Text(me.domain, color = c.textMuted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (offered.isNotEmpty()) {
            Text("Also include", color = c.textMuted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
            offered.forEach { f ->
                val (icon, label, value) = when (f) {
                    CardField.Phone -> Triple(CoveStyledIcons.Phone, "Phone", details?.phone.orEmpty())
                    CardField.Email -> Triple(CoveStyledIcons.AtSign, "Email", details?.email.orEmpty())
                }
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Checkbox) { onToggle(f) },
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(checked = f in chosen, onCheckedChange = null, modifier = Modifier.padding(end = Spacing.sm))
                    Icon(icon, null, tint = c.textMuted, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(label, color = c.textPrimary, fontSize = CoveType.body.fontSize)
                        Text(ltr(value), color = c.textMuted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
        if (offered.size < 2 && onOpenSettings != null) {
            Text(
                "Add your phone or email in Settings", color = c.link, fontWeight = FontWeight.Medium, fontSize = 13.sp,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable(role = Role.Button, onClick = onOpenSettings).padding(vertical = 6.dp)
            )
        }
        Text(
            note ?: "Your account name is always on the card. Phone and email come from Settings > Account > Contact details and are never shown anywhere else.",
            color = c.textMuted, fontSize = 13.sp
        )
    }
}

/** My saved details, read when a sheet opens; null while loading, empty when none are saved (or the server could not be asked). */
@Composable
private fun rememberMyDetails(): ContactDetails? {
    // Read again every time a sheet opens, so a detail saved after the app started is there.
    var details by remember { mutableStateOf<ContactDetails?>(null) }
    LaunchedEffect(Unit) { CoveApp.instance.apiClient.getContactDetails().onSuccess { details = it }.onFailure { if (details == null) details = ContactDetails() } }
    return details
}

private fun toggled(set: Set<CardField>, f: CardField): Set<CardField> = if (f in set) set - f else set + f

// ── The picker ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * "Share a contact": "Share my contact" first, then a search over friends and the members of the chat. Ticking people
 * and choosing "Send card" sends one card each; "Share my contact" opens the own-card step with the field boxes.
 * [onSend] gets the JSON bodies to send as `contact` messages.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
internal fun ContactPickerSheet(channel: Channel, onSend: (List<String>) -> Unit, onOpenSettings: () -> Unit, onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    val me = rememberMe()
    val details = rememberMyDetails()
    var relationships by remember { mutableStateOf<List<Relationship>>(emptyList()) }
    LaunchedEffect(Unit) { CoveApp.instance.apiClient.getRelationships().onSuccess { relationships = it } }
    var query by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf<Set<String>>(emptySet()) }
    var ownStep by remember { mutableStateOf(false) }
    var chosen by remember { mutableStateOf<Set<CardField>>(emptySet()) }

    val all = remember(relationships, channel, me) {
        me?.let { ContactLogic.candidates(relationships, channel, it.id, it.domain) }.orEmpty()
    }
    val shown = ContactLogic.filter(all, query)

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = c.popover, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Spacing.md)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.lg), verticalAlignment = Alignment.CenterVertically) {
                if (ownStep) CoveIconButton(CoveStyledIcons.ArrowLeft, "Back", { ownStep = false }, size = 36.dp, iconSize = 20.dp)
                Text(
                    if (ownStep) "Share my contact" else "Share a contact", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 18.sp,
                    modifier = Modifier.weight(1f).padding(start = if (ownStep) 4.dp else 0.dp)
                )
                CoveIconButton(CoveStyledIcons.Close, "Close", onDismiss, size = 36.dp, iconSize = 20.dp)
            }
            if (ownStep && me != null) {
                Column(Modifier.padding(horizontal = Spacing.lg, vertical = Spacing.sm)) {
                    Text("The card goes into this chat. Choose what it shows.", color = c.textMuted, fontSize = 14.sp, modifier = Modifier.padding(bottom = Spacing.sm))
                    OwnCardFields(me, CoveApp.instance.preferencesManager.avatarId, details, chosen, { chosen = toggled(chosen, it) }, onOpenSettings)
                    Row(Modifier.fillMaxWidth().padding(top = Spacing.md), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        CoveButton("Cancel", onDismiss, Modifier.weight(1f), variant = ButtonVariant.Secondary)
                        CoveButton(
                            "Share my contact", { ContactLogic.consentBody(me, details, chosen)?.let { onSend(listOf(it)) } },
                            Modifier.weight(1f), enabled = details != null
                        )
                    }
                }
            } else {
                Box(Modifier.padding(horizontal = Spacing.lg, vertical = 8.dp)) {
                    CoveTextField(
                        query, { query = it }, Modifier.fillMaxWidth(), placeholder = "Search people",
                        leading = { Icon(CoveStyledIcons.Search, null, tint = c.textMuted, modifier = Modifier.size(18.dp)) }
                    )
                }
                LazyColumn(Modifier.weight(1f, fill = false).heightIn(max = 420.dp).padding(horizontal = Spacing.lg)) {
                    if (query.isBlank() && me != null) item(key = "self") {
                        PickerRow(
                            title = "Share my contact", subtitle = "${me.username} · you choose what it shows", userId = me.id,
                            avatarId = CoveApp.instance.preferencesManager.avatarId, trailing = null, onClick = { ownStep = true }
                        )
                    }
                    if (shown.isEmpty()) item(key = "none") { Text("No one found", color = c.textMuted, modifier = Modifier.padding(12.dp)) }
                    val friends = shown.filter { it.friend }
                    val inChat = shown.filterNot { it.friend }
                    if (friends.isNotEmpty()) item(key = "h-friends") { PickerHeading("Friends") }
                    items(friends, key = { "f-" + it.id }) { cand -> CandidateRow(cand, cand.id in picked) { picked = if (cand.id in picked) picked - cand.id else picked + cand.id } }
                    if (inChat.isNotEmpty()) item(key = "h-chat") { PickerHeading("In this chat") }
                    items(inChat, key = { "m-" + it.id }) { cand -> CandidateRow(cand, cand.id in picked) { picked = if (cand.id in picked) picked - cand.id else picked + cand.id } }
                }
                if (picked.isNotEmpty()) {
                    CoveButton(
                        "Send card", {
                            val targets = all.filter { it.id in picked }
                            onSend(targets.map { ContactLogic.buildBody(CardTarget(it.id, it.username, it.domain), own = false) })
                        },
                        Modifier.fillMaxWidth().padding(horizontal = Spacing.lg, vertical = Spacing.sm)
                    )
                }
            }
        }
    }
}

@Composable
private fun PickerHeading(text: String) {
    Text(text, color = CoveTheme.extendedColors.textMuted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp, bottom = 4.dp, start = 4.dp))
}

@Composable
private fun CandidateRow(cand: ContactCandidate, selected: Boolean, onToggle: () -> Unit) {
    val line = if (cand.remote) "${cand.username}@${cand.domain}" else cand.domain
    PickerRow(
        title = cand.username, subtitle = line, userId = cand.id, avatarId = cand.avatarId,
        trailing = { Checkbox(checked = selected, onCheckedChange = null) }, onClick = onToggle, selected = selected
    )
}

@Composable
private fun PickerRow(
    title: String, subtitle: String, userId: String, avatarId: String?,
    trailing: (@Composable () -> Unit)?, onClick: () -> Unit, selected: Boolean = false
) {
    val c = CoveTheme.extendedColors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(10.dp)).clickable(role = if (trailing != null) Role.Checkbox else Role.Button, onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        UserAvatar(userId, size = 40.dp, avatarId = avatarId)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = c.textPrimary, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, color = c.textMuted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        trailing?.invoke()
    }
}

// ── A bot asks for the contact ──────────────────────────────────────────────────────────────────────────────────

/**
 * "Share your contact with {bot}?": the person's own card with a box for each saved field, all off. Nothing is sent
 * until "Share"; what is sent is an ordinary, visible contact message. Cancel sends nothing.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
internal fun BotContactConsentSheet(botName: String, onSend: (String) -> Unit, onOpenSettings: () -> Unit, onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    val me = rememberMe()
    val details = rememberMyDetails()
    var chosen by remember { mutableStateOf<Set<CardField>>(emptySet()) }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = c.popover, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = Spacing.lg).padding(bottom = Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            Text("Share your contact with $botName?", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
            if (me != null) {
                OwnCardFields(
                    me, CoveApp.instance.preferencesManager.avatarId, details, chosen, { chosen = toggled(chosen, it) }, onOpenSettings,
                    note = "$botName gets your username and what you tick. The card is posted in this chat so you can always see what you shared."
                )
            }
            Row(Modifier.fillMaxWidth().padding(top = Spacing.sm), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                CoveButton("Cancel", onDismiss, Modifier.weight(1f), variant = ButtonVariant.Secondary)
                CoveButton("Share", { ContactLogic.consentBody(me, details, chosen)?.let(onSend) }, Modifier.weight(1f), enabled = me != null && details != null)
            }
        }
    }
}

// ── Settings > Account > Contact details ────────────────────────────────────────────────────────────────────────

/**
 * Private phone number and email that can go on my own card. Only I can read them; they leave my account only when
 * I tick them on my own card. An empty box removes the detail.
 */
@Composable
internal fun ContactDetailsSection() {
    val c = CoveTheme.extendedColors
    val api = CoveApp.instance.apiClient
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var saved by remember { mutableStateOf<ContactDetails?>(null) }
    var loadFailed by remember { mutableStateOf(false) }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        api.getContactDetails().fold(
            onSuccess = { saved = it; phone = it.phone; email = it.email },
            onFailure = { loadFailed = true }
        )
    }
    val phoneOk = ContactLogic.validPhone(phone)
    val emailOk = ContactLogic.validEmail(email)
    val dirty = saved != null && (phone.trim() != saved?.phone || email.trim() != saved?.email)

    Column {
        GroupLabel("Contact details")
        FieldGroup {
            GroupInputRow("Phone", phone, { phone = it }, placeholder = "Not set")
            if (!phoneOk) Text("Enter a phone number with 5 to 20 characters: digits, spaces, +, - or brackets.", color = MaterialTheme.colorScheme.error, fontSize = 12.sp, modifier = Modifier.padding(horizontal = Spacing.md, vertical = 4.dp))
            GroupDivider()
            GroupInputRow("Email", email, { email = it }, placeholder = "Not set")
            if (!emailOk) Text("Enter a valid email address.", color = MaterialTheme.colorScheme.error, fontSize = 12.sp, modifier = Modifier.padding(horizontal = Spacing.md, vertical = 4.dp))
            GroupDivider()
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                Text(
                    if (loadFailed) "Contact details could not be loaded." else "Private. Only you can see these. They are shared only when you tick them on your own contact card.",
                    color = c.textMuted, fontSize = 12.sp, modifier = Modifier.weight(1f)
                )
                CoveButton("Save", size = ButtonSize.Sm, enabled = dirty && phoneOk && emailOk && !saving, loading = saving, onClick = {
                    saving = true
                    scope.launch {
                        api.saveContactDetails(phone.trim(), email.trim()).fold(
                            onSuccess = { saved = it; phone = it.phone; email = it.email; I18nToast.make(context, "Contact details saved", Toast.LENGTH_SHORT).show() },
                            onFailure = { I18nToast.make(context, it.message ?: "Contact details could not be saved.", Toast.LENGTH_SHORT).show() }
                        )
                        saving = false
                    }
                })
            }
        }
    }
}
