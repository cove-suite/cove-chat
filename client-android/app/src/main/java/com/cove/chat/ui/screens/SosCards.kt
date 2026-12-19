package com.cove.chat.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.contacts.ContactLogic
import com.cove.chat.location.LocationLogic
import com.cove.chat.notify.OpenChatRequest
import com.cove.chat.sos.SosAlert
import com.cove.chat.sos.SosAlertRequest
import com.cove.chat.sos.SosBody
import com.cove.chat.sos.SosCard
import com.cove.chat.sos.SosLogic
import com.cove.chat.sos.SosManager
import com.cove.chat.sos.SosState
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.LocalBubble
import com.cove.chat.ui.components.LocalBubbleMeta
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.filled
import com.cove.chat.ui.components.rtlRun
import com.cove.chat.ui.components.t
import com.cove.chat.ui.icons.CoveLocationIcons
import com.cove.chat.ui.theme.CoveTheme
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// The SOS card in a chat and the full-screen alert. Both read the same state, so both turn calm together.
// Matches the approved designs `sos-receive.png` and `sos-android-alert.png`.

private fun copyText(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("Phone", text))
    I18nToast.make(context, "Copied", Toast.LENGTH_SHORT).show()
}

private fun startedMs(body: SosBody?, state: SosState?, fallback: Long): Long =
    LocationLogic.parseInstantMs(state?.startedAt) ?: LocationLogic.parseInstantMs(body?.startedAt) ?: fallback

private fun calmTitle(card: SosCard, own: Boolean, name: String): String = when (card) {
    SosCard.Safe -> if (own) filled("You are safe now") else filled("{name} is safe now", "name" to name)
    SosCard.Cancelled -> if (own) filled("You cancelled the SOS") else filled("{name} cancelled the SOS", "name" to name)
    else -> if (own) filled("Your SOS ended") else filled("The SOS from {name} ended", "name" to name)
}

private fun calmSubtitle(card: SosCard, state: SosState?, from: Long): String = when (card) {
    SosCard.Cancelled -> filled("Sent by mistake · no location is shared")
    SosCard.Safe -> {
        val end = LocationLogic.parseInstantMs(state?.endedAt) ?: LocationLogic.parseInstantMs(state?.updatedAt) ?: from
        filled("SOS from {from} to {to}", "from" to clockText(from), "to" to clockText(end))
    }
    else -> filled("SOS from {from}", "from" to clockText(from))
}

/** The position of an SOS on a map (or its coordinates when maps are off, or a short wait line before the first position). */
@Composable
private fun SosMap(state: SosState?, ghost: Boolean, mapsOn: Boolean, attribution: String, height: Dp, modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    val lat = state?.lat
    val lng = state?.lng
    if (lat == null || lng == null) {
        Box(modifier.fillMaxWidth().height(56.dp), contentAlignment = Alignment.Center) {
            Text("Waiting for their location…", color = c.textMuted, fontSize = 14.sp)
        }
        return
    }
    if (mapsOn) {
        TileMapView(
            lat, lng, com.cove.chat.location.LocationLogic.LIVE_PREVIEW_ZOOM, attribution, modifier.fillMaxWidth().height(height),
            listOf(MapMarker(lat, lng, if (ghost) MapMarker.Kind.Ghost else MapMarker.Kind.Dot, state.acc ?: 0.0)),
            sharedPlace = true
        )
    } else {
        Text(LocationLogic.formatCoords(lat, lng), color = c.textMuted, fontSize = 13.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, modifier = modifier.padding(vertical = 6.dp))
    }
}

/** "updated 20 s ago · Accurate to about 15 m". */
private fun freshness(state: SosState?, now: Long): String {
    val lat = state?.lat ?: return ""
    if (lat.isNaN()) return ""
    val at = LocationLogic.parseInstantMs(state.updatedAt) ?: return ""
    val acc = SosLogic.accuracyText(state.acc)
    return rtlRun(t(LocationLogic.updatedText(at, now)) + if (acc.isNotEmpty()) " · " + t(acc) else "")
}

/**
 * Names for the people on their way: the chat's member names first, then a profile lookup by id for anyone who is not a
 * member (for example an emergency contact who is not in this direct chat). An id stays "Someone" only until the lookup
 * answers, or if it fails.
 */
@Composable
private fun rememberOnTheWayNames(ids: List<String>, known: Map<String, String>): Map<String, String> {
    val looked = remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    val missing = ids.filter { known[it].isNullOrBlank() && looked.value[it].isNullOrBlank() }.distinct()
    LaunchedEffect(missing) {
        val found = mutableMapOf<String, String>()
        for (id in missing) CoveApp.instance.apiClient.getUserById(id).onSuccess { u -> if (u.username.isNotBlank()) found[id] = u.username }
        if (found.isNotEmpty()) looked.value = looked.value + found
    }
    return looked.value + known.filterValues { it.isNotBlank() }
}

/**
 * "You're on the way", "Bob is on the way", "Bob and Ali are on the way", "Bob and 2 others are on the way".
 * Empty when nobody is coming. Me comes first, and a known id is never shown as "Someone".
 */
private fun onTheWayLine(state: SosState?, names: Map<String, String>, me: String): String {
    val list = SosLogic.comingNames(state?.onMyWay.orEmpty(), names, me, t("You"), t("Someone"))
    return when {
        list.isEmpty() -> ""
        list.size == 1 && SosLogic.iAmComing(state, me) -> filled("You're on the way")
        list.size == 1 -> filled("{names} is on the way", "names" to list[0])
        list.size == 2 -> filled("{names} are on the way", "names" to filled("{a} and {b}", "a" to list[0], "b" to list[1]))
        else -> filled("{name} and {count} others are on the way", "name" to list[0], "count" to SosLogic.localDigits(list.size - 1, com.cove.chat.ui.components.AppLanguage.code))
    }
}

@Composable
private fun PhoneRow(phone: String, color: Color, muted: Color) {
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(CoveStyledIcons.Phone, null, tint = muted, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(8.dp))
        Text(com.cove.chat.ui.components.ltr(phone), color = color, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        CoveIconButton(CoveStyledIcons.Copy, "Copy phone number", { copyText(context, phone) }, size = 36.dp, iconSize = 16.dp)
    }
}

@Composable
private fun ActionButton(icon: ImageVector, label: String, modifier: Modifier, filled: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    val red = SosPalette.red()
    val fg = if (filled) SosPalette.onRed() else c.textPrimary
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier.heightIn(min = 46.dp).clip(shape)
            .then(if (filled) Modifier.background(if (enabled) red else red.copy(alpha = 0.5f)) else Modifier.background(c.accent).border(1.dp, c.border, shape))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center
    ) {
        Icon(icon, null, tint = fg, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(label, color = fg, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ── The card in a chat ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * An `sos` message. An emergency-contact request is a small card with Agree and Not now. A live SOS has a red edge, a
 * warning icon and the word SOS (never colour alone), the note, the live map, and "I'm on my way", "Message" and "Open
 * in maps" for a receiver. A safe, cancelled or ended SOS turns calm: no red, no actions.
 */
@Composable
internal fun SosBubble(
    body: SosBody?,
    state: SosState?,
    sentAtMs: Long,
    senderId: String,
    me: String,
    senderName: String,
    partnerName: String,
    memberNames: Map<String, String>,
    mapsOn: Boolean,
    attribution: String,
    onMessage: (userId: String, name: String) -> Unit,
    modifier: Modifier = Modifier
) {
    val c = CoveTheme.extendedColors
    val red = SosPalette.red()
    val bubble = LocalBubble.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val own = senderId == me
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var override by remember(state) { mutableStateOf<SosState?>(null) }
    var busy by remember { mutableStateOf(false) }
    val eff = override ?: state
    val comingNames = rememberOnTheWayNames(eff?.onMyWay.orEmpty(), memberNames)
    val card = SosLogic.card(body, eff, now)
    LaunchedEffect(card) { while (card == SosCard.Active) { delay(15_000); now = System.currentTimeMillis() } }
    val from = startedMs(body, eff, sentAtMs)
    val toast = { text: String -> I18nToast.make(context, text, Toast.LENGTH_SHORT).show() }

    Column(modifier.width(296.dp).background(c.card)) {
        when (card) {
            is SosCard.Request -> {
                val asker = if (own) me else senderId
                val name = if (own) partnerName else senderName
                Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(CircleShape).background(red.copy(alpha = 0.16f)), contentAlignment = Alignment.Center) { BuoyIcon(red, 22.dp) }
                    Spacer(Modifier.width(12.dp))
                    Text(
                        if (own) filled("You asked {name} to be your emergency contact", "name" to name)
                        else filled("{name} asked you to be an emergency contact", "name" to name),
                        color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.weight(1f)
                    )
                }
                if (!own) {
                    Text(
                        filled("If {name} sends an SOS, you get their live location and a message, and it rings even if you muted this chat. You can stop at any time in Settings > Safety.", "name" to name),
                        color = c.textPrimary, fontSize = 14.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                    )
                    when (card.status) {
                        "waiting" -> Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ActionButton(CoveStyledIcons.Close, "Not now", Modifier.weight(1f), enabled = !busy) {
                                busy = true
                                scope.launch {
                                    SosManager.answerRequest(asker, false).onFailure { toast(it.message ?: "Couldn't answer the request.") }
                                    busy = false
                                }
                            }
                            ActionButton(CoveStyledIcons.Check, "Agree", Modifier.weight(1f), filled = true, enabled = !busy) {
                                busy = true
                                scope.launch {
                                    SosManager.answerRequest(asker, true).onFailure { toast(it.message ?: "Couldn't answer the request.") }
                                    busy = false
                                }
                            }
                        }
                        "accepted" -> StatusLine(CoveStyledIcons.Check, t("You agreed. You can stop at any time in Settings > Safety."), c.success)
                        else -> StatusLine(CoveStyledIcons.Close, t("This request is closed."), c.textMuted)
                    }
                } else {
                    StatusLine(
                        when (card.status) {
                            "waiting" -> CoveStyledIcons.Clock
                            "accepted" -> CoveStyledIcons.Check
                            else -> CoveStyledIcons.Close
                        },
                        when (card.status) {
                            "waiting" -> filled("Waiting for {name} to agree.", "name" to name)
                            "accepted" -> filled("{name} agreed.", "name" to name)
                            else -> t("This request is closed.")
                        },
                        if (card.status == "accepted") c.success else c.textMuted
                    )
                }
            }
            SosCard.Active -> {
                Row(Modifier.fillMaxWidth().background(red.copy(alpha = 0.14f)).height(IntrinsicSize.Min), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.width(5.dp).fillMaxHeight().background(red))
                    Icon(CoveStyledIcons.Warning, null, tint = red, modifier = Modifier.padding(start = 12.dp).size(24.dp))
                    Column(Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 10.dp)) {
                        Text(
                            if (own) filled("Your SOS is on") else filled("{name} needs help", "name" to senderName),
                            color = red, fontWeight = FontWeight.Bold, fontSize = 15.sp
                        )
                        Text(filled("SOS · started {time}", "time" to clockText(from)), color = c.textMuted, fontSize = 13.sp)
                    }
                }
                if (!body?.note.isNullOrBlank()) Text(body!!.note, color = c.textPrimary, fontSize = 15.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp))
                SosMap(eff, ghost = false, mapsOn = mapsOn, attribution = attribution, height = 150.dp)
                val fresh = freshness(eff, now)
                if (fresh.isNotEmpty()) Row(Modifier.padding(horizontal = 14.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(CoveLocationIcons.Navigation, null, tint = c.textMuted, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(fresh, color = c.textMuted, fontSize = 13.sp)
                }
                if (!own && !body?.phone.isNullOrBlank()) Column(Modifier.padding(horizontal = 14.dp)) { PhoneRow(body!!.phone, c.textPrimary, c.textMuted) }
                if (!own) {
                    val coming = SosLogic.iAmComing(eff, me)
                    Column(Modifier.padding(horizontal = 14.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        ActionButton(CoveStyledIcons.UserCheck, if (coming) "You are on your way" else "I'm on my way", Modifier.fillMaxWidth(), filled = true, enabled = !busy && !coming && eff?.id?.isNotEmpty() == true) {
                            busy = true
                            scope.launch {
                                SosManager.onMyWay(eff!!.id).fold({ s -> if (s != null) override = s }, { toast(it.message ?: "Couldn't send that.") })
                                busy = false
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ActionButton(CoveStyledIcons.Chat, "Message", Modifier.weight(1f)) { onMessage(senderId, senderName) }
                            if (eff?.lat != null && eff.lng != null) ActionButton(CoveStyledIcons.ArrowUpRight, "Maps", Modifier.weight(1f)) { openInMaps(context, eff.lat, eff.lng, senderName) }
                        }
                        if (!own && SosLogic.callUri(body) != null) ActionButton(CoveStyledIcons.Phone, "Call", Modifier.fillMaxWidth()) { dial(context, SosLogic.callUri(body)!!) }
                    }
                }
                onTheWayLine(eff, comingNames, me).takeIf { it.isNotEmpty() }?.let {
                    Row(Modifier.padding(horizontal = 14.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(CoveStyledIcons.UserCheck, null, tint = c.textMuted, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(it, color = c.textMuted, fontSize = 13.sp)
                    }
                }
            }
            SosCard.Safe, SosCard.Cancelled, SosCard.Ended -> {
                Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (card == SosCard.Safe) CoveStyledIcons.Check else if (card == SosCard.Cancelled) CoveStyledIcons.Close else CoveStyledIcons.Clock, null, tint = if (card == SosCard.Safe) c.success else c.textMuted, modifier = Modifier.size(22.dp))
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(calmTitle(card, own, senderName), color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(calmSubtitle(card, eff, from), color = c.textMuted, fontSize = 13.sp)
                    }
                }
                if (card != SosCard.Cancelled) {
                    Spacer(Modifier.height(10.dp))
                    SosMap(eff, ghost = true, mapsOn = mapsOn, attribution = attribution, height = 110.dp)
                    Text("Location sharing stopped.", color = c.textMuted, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp))
                }
                onTheWayLine(eff, comingNames, me).takeIf { it.isNotEmpty() && card == SosCard.Safe }?.let { Text(it, color = c.textMuted, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 14.dp)) }
            }
        }
        if (bubble != null && bubble.overlayTime) {
            Row(Modifier.fillMaxWidth().padding(end = 12.dp, top = 2.dp, bottom = 6.dp), horizontalArrangement = Arrangement.End) {
                CompositionLocalProvider(LocalBubbleMeta provides c.textMuted) { bubble.time() }
            }
        } else Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun StatusLine(icon: ImageVector, text: String, color: Color) {
    val c = CoveTheme.extendedColors
    Row(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = color, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(8.dp))
        Text(text, color = c.textMuted, fontSize = 14.sp)
    }
}

// ── The full-screen alert ───────────────────────────────────────────────────────────────────────────────────────

/** Shows the alert screen while [SosAlertRequest] holds one (the full-screen intent, a tap on the alert, or a live SOS while the app is open). */
@Composable
internal fun SosAlertHost() {
    val alert = SosAlertRequest.current ?: return
    val context = LocalContext.current
    // Dismissing the screen also clears its notification, so the same SOS is not shown twice.
    SosAlertScreen(alert, onDismiss = { com.cove.chat.sos.SosNotifier.cancel(context, alert.messageId); SosAlertRequest.current = null })
}

@Composable
private fun SosAlertScreen(alert: SosAlert, onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    val red = SosPalette.red()
    val onRed = SosPalette.onRed()
    val app = CoveApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val me = app.preferencesManager.userId.orEmpty()
    val mapsOn by app.serverFeatures.maps.collectAsState()
    val attribution by app.serverFeatures.mapsAttribution.collectAsState()
    var state by remember(alert.messageId) { mutableStateOf(alert.state) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var busy by remember { mutableStateOf(false) }
    var names by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    val comingNames = rememberOnTheWayNames(state?.onMyWay.orEmpty(), names)
    val body = remember(alert) { SosBody(note = alert.note, startedAt = alert.startedAt, phone = alert.phone) }

    // The newest state (the alert may have been raised before the first position), then every change.
    LaunchedEffect(alert.messageId) {
        app.apiClient.getMessages(alert.channelId, limit = 10).onSuccess { page -> page.items.firstOrNull { it.id == alert.messageId }?.sosState?.let { state = it } }
        app.apiClient.getChannels().onSuccess { list -> names = list.firstOrNull { it.id == alert.channelId }?.memberNames.orEmpty() }
    }
    LaunchedEffect(alert.messageId) { app.webSocketManager.sosUpdateFlow.collect { e -> if (e.messageId == alert.messageId) e.sosState?.let { state = it } } }
    LaunchedEffect(Unit) { while (true) { delay(10_000); now = System.currentTimeMillis() } }
    BackHandler(onBack = onDismiss)

    val card = SosLogic.card(body, state, now)
    val live = card == SosCard.Active
    val from = startedMs(body, state, now)
    val headBg = if (live) red else c.card
    val headFg = if (live) onRed else c.textPrimary
    val toast = { text: String -> I18nToast.make(context, text, Toast.LENGTH_SHORT).show() }

    Column(Modifier.fillMaxSize().background(c.chatCanvas).navigationBarsPadding()) {
        Column(Modifier.fillMaxWidth().background(headBg).statusBarsPadding().padding(horizontal = 24.dp, vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(76.dp).clip(CircleShape).background(headFg.copy(alpha = 0.9f)).padding(3.dp)) { UserAvatar(alert.senderId, size = 70.dp, avatarId = alert.avatarId) }
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (live) { Icon(CoveStyledIcons.Warning, null, tint = headFg, modifier = Modifier.size(24.dp)); Spacer(Modifier.width(8.dp)) }
                Text(
                    if (live) filled("{name} needs help", "name" to alert.senderName) else calmTitle(card, false, alert.senderName),
                    color = headFg, fontWeight = FontWeight.Bold, fontSize = 22.sp, textAlign = TextAlign.Center
                )
            }
            if (live && alert.note.isNotBlank()) Text("\"${alert.note}\"", color = headFg, fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp))
            val sub = if (live) filled("SOS · {time}", "time" to clockText(from)) + freshness(state, now).let { if (it.isEmpty()) "" else " · $it" } else calmSubtitle(card, state, from)
            Text(sub, color = headFg.copy(alpha = 0.85f), fontSize = 13.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp))
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            if (card != SosCard.Cancelled) SosMap(state, ghost = !live, mapsOn = mapsOn, attribution = attribution, height = 260.dp)
            if (live) {
                val coming = SosLogic.iAmComing(state, me)
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    ActionButton(CoveStyledIcons.UserCheck, if (coming) "You are on your way" else "I'm on my way", Modifier.fillMaxWidth(), filled = true, enabled = !busy && !coming && state?.id?.isNotEmpty() == true) {
                        busy = true
                        scope.launch {
                            SosManager.onMyWay(state!!.id).fold({ s -> if (s != null) state = s }, { toast(it.message ?: "Couldn't send that.") })
                            busy = false
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SosLogic.callUri(body)?.let { uri -> ActionButton(CoveStyledIcons.Phone, "Call", Modifier.weight(1f)) { dial(context, uri) } }
                        ActionButton(CoveStyledIcons.Chat, "Message", Modifier.weight(1f)) {
                            OpenChatRequest.channelName = alert.senderName
                            OpenChatRequest.channelId = alert.channelId
                            onDismiss()
                        }
                        val lat = state?.lat
                        val lng = state?.lng
                        if (lat != null && lng != null) ActionButton(CoveStyledIcons.ArrowUpRight, "Maps", Modifier.weight(1f)) { openInMaps(context, lat, lng, alert.senderName) }
                    }
                    onTheWayLine(state, comingNames, me).takeIf { it.isNotEmpty() }?.let { Text(it, color = c.textMuted, fontSize = 14.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
                }
            } else {
                Text("Location sharing stopped.", color = c.textMuted, fontSize = 14.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(16.dp))
            }
        }
        Text(
            "Dismiss alert", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onDismiss).padding(vertical = 18.dp)
        )
    }
}
