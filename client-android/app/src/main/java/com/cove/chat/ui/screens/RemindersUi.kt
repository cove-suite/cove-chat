package com.cove.chat.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.crypto.CryptoManager
import com.cove.chat.data.ReminderStore
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.Reminder
import com.cove.chat.data.model.ReminderKind
import com.cove.chat.data.model.ReminderLogic
import com.cove.chat.data.model.ReminderLookup
import com.cove.chat.data.model.ReminderPatch
import com.cove.chat.data.model.ReminderRequest
import com.cove.chat.data.model.ReminderTarget
import com.cove.chat.data.model.ScheduledLogic
import com.cove.chat.data.model.previewText
import com.cove.chat.data.remote.ApiException
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.ZoneId
import java.time.ZonedDateTime
import com.cove.chat.ui.theme.CoveTextStyle

/** A message to scroll to once its chat is on screen (the reminder card, the list, or a reminder notification). */
object PendingMessageJump {
    /** [wait]: the message may still be on its way, so give it a moment instead of paging back for it. */
    data class Target(val channelId: String, val messageId: String, val wait: Boolean = false)

    val target = MutableStateFlow<Target?>(null)
}

private fun whenText(millis: Long): String =
    ReminderLogic.whenLabel(millis, System.currentTimeMillis(), AppLanguage.code, ZoneId.systemDefault(), ::t)

private fun toast(message: String) = I18nToast.make(CoveApp.instance, message, Toast.LENGTH_SHORT).show()

/** Sets (or moves) the reminder of one message. */
internal fun setReminder(scope: CoroutineScope, channelId: String, messageId: String, atMillis: Long) {
    scope.launch {
        CoveApp.instance.apiClient.createReminder(ReminderRequest(channelId, messageId, ScheduledLogic.toRfc3339(atMillis)))
            .onSuccess { ReminderStore.put(it); toast(t("Reminder set: {time}").replace("{time}", whenText(atMillis))) }
            .onFailure { toast(it.message ?: "Couldn't set the reminder.") }
    }
}

private fun kindLabel(kind: ReminderKind): String = when (kind) {
    ReminderKind.InOneHour -> "In 1 hour"
    ReminderKind.ThisEvening -> "This evening"
    ReminderKind.TomorrowMorning -> "Tomorrow morning"
    ReminderKind.NextMonday -> "Next Monday"
}

/** The "Remind me" choices, also used by Snooze and by changing a reminder's time. */
@Composable
internal fun ReminderChoiceDialog(title: String, onPick: (Long) -> Unit, onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    val zone = remember { ZoneId.systemDefault() }
    val choices = remember { ReminderLogic.choices(ZonedDateTime.now(zone)) }
    var picking by remember { mutableStateOf(false) }

    fun choose(millis: Long) {
        when (ScheduledLogic.validate(millis, System.currentTimeMillis())) {
            ScheduledLogic.TimeError.TooSoon -> toast("Pick a time at least 2 minutes from now.")
            ScheduledLogic.TimeError.TooFar -> toast("Pick a time within the next year.")
            null -> onPick(millis)
        }
    }

    @Composable
    fun row(label: String, time: String?, onClick: () -> Unit) {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).padding(horizontal = Spacing.lg), verticalAlignment = Alignment.CenterVertically) {
            Text(label, color = c.textPrimary, style = CoveType.body, modifier = Modifier.weight(1f))
            if (time != null) Text(com.cove.chat.ui.components.ltr(time), color = c.textMuted, style = CoveType.caption)
        }
    }

    if (picking) {
        DateTimePickFlow(
            initialMillis = System.currentTimeMillis() + 3_600_000L,
            onPicked = { picking = false; choose(it) },
            onDismiss = { picking = false }
        )
    } else CoveDialog(onDismiss = onDismiss, title = title, size = DialogSize.Sm) {
        Column(Modifier.padding(vertical = Spacing.sm)) {
            choices.forEach { ch -> row(kindLabel(ch.kind), ReminderLogic.clock(ch.epochMillis, AppLanguage.code, zone)) { choose(ch.epochMillis) } }
            Box(Modifier.padding(horizontal = Spacing.lg).fillMaxWidth().height(1.dp).background(c.border))
            row("Pick a time", null) { picking = true }
        }
    }
}

/** Quoted messages already looked up, so a card does not ask again each time it scrolls back into view. */
private val lookups = android.util.LruCache<String, Quoted>(200)

internal fun forgetQuoted() = lookups.evictAll()

internal data class Quoted(val lookup: ReminderLookup, val author: String = "", val senderId: String = "")

/** Asks the server for the quoted message, with the name of who wrote it; a failure is not remembered. */
internal suspend fun loadQuoted(target: ReminderTarget): Quoted {
    val app = CoveApp.instance
    val lookup = ReminderLogic.lookup(app.apiClient.getMessage(target.channelId, target.messageId)) {
        it is ApiException && (it.status == 403 || it.status == 404)
    }
    val quoted = if (lookup !is ReminderLookup.Found) Quoted(lookup) else {
        val sender = lookup.message.senderId
        val author = if (sender == app.preferencesManager.userId) app.preferencesManager.username ?: t("You")
            else app.apiClient.getChannels().getOrNull()?.firstOrNull { it.id == target.channelId }?.memberNames?.get(sender) ?: t("Unknown")
        Quoted(lookup, author, sender)
    }
    if (lookup != ReminderLookup.Failed) lookups.put(target.channelId + "/" + target.messageId, quoted)
    return quoted
}

/** One line of the quoted message: its own text, or the translated kind of message it is. */
internal fun quotedText(m: Message): String = m.previewText().let { if (m.type == "text") it else t(it) }

/** The quoted message of [target]; null while loading. */
@Composable
private fun rememberQuoted(target: ReminderTarget): Pair<Quoted?, () -> Unit> {
    val key = target.channelId + "/" + target.messageId
    var quoted by remember(key) { mutableStateOf(lookups.get(key)) }
    var attempt by remember(key) { mutableIntStateOf(0) }
    val ws = CoveApp.instance.webSocketManager
    LaunchedEffect(key, attempt) {
        if (lookups.get(key) == null) quoted = withContext(Dispatchers.IO) { loadQuoted(target) }
    }
    LaunchedEffect(key) {
        ws.messageDeleteFlow.collect {
            if (it.messageId == target.messageId) Quoted(ReminderLookup.Gone).let { gone -> lookups.put(key, gone); quoted = gone }
        }
    }
    // Leaving or losing a chat changes the answer.
    LaunchedEffect(key) { ws.channelsChangedFlow.collect { lookups.remove(key); attempt++ } }
    return quoted to { quoted = null; attempt++ }
}

/** A delivered reminder in Saved Messages: the quoted message, "Go to message" and "Snooze". */
@Composable
internal fun ReminderCard(
    target: ReminderTarget?,
    textColor: androidx.compose.ui.graphics.Color,
    accent: androidx.compose.ui.graphics.Color,
    onGoTo: (ReminderTarget) -> Unit,
    onSnooze: (ReminderTarget) -> Unit
) {
    Column(Modifier.width(260.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(CoveStyledIcons.Bell, null, tint = CoveTheme.extendedColors.accentBrand, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text("Reminder", color = textColor, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(6.dp))
        val enabled by CoveApp.instance.serverFeatures.reminders.collectAsState()
        if (!enabled) return@Column
        if (target == null) {
            Text("This message is no longer available", color = textColor.copy(alpha = 0.7f), fontSize = 13.sp)
            return@Column
        }
        val (quoted, retry) = rememberQuoted(target)
        val keyVersion by CryptoManager.keyVersion.collectAsState()
        val note: @Composable (String) -> Unit = { Text(it, color = textColor.copy(alpha = 0.7f), fontSize = 13.sp) }
        when (val lookup = quoted?.lookup) {
            null -> note("Loading…")
            ReminderLookup.Gone -> note("This message is no longer available")
            ReminderLookup.Failed -> {
                note("Couldn't load the message.")
                Text("Try again", color = accent, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable(onClick = retry).padding(vertical = 8.dp))
            }
            is ReminderLookup.Found -> {
                val body = remember(lookup.message, keyVersion, AppLanguage.code) { quotedText(lookup.message) }
                Row(Modifier.height(IntrinsicSize.Min)) {
                    Box(Modifier.width(3.dp).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(accent))
                    Column(Modifier.padding(start = 8.dp)) {
                        Text(quoted.author, color = accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = TextDirection.Content))
                        androidx.compose.material3.Text(body, color = textColor, fontSize = 14.sp, maxLines = 4, overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = TextDirection.Content))
                    }
                }
            }
        }
        val state = quoted?.lookup
        if (state is ReminderLookup.Found) {
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((label, action) in listOf("Go to message" to onGoTo, "Snooze" to onSnooze)) {
                    Box(
                        Modifier.weight(1f).fillMaxHeight().heightIn(min = 44.dp).clip(RoundedCornerShape(8.dp)).background(accent.copy(alpha = 0.14f))
                            .clickable(role = Role.Button) { action(target) }.padding(horizontal = 6.dp, vertical = 6.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(label, color = accent, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}

/** The row at the top of Saved Messages that opens the list; only there while something is waiting. */
@Composable
internal fun RemindersBar(count: Int, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    Row(
        Modifier.fillMaxWidth().background(c.card).clickable(onClick = onClick).heightIn(min = 44.dp).padding(horizontal = Spacing.lg),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(CoveStyledIcons.Bell, null, tint = c.accentBrand, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(Spacing.sm))
        Text("Reminders", color = c.textPrimary, style = CoveType.body, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        Text(count.toString(), color = c.textMuted, style = CoveType.label)
    }
}

/** Every waiting reminder, soonest first; a row opens its message, its buttons change the time or remove it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RemindersSheet(onOpen: (ReminderTarget) -> Unit, onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    val items by ReminderStore.items.collectAsState()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var changing by remember { mutableStateOf<Reminder?>(null) }
    LaunchedEffect(items.isEmpty()) { if (items.isEmpty()) onDismiss() }

    // A reminder the server no longer has leaves the list.
    fun failed(id: String, e: Throwable, fallback: String) {
        if (e is ApiException && e.status == 404) ReminderStore.remove(id)
        toast(e.message ?: fallback)
    }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = c.popover, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Spacing.lg)) {
            Text("Reminders", style = CoveType.title, color = c.textPrimary, modifier = Modifier.padding(horizontal = Spacing.lg, vertical = Spacing.sm))
            LazyColumn(Modifier.heightIn(max = 520.dp)) {
                items(items, key = { it.id }) { r ->
                    val target = ReminderTarget(r.channelId, r.messageId)
                    val (quoted, _) = rememberQuoted(target)
                    val keyVersion by CryptoManager.keyVersion.collectAsState()
                    val found = quoted?.lookup as? ReminderLookup.Found
                    val line = remember(quoted, keyVersion, AppLanguage.code) {
                        when (quoted?.lookup) {
                            null -> t("Loading…")
                            is ReminderLookup.Found -> quotedText((quoted.lookup as ReminderLookup.Found).message)
                            ReminderLookup.Gone -> t("This message is no longer available")
                            ReminderLookup.Failed -> t("Couldn't load the message.")
                        }
                    }
                    Row(
                        Modifier.fillMaxWidth().clickable(enabled = quoted != null && quoted.lookup != ReminderLookup.Gone) { onOpen(target) }.padding(start = Spacing.lg, end = Spacing.sm, top = Spacing.sm, bottom = Spacing.sm),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (found != null) UserAvatar(quoted.senderId, size = 32.dp)
                        else Icon(CoveStyledIcons.Bell, null, tint = c.textMuted, modifier = Modifier.padding(6.dp).size(20.dp))
                        Spacer(Modifier.width(Spacing.md))
                        Column(Modifier.weight(1f)) {
                            androidx.compose.material3.Text(line, color = c.textPrimary, style = CoveType.body.copy(textDirection = TextDirection.Content), fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(ReminderLogic.timeMillis(r)?.let { whenText(it) } ?: "", color = c.textMuted, style = CoveType.caption)
                        }
                        CoveIconButton(CoveStyledIcons.Clock, "Change time", { changing = r }, size = 40.dp, iconSize = 18.dp)
                        CoveIconButton(CoveStyledIcons.Trash, "Remove reminder", {
                            scope.launch {
                                CoveApp.instance.apiClient.deleteReminder(r.id)
                                    .onSuccess { ReminderStore.remove(r.id) }
                                    .onFailure { failed(r.id, it, "Couldn't remove the reminder.") }
                            }
                        }, size = 40.dp, iconSize = 18.dp)
                    }
                }
            }
        }
    }

    changing?.let { r ->
        ReminderChoiceDialog("Change time", onDismiss = { changing = null }, onPick = { at ->
            changing = null
            scope.launch {
                CoveApp.instance.apiClient.updateReminder(r.id, ReminderPatch(ScheduledLogic.toRfc3339(at)))
                    .onSuccess { ReminderStore.put(it) }
                    .onFailure { failed(r.id, it, "Couldn't set the reminder.") }
            }
        })
    }
}
