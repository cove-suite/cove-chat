package com.cove.chat.ui.screens

import androidx.compose.foundation.verticalScroll
import com.cove.chat.ui.components.ButtonSize
import dev.cove.kit.icons.CoveStyledIcons
import com.cove.chat.ui.components.chatCard
import com.cove.chat.ui.components.wallpaperClearing
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveType
import androidx.compose.material3.MaterialTheme
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.I18nToast
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import com.cove.chat.ui.components.enterFrom
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import com.cove.chat.ui.components.bubbleSurface
import androidx.compose.foundation.lazy.LazyColumn
import com.cove.chat.ui.components.chatBackgroundPattern
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.material3.Icon
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.MessageText
import com.cove.chat.ui.components.mirrorInRtl
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.crypto.CryptoManager
import com.cove.chat.data.SavedMessages
import com.cove.chat.data.SeenLogic
import com.cove.chat.data.TypingLogic
import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.CreateChannelRequest
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.VideoLimits
import com.cove.chat.data.model.fileMeta
import com.cove.chat.data.model.parseInviteCode
import com.cove.chat.data.model.previewText
import com.cove.chat.data.model.isGrouped
import com.cove.chat.data.model.groupKey
import com.cove.chat.ui.components.BubbleTimeOverlay
import com.cove.chat.data.model.sourceText
import com.cove.chat.data.model.withPrefs
import com.cove.chat.notify.ActiveChat
import com.cove.chat.ui.components.InitialsAvatar
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.SectionDivider
import com.cove.chat.ui.components.UserAvatar
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import com.cove.chat.ui.theme.CoveTextStyle

private val TimeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("hh:mm a", Locale.ENGLISH)
private val DateFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, MMM d, yyyy", Locale.ENGLISH)
private val DateFormatThisYear: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, MMM d", Locale.ENGLISH)
// Russian and Turkish use their own day/month names, day-before-month order and a 24-hour clock.
private val Russian: Locale = Locale.forLanguageTag("ru")
private val RuTimeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Russian)
private val RuDateFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, d MMMM yyyy 'г.'", Russian)
private val RuDateFormatThisYear: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, d MMMM", Russian)
private val Turkish: Locale = Locale.forLanguageTag("tr")
private val TrTimeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Turkish)
private val TrDateFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMMM yyyy, EEE", Turkish)
private val TrDateFormatThisYear: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMMM, EEE", Turkish)

private fun seenTime(z: java.time.ZonedDateTime): String = z.format(
    when (AppLanguage.code) {
        "ru" -> RuTimeFormat
        "tr" -> TrTimeFormat
        else -> TimeFormat
    }
)

private fun parseInstant(s: String): Instant? = runCatching { Instant.parse(s) }.getOrNull()

private fun Message.localDate(): LocalDate? = parseInstant(sentAt)?.atZone(ZoneId.systemDefault())?.toLocalDate()

private fun Message.timeLabel(): String =
    parseInstant(sentAt)?.atZone(ZoneId.systemDefault())?.format(
        when (AppLanguage.code) {
            "ru" -> RuTimeFormat
            "tr" -> TrTimeFormat
            else -> TimeFormat
        }
    ) ?: ""

/**
 * Day separator text for [d]: "Today" / "Yesterday" (source strings, translated on display) or a date formatted for the
 * UI language [lang].
 */
internal fun dayLabel(d: LocalDate, lang: String = AppLanguage.code, today: LocalDate = LocalDate.now()): String = when (d) {
    today -> "Today"
    today.minusDays(1) -> "Yesterday"
    else -> d.format(
        when (lang) {
            "ru" -> if (d.year == today.year) RuDateFormatThisYear else RuDateFormat
            "tr" -> if (d.year == today.year) TrDateFormatThisYear else TrDateFormat
            else -> if (d.year == today.year) DateFormatThisYear else DateFormat
        }
    )
}

/** The link that was held to open the message menu, with its message's id, for "Copy link". */
private var heldLink: Pair<String, String>? = null

/** Plain text of a message, decrypted client-side; non-text kinds show a placeholder. */
private fun bodyOf(m: Message): String =
    when (m.type) {
        "voice", "video" -> "Sent a ${m.type} message (play it on the web or desktop client)"
        "reminder" -> com.cove.chat.ui.components.t(m.previewText())
        "text" -> m.sourceText()
        "bot" -> com.cove.chat.bots.BotLogic.preview(m.sourceText(), keepHidden = true).ifBlank { "Sent a bot message" }
        else -> m.previewText()
    }

/** What a reply quote shows of [m]: never its hidden text. */
private fun quoteOf(m: Message): String = if (m.type == "text" || m.type == "bot") m.previewText() else bodyOf(m)

/**
 * The key of the list's top item (the start of the chat). It differs while the chat is empty: a list keeps its first
 * visible item in place by key, so a chat opened with nothing stored would otherwise stay at the start block, now the
 * oldest end, when its messages arrive. With the empty one gone the list is at the newest message.
 */
internal fun welcomeKey(empty: Boolean): String = if (empty) "welcome-empty" else "welcome"

/**
 * Chat view. Layout follows design-reference/09-chat-messages.png: 48dp top bar, welcome header,
 * day separators, grouped message rows and the rounded input bar. Messages are fetched newest-first
 * and rendered in a reversed list so the newest message is anchored at the bottom.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatScreen(
    channelId: String,
    channelName: String,
    onBack: () -> Unit,
    onStartCall: (withVideo: Boolean) -> Unit,
    onStartWhisper: (peerId: String, peerName: String) -> Unit = { _, _ -> },
    onOpenChat: (channelId: String, name: String) -> Unit = { _, _ -> },
    /** Starts a call in another DM (from a profile card), unlike [onStartCall] which is for this chat. */
    onCallIn: (channelId: String, name: String, withVideo: Boolean) -> Unit = { _, _, _ -> },
    /** Opens Settings (the contact sheet's "Add your phone or email in Settings"). */
    onOpenSettings: () -> Unit = {},
    /** Opens another chat on top of this one (a reminder's "Go to message"). */
    onGoToChat: (channelId: String, name: String) -> Unit = onOpenChat
) {
    val app = CoveApp.instance
    val api = app.apiClient
    val ws = app.webSocketManager
    val me = app.preferencesManager.userId.orEmpty()
    val c = CoveTheme.extendedColors
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val listState = rememberLazyListState()
    val rootView = androidx.compose.ui.platform.LocalView.current
    val keyVersion by CryptoManager.keyVersion.collectAsState()

    val channelState = remember { mutableStateOf<Channel?>(null) }
    var channel by channelState
    // Newest-first, exactly the order the API returns.
    // Last page from the previous visit first, so the chat is readable before the network answers.
    val messagesState = remember(channelId) { mutableStateOf<List<Message>>(com.cove.chat.data.local.ClientCache.readMessages(channelId) ?: emptyList()) }
    var messages by messagesState
    val hasMoreState = remember { mutableStateOf(true) }
    var hasMore by hasMoreState
    // Opaque cursor to the next older page, from the previous answer.
    val olderCursorState = remember { mutableStateOf<String?>(null) }
    var olderCursor by olderCursorState
    var loadingMore by remember { mutableStateOf(false) }
    // The unsent text comes back when the chat is reopened, and follows the user across their devices (see DraftSync).
    val drafts = app.draftSync
    val inputState = remember(channelId) { mutableStateOf(drafts.text(channelId)) }
    var input by inputState
    val replyToState = remember { mutableStateOf<Message?>(null) }
    var replyTo by replyToState
    val editingState = remember { mutableStateOf<Message?>(null) }
    var editing by editingState
    val composerFocusedState = remember { mutableStateOf(false) }
    var composerFocused by composerFocusedState
    // The text is kept locally at once and sent to the server a moment after typing stops. An edit of a sent message
    // is not a draft.
    LaunchedEffect(input, editing) { if (editing == null) drafts.typed(channelId, input, replyTo?.id) }
    // While the composer is focused or a message is being edited a draft from another device must not replace the text.
    LaunchedEffect(composerFocused, editing != null) {
        drafts.setBusy(channelId, composerFocused || editing != null)
        if (!composerFocused) drafts.flush(channelId)
    }
    val editingNow = rememberUpdatedState(editing)
    LaunchedEffect(channelId) {
        drafts.applied.collect { (id, text) -> if (id == channelId && editingNow.value == null) input = text }
    }
    DisposableEffect(channelId) {
        onDispose { drafts.setBusy(channelId, false); drafts.flush(channelId) }
    }
    // Link preview of the first link in the input (built on this device, sent encrypted); off for edits and when the setting is off.
    val composerPreview = rememberComposerPreview(input, active = app.preferencesManager.generateLinkPreviews && editing == null && channel?.isSystemChat != true)
    // Messages ticked in selection mode (long-press one to start); the top bar then offers the bulk actions.
    val selectedIdsState = remember { mutableStateOf<Set<String>>(emptySet()) }
    var selectedIds by selectedIdsState
    // Reactions: the message whose React sheet is open, and the chip whose reactors are listed.
    val reactTargetState = remember { mutableStateOf<Message?>(null) }
    var reactTarget by reactTargetState
    val whoTargetState = remember { mutableStateOf<Pair<String, com.cove.chat.data.model.Reaction>?>(null) }
    var whoTarget by whoTargetState
    // Pinned messages (newest pinned first), the pin the bar shows, and whether the full list is open.
    val pinsState = remember(channelId) { mutableStateOf<List<com.cove.chat.data.model.PinnedMessage>>(emptyList()) }
    var pins by pinsState
    val pinIndexState = remember(channelId) { mutableStateOf(0) }
    var pinIndex by pinIndexState
    val pinsListOpenState = remember { mutableStateOf(false) }
    var pinsListOpen by pinsListOpenState
    // Report dialogs: the message being reported (long-press menu), and the chat's slow-mode deadline (elapsedRealtime, 0 = none).
    val reportTargetState = remember { mutableStateOf<Message?>(null) }
    var reportTarget by reportTargetState
    val slowDeadlineState = remember(channelId) { mutableStateOf(0L) }
    var slowDeadline by slowDeadlineState
    val selecting = selectedIds.isNotEmpty()
    val confirmDeleteState = remember { mutableStateOf(false) }
    var confirmDelete by confirmDeleteState
    // Delete started from the long-press sheet selects just that message for the confirm; cancelling drops it again.
    val deleteFromSheetState = remember { mutableStateOf(false) }
    var deleteFromSheet by deleteFromSheetState
    // Message briefly highlighted after a jump from a quote or the reply strip.
    val highlightIdState = remember { mutableStateOf<String?>(null) }
    var highlightId by highlightIdState
    // Invite code whose join card is open as a dialog (tapped from a link in a message).
    val inviteDialogState = remember { mutableStateOf<String?>(null) }
    var inviteDialog by inviteDialogState
    // Messages that arrived while the list was scrolled away from the bottom; shown on the jump-to-latest button.
    val newCountState = remember { mutableStateOf(0) }
    var newCount by newCountState
    // The message that just arrived at the bottom; only while it is set does the list move its rows.
    val arrivalState = remember(channelId) { mutableStateOf<String?>(null) }
    var arrival by arrivalState
    LaunchedEffect(arrival) { if (arrival != null) { delay(com.cove.chat.ui.theme.Motion.FLY + 60L); arrival = null } }
    // Files sent together: those still on their way, the send window, the group viewer and the pictures in motion.
    val outboxAll by app.outbox.batches.collectAsState()
    val batches = remember(outboxAll, channelId) { outboxAll.filter { it.channelId == channelId } }
    val messageGroups by app.serverFeatures.messageGroups.collectAsState()
    val albums = remember(channelId) { AlbumState() }
    val reducedMotion = com.cove.chat.ui.theme.rememberReducedMotion()
    // "New messages" divider: the read marker the chat had when it was opened (frozen while it stays open), whether
    // that has been looked up yet, whether the newest page came from the server (not only the on-device cache), and
    // whether the list has been placed on the divider.
    val unreadAnchorState = remember(channelId) { mutableStateOf<SeenLogic.Anchor?>(null) }
    var unreadAnchor by unreadAnchorState
    val anchorResolvedState = remember(channelId) { mutableStateOf(false) }
    var anchorResolved by anchorResolvedState
    val historyFreshState = remember(channelId) { mutableStateOf(false) }
    var historyFresh by historyFreshState
    val placedState = remember(channelId) { mutableStateOf(false) }
    var placed by placedState
    // The message whose "seen by" list is open.
    val seenOpenIdState = remember(channelId) { mutableStateOf<String?>(null) }
    var seenOpenId by seenOpenIdState
    val searchingState = remember(channelId) { mutableStateOf(false) }
    var searching by searchingState
    // In-chat search: the text, the filters (sender, dates, has link/file/media/voice) and whether their fields are shown.
    val filtersState = remember(channelId) { mutableStateOf(com.cove.chat.data.model.SearchFilters()) }
    var filters by filtersState
    val filtersOpenState = remember(channelId) { mutableStateOf(false) }
    var filtersOpen by filtersOpenState
    // Which hit is current (0 = the newest), whether it was stepped to or picked, and whether the list covers the chat.
    var resultPos by remember(channelId) { mutableStateOf(0) }
    var searchVisited by remember(channelId) { mutableStateOf(false) }
    var showSearchList by remember(channelId) { mutableStateOf(true) }
    val searchRunState = remember(channelId) { mutableStateOf(0) }
    var searchRun by searchRunState
    // A message to scroll to once the search results (or settings dialog) it was picked from are gone.
    val pendingJumpState = remember(channelId) { mutableStateOf<String?>(null) }
    var pendingJump by pendingJumpState
    // Only the latest jump may scroll the list; leaving the chat ends the one that is running.
    val jumps = remember { com.cove.chat.data.model.LatestRequest() }
    val showMembersState = remember { mutableStateOf(false) }
    var showMembers by showMembersState
    val showProfileState = remember { mutableStateOf(false) }
    var showProfile by showProfileState
    val showExportState = remember { mutableStateOf(false) }
    var showExport by showExportState
    val showFilesDlgState = remember { mutableStateOf(false) }
    var showFilesDlg by showFilesDlgState
    val forwardMsgsState = remember { mutableStateOf<List<Message>>(emptyList()) }
    var forwardMsgs by forwardMsgsState
    val showSettingsState = remember { mutableStateOf(false) }
    var showSettings by showSettingsState
    val profileMentionState = remember { mutableStateOf<MentionMember?>(null) }
    var profileMention by profileMentionState
    // A tapped name that is not (only) a member of this chat: looked up on the server, or a bot's own profile.
    val profileLookupState = remember { mutableStateOf<com.cove.chat.bots.ProfileRef?>(null) }
    var profileLookup by profileLookupState
    val botProfileIdState = remember { mutableStateOf<String?>(null) }
    var botProfileId by botProfileIdState
    val mentionMembers = remember(channel) {
        channel?.let { ch -> ch.memberNames.map { (id, name) -> MentionMember(id, name, ch.memberAvatars[id], ch.memberBots[id] == true, ch.memberBotParents[id], ch.memberVerified[id] == true) } }.orEmpty()
    }
    // Unread mentions of me, for the "next mention" button. Seeded when the chat opens (before the read receipt clears
    // the server counter), extended by live mentions; [mentionsSeeded] holds the receipt back until that is done.
    val mentionCycler = remember(channelId) { MentionCycler() }
    val mentionCountState = remember(channelId) { mutableStateOf(0) }
    var mentionCount by mentionCountState
    val mentionsSeededState = remember(channelId) { mutableStateOf(false) }
    var mentionsSeeded by mentionsSeededState
    val strongMentionNames = remember(channel) { MentionLogic.strongNames(channel?.memberNames?.get(me)) }
    val pageSize = 50

    fun toast(msg: String) = I18nToast.make(context, msg, Toast.LENGTH_SHORT).show()

    // Mute from the chat menu and the DM profile: the lengths come from the shared MuteSheet.
    val muteSheetState = remember { mutableStateOf(false) }
    var muteSheet by muteSheetState
    val chatMuted = channel?.let { ChatListLogic.isMuted(it, System.currentTimeMillis()) } == true
    /** Mutes for [durationMillis] (null = always), or lifts the mute when [unmute]. */
    fun saveMute(durationMillis: Long?, unmute: Boolean = false) {
        val ch = channel ?: return
        val body = if (unmute) com.cove.chat.data.model.prefsPatchBody(clearMute = true)
            else com.cove.chat.data.model.prefsPatchBody(
                mutedUntil = if (durationMillis == null) ChatListLogic.MUTED_ALWAYS else ChatListLogic.muteUntil(System.currentTimeMillis(), durationMillis)
            )
        scope.launch {
            api.updateChannelPrefs(ch.id, body)
                .onSuccess { p -> channel = channel?.withPrefs(p) }
                .onFailure { toast(it.message ?: "Couldn't save.") }
        }
    }

    /** Adds my [emoji] to [m], or takes it back when I already reacted with it. The chip changes on the server's echo. */
    fun reactTo(m: Message, emoji: String) {
        val live = messages.firstOrNull { it.id == m.id } ?: m
        val blocked = com.cove.chat.data.model.ReactionLogic.blockedCode(live.reactions, emoji)
        if (blocked != null) {
            toast("This message already has the most different reactions.")
            return
        }
        val add = !com.cove.chat.data.model.ReactionLogic.shouldRemove(live.reactions, emoji)
        scope.launch { if (!ws.setReaction(channelId, live.id, emoji, add)) toast("Couldn't add that reaction.") }
    }

    /** Pins or unpins [m]. The bar and the list change on the server's `pins_update` echo. */
    fun setPinned(m: Message, pin: Boolean) {
        scope.launch { api.setPin(channelId, m.id, pin).onFailure { toast(it.message ?: "Couldn't change the pin.") } }
    }

    // Locations: the picker, and the bot (by name) whose button asked for my position.
    val locationPickerOpenState = remember { mutableStateOf(false) }
    var locationPickerOpen by locationPickerOpenState
    val botLocationRequestState = remember { mutableStateOf<String?>(null) }
    var botLocationRequest by botLocationRequestState
    val locationOn by app.serverFeatures.location.collectAsState()
    val mapsOn by app.serverFeatures.maps.collectAsState()
    val mapsAttribution by app.serverFeatures.mapsAttribution.collectAsState()

    /** Sends the picked position as a `location` message; a live one is announced so positions follow once the server confirms it. */
    fun sendLocation(choice: LocationChoice) {
        val body = com.cove.chat.location.LocationLogic.buildBody(choice.lat, choice.lng, choice.acc, choice.name, choice.address, choice.liveMs)
        if (body == null) { toast("That location could not be sent."); return }
        scope.launch {
            if (choice.liveMs != null) com.cove.chat.location.LiveShareManager.expect(channelId, System.currentTimeMillis() + choice.liveMs)
            if (ws.sendChatMessage(channelId, body, type = "location", replyToId = replyTo?.id)) {
                replyTo = null
                locationPickerOpen = false
                botLocationRequest = null
            } else {
                com.cove.chat.location.LiveShareManager.cancelExpected(channelId)
                toast("The location could not be sent.")
            }
        }
    }

    // Contact cards: the picker, and the bot (by name) whose button asked for my contact.
    val contactPickerOpenState = remember { mutableStateOf(false) }
    var contactPickerOpen by contactPickerOpenState
    val botContactRequestState = remember { mutableStateOf<String?>(null) }
    var botContactRequest by botContactRequestState
    val contactsOn by app.serverFeatures.contacts.collectAsState()

    /** Sends the cards as `contact` messages, one each; the sheet closes once they are on their way. */
    fun sendContacts(bodies: List<String>) {
        val reply = replyTo?.id
        scope.launch {
            var ok = true
            bodies.forEachIndexed { i, body -> if (!ws.sendChatMessage(channelId, body, type = "contact", replyToId = if (i == 0) reply else null)) ok = false }
            if (ok) {
                replyTo = null
                contactPickerOpen = false
                botContactRequest = null
            } else toast("The contact could not be sent.")
        }
    }

    /** Opens (or creates) the direct chat with the person on a card. */
    fun messageCardPerson(userId: String, name: String) {
        scope.launch {
            api.createChannel(CreateChannelRequest(name = "", members = listOf(me, userId), isPrivate = true)).fold(
                onSuccess = { if (it.id != channelId) onOpenChat(it.id, name) },
                onFailure = { toast(it.message ?: "Couldn't open the chat.") }
            )
        }
    }

    // Polls: the Create poll form, the message whose votes are listed, and the one awaiting "Close poll?".
    val pollCreateOpenState = remember { mutableStateOf(false) }
    var pollCreateOpen by pollCreateOpenState
    // Scheduled messages: my pending ones in this chat (the socket keeps the list in step), the Schedule dialog and the list sheet.
    val allScheduled by ws.scheduled.collectAsState()
    val scheduledHere = remember(allScheduled, channelId) { com.cove.chat.data.model.ScheduledLogic.forChannel(allScheduled, channelId) }
    val scheduleOpenState = remember { mutableStateOf(false) }
    var scheduleOpen by scheduleOpenState
    val scheduleBusyState = remember { mutableStateOf(false) }
    var scheduleBusy by scheduleBusyState
    val scheduledListOpenState = remember { mutableStateOf(false) }
    var scheduledListOpen by scheduledListOpenState
    val pollVotesForState = remember { mutableStateOf<String?>(null) }
    var pollVotesFor by pollVotesForState
    // Reminders: the message "Remind me" or Snooze is choosing a time for, and the list in Saved Messages.
    val remindersOn by app.serverFeatures.reminders.collectAsState()
    val reminders by com.cove.chat.data.ReminderStore.items.collectAsState()
    val remindForState = remember { mutableStateOf<Pair<com.cove.chat.data.model.ReminderTarget, String>?>(null) }
    var remindFor by remindForState
    val remindersOpenState = remember { mutableStateOf(false) }
    var remindersOpen by remindersOpenState
    val pollCloseForState = remember { mutableStateOf<String?>(null) }
    var pollCloseFor by pollCloseForState

    /** Sets my whole selection in a poll: shown at once, then confirmed by the server's `poll_me`. */
    fun setPollVotes(m: Message, selection: List<Int>) {
        val before = m.pollState
        messages = com.cove.chat.polls.PollLogic.applyLocalVote(messages, m.id, selection)
        scope.launch {
            if (!ws.sendPollVote(channelId, m.id, selection)) {
                messages = messages.map { if (it.id == m.id) it.copy(pollState = before) else it }
                toast("Couldn't send. Check your connection and try again.")
            }
        }
    }

    /** A tap on option [index] of a poll: replaces, retracts or toggles my choice (see [com.cove.chat.polls.PollLogic.toggle]). */
    fun votePoll(m: Message, index: Int) {
        val live = messages.firstOrNull { it.id == m.id } ?: m
        val settings = live.poll ?: return
        val state = com.cove.chat.polls.PollLogic.view(live.pollState, settings)
        if (com.cove.chat.polls.PollLogic.isClosed(settings, state, System.currentTimeMillis())) { toast("This poll is closed."); return }
        setPollVotes(live, com.cove.chat.polls.PollLogic.toggle(state.myVotes, index, settings))
    }

    /** Sends a new poll built by the Create poll form. */
    fun createPoll(body: String, settings: com.cove.chat.polls.PollSettings) {
        val reply = replyTo
        scope.launch {
            if (ws.sendChatMessage(channelId, body, type = "poll", replyToId = reply?.id, poll = settings)) {
                pollCreateOpen = false
                replyTo = null
                listState.scrollToItem(0)
            } else toast("Couldn't send. Check your connection and try again.")
        }
    }

    // ── Bots (docs/bots-api.md): slash commands, the action menu and button presses ──
    // Menu of a DM with a bot (clear history / remove conversation / block) and the action awaiting confirmation.
    val botConfirmState = remember { mutableStateOf<String?>(null) }
    var botConfirm by botConfirmState
    val botsSupportedState = remember { mutableStateOf(false) }
    var botsSupported by botsSupportedState
    val commandsState = remember(channelId) { mutableStateOf<List<com.cove.chat.bots.ChannelCommand>>(emptyList()) }
    var commands by commandsState
    val keyboardsState = remember(channelId) { mutableStateOf<List<com.cove.chat.bots.BotKeyboard>>(emptyList()) }
    var keyboards by keyboardsState
    // The user's choice (menu or typing) for the keyboard with this signature, per channel.
    val keyboardChoiceState = remember(channelId) { mutableStateOf<Pair<String, com.cove.chat.bots.BotLogic.KeyboardMode>?>(null) }
    var keyboardChoice by keyboardChoiceState
    val botPendingState = remember(channelId) { mutableStateOf<String?>(null) }
    var botPending by botPendingState
    val botDoneState = remember(channelId) { mutableStateOf<String?>(null) }
    var botDone by botDoneState
    val activeKeyboard = com.cove.chat.bots.BotLogic.pickActiveKeyboard(keyboards)
    val keyboardSig = activeKeyboard?.let { com.cove.chat.bots.BotLogic.keyboardSignature(it) }
    val keyboardMode = keyboardChoice?.takeIf { it.first == keyboardSig }?.second
    val keyboardView = com.cove.chat.bots.BotLogic.keyboardView(activeKeyboard, keyboardMode)
    suspend fun loadBots() {
        val caps = api.getVersion().getOrNull()?.capabilities
        botsSupported = com.cove.chat.data.remote.ApiStandard.supportsBots(caps)
        if (!botsSupported) { commands = emptyList(); keyboards = emptyList(); return }
        api.getChannelCommands(channelId).onSuccess { commands = it }
        api.getChannelKeyboards(channelId).onSuccess { keyboards = it }
    }
    /** Sends an interaction to a bot; tells the user when it fails or the bot is offline. [key] marks the pressed button. */
    suspend fun interact(req: com.cove.chat.bots.InteractionRequest, botName: String, key: String? = null): Boolean {
        botPending = key
        val res = api.sendInteraction(channelId, req)
        botPending = null
        val ok = res.getOrNull()?.delivered == true
        res.onFailure { toast(it.message ?: "Couldn't send that to the bot.") }
        if (res.isSuccess && !ok) toast("$botName is offline and cannot answer right now.")
        if (ok && key != null) { botDone = key; scope.launch { delay(1500); if (botDone == key) botDone = null } }
        return ok
    }

    ChatSync(
        channelState = channelState,
        messagesState = messagesState,
        hasMoreState = hasMoreState,
        olderCursorState = olderCursorState,
        pinsState = pinsState,
        slowDeadlineState = slowDeadlineState,
        highlightIdState = highlightIdState,
        newCountState = newCountState,
        arrivalState = arrivalState,
        unreadAnchorState = unreadAnchorState,
        anchorResolvedState = anchorResolvedState,
        historyFreshState = historyFreshState,
        placedState = placedState,
        searchingState = searchingState,
        mentionCountState = mentionCountState,
        mentionsSeededState = mentionsSeededState,
        keyboardsState = keyboardsState,
        channelId = channelId,
        app = app,
        api = api,
        ws = ws,
        me = me,
        listState = listState,
        jumps = jumps,
        mentionCycler = mentionCycler,
        pageSize = pageSize,
        toast = ::toast,
        loadBots = { loadBots() }
    )

    // Older page when the user scrolls to the top (end of a reversed list).
    val nearTop by remember {
        derivedStateOf {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: 0
            info.totalItemsCount > 0 && last >= info.totalItemsCount - 3
        }
    }
    LaunchedEffect(nearTop, messages.size) {
        if (nearTop && hasMore && !loadingMore && messages.isNotEmpty()) {
            loadingMore = true
            api.getMessages(channelId, pageSize, cursor = olderCursor).onSuccess { older ->
                messages = messages + older.items.filter { o -> messages.none { it.id == o.id } }
                olderCursor = older.nextCursor
                hasMore = older.hasMore
            }
            loadingMore = false
        }
    }

    val names = channel?.memberNames ?: emptyMap()
    fun nameOf(id: String) = if (id == me) app.preferencesManager.username ?: "You" else names[id] ?: "Unknown"
    val isDm = channel?.isDirectMessage == true
    var peerBlocked by remember(channelId) { mutableStateOf(false) }
    // A direct chat with someone the user blocked keeps the composer bar but cannot send (re-read after the profile closes).
    // Bumped after a block or unblock made in this chat, to read the relation again.
    var relationsVersion by remember(channelId) { mutableStateOf(0) }
    LaunchedEffect(channelId, isDm, showProfile, relationsVersion) {
        val peer = channel?.takeIf { it.isDirectMessage }?.members?.firstOrNull { it != me }
        if (peer != null) app.apiClient.getRelationships().onSuccess { rels -> peerBlocked = rels.any { it.type == "blocked" && it.toUserId == peer } }
        else peerBlocked = false
    }
    // Your private Saved Messages chat: no members, invite, rename, call or delete; only Clear history.
    val isSaved = channel?.isSaved == true

    // "X is typing": others' state comes from the socket, ours is sent from the composer text (throttled, privacy-aware).
    val typingState by ws.typingState.collectAsState()
    val typingNow = rememberTypingNow(ws, typingState)
    val typerIds = TypingLogic.active(typingState, channelId, typingNow).filter { it != me }
    val typingText = TypingLogic.summary(typerIds.map { names[it] })
    val appStarted = rememberIsStarted()
    LaunchedEffect(appStarted) { if (!appStarted) drafts.flushAll() }
    val restriction = channel.let { ch ->
        val peer = ch?.takeIf { it.isDirectMessage }?.members?.firstOrNull { it != me }
        ComposerRestriction.of(ch?.isSystemChat == true, peerBlocked, ch?.memberBots?.get(peer) == true, ch?.memberStatuses?.get(peer) == "deleted")
    }
    val composerShown = restriction == null && editing == null
    val typingSender = remember(channelId) { TypingLogic.Sender({ System.currentTimeMillis() }, { app.preferencesManager.sendTypingIndicators }) }
    LaunchedEffect(input, appStarted, composerShown) {
        when (typingSender.onTextChanged(input, appStarted && composerShown)) {
            TypingLogic.Action.Typing -> ws.sendTyping(channelId)
            TypingLogic.Action.Stop -> ws.sendTyping(channelId, stop = true)
            TypingLogic.Action.None -> {}
        }
    }
    DisposableEffect(channelId) { onDispose { if (typingSender.stop() == TypingLogic.Action.Stop) ws.sendTypingAsync(channelId, stop = true) } }
    // The server that keeps the other side of a federated DM or mirrored channel (named in the header).
    val remoteDomain = channel?.federatedDomain?.takeIf { it.isNotBlank() }
    // Every other server this conversation crosses to: no calls or sticker sharing, and your own messages report
    // how far they got.
    val sharedWith = channel?.otherServers.orEmpty()
    val title = channel?.displayName(me) ?: channelName
    // Voice notes and audio files in this chat become the player's playlist (oldest first), so the bar can list them and
    // the next one starts when one ends.
    val playlist = remember(messages.size, keyVersion, names) {
        messages.sortedBy { it.sentAt }.mapNotNull { m ->
            val meta = m.fileMeta() ?: return@mapNotNull null
            val isVoice = m.type == "voice"
            if (!isVoice && !isInlineAudio(meta.mime)) return@mapNotNull null
            VoiceTrack(m.channelId, meta, playlistLabel(isVoice, meta.name, nameOf(m.senderId)))
        }
    }
    LaunchedEffect(playlist) { VoicePlayerController.setQueue(channelId, playlist) }

    val shown = remember(messages, batches, keyVersion) { chatFeed(messages, batches, me) }
    LaunchedEffect(messages) { messages.forEach(com.cove.chat.data.model.GroupMemory::note) }
    // The ticked rows in reading order (a group is ticked as one, by its anchor); ids since deleted drop out.
    val selectedRows = remember(selectedIds, shown) { shown.filter { it.message.id in selectedIds }.asReversed() }
    val selectedMessages = remember(selectedRows) { selectedRows.flatMap { it.parts } }
    androidx.activity.compose.BackHandler(enabled = selecting) { selectedIds = emptySet() }

    val myRole = channel?.memberRoles?.get(me) ?: channel?.userRole ?: 0
    // Slow mode: seconds a plain member still has to wait before the next message (0 for admins, who are exempt).
    val slowRemaining = if (com.cove.chat.data.model.SlowModeLogic.appliesTo(channel, myRole)) rememberSlowModeRemaining(slowDeadline) else 0

    // Who may pin: both people of a DM, the owner of Saved Messages, admins of a channel (or members when the channel
    // allows it); nobody in a chat shared with another server.
    val canPinHere = channel?.let { com.cove.chat.data.model.PinLogic.canPin(it, myRole) } == true
    val pinText: (com.cove.chat.data.model.PinnedMessage) -> String = { p ->
        if (p.message.type == "text") com.cove.chat.data.model.PinLogic.snippet(p.message.previewText())
        else if (p.message.isGrouped) com.cove.chat.data.model.groupPreviewText(com.cove.chat.data.model.partsOf(messages, p.message))
        else p.message.previewText()
    }
    val pinEvents = remember(messages, pins) { com.cove.chat.data.model.PinLogic.eventsByMessage(messages, pins) }

    val searchPanelOpen = searching && showSearchList
    // The on-device history index feeds the hits (cached entries at once, the scan fills in older ones).
    val searchIndex = rememberHistoryIndex(channelId, searchRun, enabled = searching)
    val searchResults = remember(searchIndex.entries, filters, searching) {
        if (searching && filters.isActive) com.cove.chat.data.model.filterIndexed(searchIndex.entries, filters) else emptyList()
    }
    val searchPos = com.cove.chat.data.model.SearchNavLogic.clamp(resultPos, searchResults.size)
    // The hit that was stepped to or picked stays highlighted in the chat for as long as the search is open.
    val searchHitId = if (searching && searchVisited) searchResults.getOrNull(searchPos)?.id else null
    fun closeSearch() { searching = false; filters = com.cove.chat.data.model.SearchFilters(); filtersOpen = false; showSearchList = true; resultPos = 0; searchVisited = false }
    androidx.activity.compose.BackHandler(enabled = searching && !selecting) { closeSearch() }
    // Typing or filtering goes back to the newest hit and shows the list again.
    LaunchedEffect(filters) { resultPos = 0; searchVisited = false; showSearchList = true }
    fun showHit(index: Int) {
        val hit = searchResults.getOrNull(index) ?: return
        resultPos = index
        searchVisited = true
        showSearchList = false
        pendingJump = hit.id
    }
    fun stepSearch(direction: Int) {
        com.cove.chat.data.model.SearchNavLogic.step(searchPos, searchVisited, direction, searchResults.size)?.let(::showHit)
    }

    /** Scrolls to a message and flashes it, loading older pages first when it is further back than what is shown. */
    fun jumpTo(id: String, onResult: ((found: Boolean) -> Unit)? = null) {
        arrival = null
        val jump = jumps.begin()
        scope.launch {
            var attempts = 0
            var failed = false
            while (jumps.isLatest(jump) && messages.none { it.id == id } && hasMore && !failed && attempts < 200) {
                attempts++
                if (loadingMore) { delay(80); continue }
                loadingMore = true
                try {
                    api.getMessages(channelId, pageSize, cursor = olderCursor).fold(
                        onSuccess = { older ->
                            // A replaced jump may belong to a chat that is no longer open: its page is dropped.
                            if (jumps.isLatest(jump)) {
                                messages = messages + older.items.filter { o -> messages.none { it.id == o.id } }
                                olderCursor = older.nextCursor
                                hasMore = older.hasMore
                            }
                        },
                        onFailure = { failed = true }
                    )
                } finally {
                    loadingMore = false
                }
            }
            if (!jumps.isLatest(jump)) return@launch
            val index = chatFeed(messages, app.outbox.batches.value.filter { it.channelId == channelId }, me).indexOfFirst { id in it }
            if (index < 0) { onResult?.invoke(false); toast("Original message isn't loaded."); return@launch }
            if (index > 40) listState.scrollToItem(index) else listState.animateScrollToItem(index)
            onResult?.invoke(true)
            highlightId = id
            delay(1600)
            if (highlightId == id) highlightId = null
        }
    }
    // Picking a search result closes the search first, so the list is on screen when it scrolls.
    LaunchedEffect(pendingJump, searchPanelOpen) {
        val id = pendingJump
        if (id != null && !searchPanelOpen) { pendingJump = null; jumpTo(id) }
    }

    fun goToReminded(target: com.cove.chat.data.model.ReminderTarget) {
        if (target.channelId == channelId) { jumpTo(target.messageId); return }
        scope.launch {
            val chat = api.getChannels().getOrNull()?.firstOrNull { it.id == target.channelId }
            if (chat == null) { toast("This message is no longer available"); return@launch }
            PendingMessageJump.target.value = PendingMessageJump.Target(target.channelId, target.messageId)
            onGoToChat(chat.id, chat.displayName(me))
        }
    }
    // A jump asked for before this chat was on screen, once its history is here and placed.
    val jumpRequest by PendingMessageJump.target.collectAsState()
    LaunchedEffect(jumpRequest, historyFresh, placed) {
        val target = jumpRequest ?: return@LaunchedEffect
        if (target.channelId != channelId || !historyFresh || !placed) return@LaunchedEffect
        // In the screen's scope: clearing the request restarts this effect.
        scope.launch {
            if (target.wait) kotlinx.coroutines.withTimeoutOrNull(3000) {
                androidx.compose.runtime.snapshotFlow { messages.any { it.id == target.messageId } }.first { it }
            } ?: return@launch
            jumpTo(target.messageId)
        }
        PendingMessageJump.target.value = null
    }

    /** Saves [batch] to Saved Messages (created on first use) with an attribution line, reusing the forward machinery. */
    fun saveToSaved(batch: List<Message>) {
        scope.launch {
            val savedChannel = api.getOrCreateSavedChannel().getOrNull()
            if (savedChannel == null || !awaitChannelKey(savedChannel.id)) { toast("Couldn't save the message."); return@launch }
            val source = SavedMessages.sourceLabel(channel?.name.orEmpty().ifBlank { title }, isDm, title)
            val label = com.cove.chat.ui.components.t("Saved from")
            val ok = forwardAll(batch, savedChannel.id) { SavedMessages.header(label, source, it.sentAt) }
            toast(if (ok) "Saved to Saved Messages" else "Couldn't save the message.")
        }
    }

    // First unread message and where the divider goes (the message's own row carries it above its content).
    val firstUnread = remember(messages, unreadAnchor, hasMore) {
        unreadAnchor?.let { SeenLogic.findFirstUnread(messages, it.lastReadAt, me, hasMore) }
    }
    val dividerIndex = remember(shown, firstUnread) { shown.indexOfFirst { firstUnread?.id in it } }

    /** Scrolls so the divider row sits at the top edge of the list, the unread messages following below it. */
    suspend fun scrollToDivider(animated: Boolean) {
        val idx = dividerIndex
        if (idx < 0) return
        listState.scrollToItem(idx)
        delay(32)
        val size = listState.layoutInfo.visibleItemsInfo.firstOrNull { it.index == idx }?.size ?: return
        val room = (listState.layoutInfo.viewportSize.height - size).coerceAtLeast(0)
        if (animated) listState.animateScrollToItem(idx, -room) else listState.scrollToItem(idx, -room)
    }

    // The chat opens on the divider instead of the bottom: older pages are loaded until the first unread message is
    // there, then the list scrolls to it once. The next open starts again from the new read marker.
    LaunchedEffect(anchorResolved, unreadAnchor, historyFresh, firstUnread, messages.size, hasMore, loadingMore) {
        if (!anchorResolved || placed) return@LaunchedEffect
        if (unreadAnchor == null) { placed = true; return@LaunchedEffect }
        val fu = firstUnread
        if (!historyFresh || fu == null) return@LaunchedEffect
        if (!fu.settled) {
            if (!loadingMore && hasMore) {
                loadingMore = true
                // Not in this effect: loadingMore restarts it, which would cancel the request and end the history here.
                scope.launch {
                    api.getMessages(channelId, pageSize, cursor = olderCursor).onSuccess { older ->
                        messages = messages + older.items.filter { o -> messages.none { it.id == o.id } }
                        olderCursor = older.nextCursor
                        hasMore = older.hasMore
                    }.onFailure { hasMore = false }
                    loadingMore = false
                }
            }
            return@LaunchedEffect
        }
        placed = true
        scrollToDivider(animated = false)
    }

    // The jump control: 0 = divider on screen (or none), 1 = it is further up (older), 2 = it is further down.
    val unreadPill by remember(dividerIndex, placed) {
        derivedStateOf {
            if (!placed || dividerIndex < 0) 0
            else {
                val visible = listState.layoutInfo.visibleItemsInfo
                when {
                    visible.isEmpty() || visible.any { it.index == dividerIndex } -> 0
                    dividerIndex > visible.last().index -> 1
                    else -> 2
                }
            }
        }
    }

    // "Seen" receipts: when each member last read this chat (direct messages and small groups only).
    val readState by ws.readState.collectAsState()
    val seenOn = SeenLogic.enabled(channel, app.preferencesManager.sendReadReceipts)
    val seenInfo = remember(seenOn, messages, readState[channelId]) {
        if (seenOn) SeenLogic.compute(messages, me, readState[channelId].orEmpty()) else emptyMap()
    }
    // Loaded when the chat opens and after every reconnect (read_update events are not replayed).
    LaunchedEffect(channelId, seenOn) {
        if (!seenOn) return@LaunchedEffect
        ws.connectionState.collect { up ->
            if (up) api.getChannelMembers(channelId).onSuccess { list ->
                ws.loadReads(channelId, list.filter { it.id != me && it.lastReadAt != null }.associate { it.id to it.lastReadAt!! })
            }
        }
    }

    val showJump by remember { derivedStateOf { listState.firstVisibleItemIndex > 2 } }
    LaunchedEffect(showJump) { if (!showJump) newCount = 0 }

    val uploadingState = remember { mutableStateOf(false) }
    var uploading by uploadingState
    // The picked file's progress card above the composer: shown while it uploads and for a moment once it is done.
    val pendingUploadState = remember { mutableStateOf<UploadUi?>(null) }
    var pendingUpload by pendingUploadState
    fun upload(uri: android.net.Uri?, asPhoto: Boolean) {
        if (uri == null) return
        uploading = true
        val reply = replyTo
        scope.launch {
            val ui = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { describePick(context, uri) }
            pendingUpload = ui
            sendAttachment(context, uri, channelId, asPhoto, replyToId = reply?.id, onProgress = { s, t -> ui.report(s, t) })
                .onSuccess {
                    replyTo = null
                    ui.done = true
                    uploading = false
                    delay(if (ui.isImage) 3500 else 2600)
                    if (pendingUpload === ui) pendingUpload = null
                }
                .onFailure { pendingUpload = null; toast(it.message ?: "Couldn't send the file.") }
            uploading = false
        }
    }
    // A document or song goes at once. Photos and several files open the send window, for a caption or an edit.
    val pickers = rememberFilePickers { uris, asPhoto ->
        if (uris.size == 1 && !asPhoto) upload(uris.first(), false) else if (uris.isNotEmpty()) albums.sendRequest = SendRequest(uris, asDocument = !asPhoto)
    }
    ShareIntake(
        channelId, ready = channel != null, restricted = { restriction != null }, onFiles = { albums.sendRequest = it },
        onText = { input = if (input.isBlank()) it else input + "\n" + it }, onRefused = { toast("You can't send files in this chat.") }
    )

    val recorder = remember { VoiceRecorder(context) }
    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) toast("Allow microphone access in Settings to record voice messages.")
    }
    val recordingState = remember { mutableStateOf(false) }
    var recording by recordingState
    val elapsedState = remember { mutableStateOf(0) }
    var elapsed by elapsedState
    // A stopped recording waiting in the composer for review (play, trim) before it is sent.
    val pendingVoiceState = remember { mutableStateOf<VoiceRecorder.Result?>(null) }
    var pendingVoice by pendingVoiceState
    LaunchedEffect(recording) {
        elapsed = 0
        while (recording) { delay(1000); elapsed++ }
    }
    DisposableEffect(Unit) { onDispose { recorder.cancel(); pendingVoice?.file?.delete() } }
    val showVideoRecorderState = remember { mutableStateOf(false) }
    var showVideoRecorder by showVideoRecorderState
    // The admin sets the video length and size; asked once per chat, 60 s / 50 MB until the server answers or when it is an older one.
    var videoLimits by remember { mutableStateOf(VideoLimits()) }
    LaunchedEffect(Unit) { CoveApp.instance.apiClient.getServerInfo().onSuccess { videoLimits = it.videoLimits() } }
    if (showVideoRecorder) VideoMessageDialog(
        maxSeconds = videoLimits.maxSeconds,
        onDismiss = { showVideoRecorder = false },
        onSend = { f ->
            showVideoRecorder = false
            uploading = true
            scope.launch {
                val reply = replyTo
                runCatching { sendVideoFile(f, channelId, reply?.id, videoLimits) }.onSuccess { replyTo = null }.onFailure { toast(it.message ?: "Couldn't send the video.") }
                uploading = false
            }
        }
    )
    fun finishRecording() {
        recording = false
        val result = recorder.stop()
        if (result == null) { toast("Recording too short."); return }
        uploading = true
        val reply = replyTo
        scope.launch {
            runCatching { sendVoiceFile(result, channelId, reply?.id) }.onSuccess { replyTo = null }.onFailure { toast(it.message ?: "Couldn't send the voice message.") }
            uploading = false
        }
    }


    fun stopForPreview() {
        recording = false
        val result = recorder.stop()
        if (result == null) toast("Recording too short.") else pendingVoice = result
    }
    fun sendPending(result: VoiceRecorder.Result) {
        pendingVoice = null
        uploading = true
        val reply = replyTo
        scope.launch {
            runCatching { sendVoiceFile(result, channelId, reply?.id) }.onSuccess { replyTo = null }.onFailure { toast(it.message ?: "Couldn't send the voice message.") }
            uploading = false
        }
    }

    fun sendSticker(packId: String, item: com.cove.chat.data.model.PackItem) {
        val reply = replyTo
        scope.launch {
            val ok = ws.sendChatMessage(channelId, com.cove.chat.emoji.StickerLogic.encode(packId, item), type = "sticker", replyToId = reply?.id)
            if (ok) { replyTo = null; listState.scrollToItem(0) } else toast("Couldn't send. Check your connection and try again.")
        }
    }

    fun sendGifMessage(gif: com.cove.chat.data.model.GifResult) {
        val reply = replyTo
        scope.launch {
            sendGif(channelId, gif, reply?.id)
                .onSuccess { replyTo = null; listState.scrollToItem(0) }
                .onFailure { toast(com.cove.chat.ui.components.t("Couldn't send the GIF.")) }
        }
    }

    /** Encrypts the typed text exactly like [send] does and hands it to the server to send at [sendAtMillis]. */
    fun scheduleSend(sendAtMillis: Long) {
        val text = input.trim()
        if (text.isEmpty() || scheduleBusy) return
        val reply = replyTo
        val mentions = MentionExtractor.extract(text, mentionMembers, me, MentionLogic.canMentionAll(channel))
        scheduleBusy = true
        scope.launch {
            val enc = CryptoManager.encryptMessage(channelId, text)
            if (enc == null) {
                toast("Couldn't send. Check your connection and try again.")
                scheduleBusy = false
                return@launch
            }
            val preview = composerPreview.payloadFor(channelId, text)
            api.scheduleMessage(
                channelId,
                com.cove.chat.data.model.ScheduleRequest(
                    ciphertext = enc.first, nonce = enc.second, replyToId = reply?.id, mentions = mentions.userIds,
                    mentionEveryone = mentions.everyone, mentionHere = mentions.here, preview = preview,
                    sendAt = com.cove.chat.data.model.ScheduledLogic.toRfc3339(sendAtMillis)
                )
            ).onSuccess {
                ws.noteScheduled(it)
                // The text left the box without being sent, so the server's draft is deleted explicitly.
                drafts.cleared(channelId)
                input = ""
                replyTo = null
                scheduleOpen = false
                toast(com.cove.chat.ui.components.t("Message scheduled for") + " " + formatScheduleTime(sendAtMillis))
            }.onFailure { toast(it.message ?: "Couldn't change the scheduled message.") }
            scheduleBusy = false
        }
    }

    fun send() {
        val text = input.trim()
        if (text.isEmpty() || slowRemaining > 0) return
        val edit = editing
        val reply = replyTo
        // A known /command goes to its bot as an interaction instead of being posted as a message.
        if (edit == null && botsSupported && text.startsWith("/")) {
            val parsed = com.cove.chat.bots.BotLogic.parseSlashInput(text, commands, AppLanguage.code) { name ->
                mentionMembers.firstOrNull { it.username.equals(name, ignoreCase = true) }?.id
            }
            when (parsed) {
                is com.cove.chat.bots.BotLogic.Parsed.Ok -> {
                    input = ""
                    scope.launch {
                        interact(
                            com.cove.chat.bots.InteractionRequest(
                                type = "command", botId = parsed.command.botId, command = parsed.command.name, options = parsed.options.ifEmpty { null }
                            ), parsed.command.botUsername
                        )
                    }
                    return
                }
                is com.cove.chat.bots.BotLogic.Parsed.Error -> {
                    val what = when (parsed.reason) {
                        com.cove.chat.bots.BotLogic.Reason.Missing -> "Missing value for \"${parsed.option}\"."
                        com.cove.chat.bots.BotLogic.Reason.Invalid -> "\"${parsed.option}\" has an invalid value."
                        com.cove.chat.bots.BotLogic.Reason.UnknownOption -> "Unexpected value \"${parsed.option}\"."
                        com.cove.chat.bots.BotLogic.Reason.NotAChoice -> "\"${parsed.option}\" must be one of its listed choices."
                    }
                    toast(com.cove.chat.ui.components.t(what) + " " + com.cove.chat.bots.BotLogic.usageLine(parsed.command, AppLanguage.code))
                    return
                }
                com.cove.chat.bots.BotLogic.Parsed.None -> Unit
            }
        }
        val mentions = MentionExtractor.extract(text, mentionMembers, me, MentionLogic.canMentionAll(channel))
        scope.launch {
            val preview = if (edit == null) composerPreview.payloadFor(channelId, text) else null
            val ok = if (edit != null) ws.editMessage(channelId, edit.id, text, mentions)
            else ws.sendChatMessage(channelId, text, replyToId = reply?.id, mentions = mentions, preview = preview)
            if (ok) {
                // The server removes the draft with the message; this only settles a save still on its way.
                if (edit == null) drafts.sent(channelId)
                input = ""
                editing = null
                replyTo = null
                listState.scrollToItem(0)
            } else toast("Couldn't send. Check your connection and try again.")
        }
    }
    Box(Modifier.fillMaxSize()) {
    Column(
        Modifier
            .fillMaxSize()
            .background(c.chatCanvas)
            .navigationBarsPadding()
            .imePadding()
    ) {
        ChatHeader(
            channelState = channelState,
            inputState = inputState,
            replyToState = replyToState,
            editingState = editingState,
            selectedIdsState = selectedIdsState,
            pinsState = pinsState,
            pinIndexState = pinIndexState,
            pinsListOpenState = pinsListOpenState,
            confirmDeleteState = confirmDeleteState,
            searchingState = searchingState,
            filtersState = filtersState,
            filtersOpenState = filtersOpenState,
            showProfileState = showProfileState,
            showExportState = showExportState,
            showFilesDlgState = showFilesDlgState,
            forwardMsgsState = forwardMsgsState,
            muteSheetState = muteSheetState,
            remindersOpenState = remindersOpenState,
            botConfirmState = botConfirmState,
            channelId = channelId,
            onBack = onBack,
            me = me,
            c = c,
            context = context,
            selecting = selecting,
            chatMuted = chatMuted,
            remindersOn = remindersOn,
            reminders = reminders,
            isDm = isDm,
            isSaved = isSaved,
            remoteDomain = remoteDomain,
            sharedWith = sharedWith,
            title = title,
            selectedRows = selectedRows,
            selectedMessages = selectedMessages,
            myRole = myRole,
            canPinHere = canPinHere,
            pinText = pinText,
            searchIndex = searchIndex,
            searchResults = searchResults,
            searchPos = searchPos,
            toast = ::toast,
            saveMute = { d, u -> saveMute(d, u) },
            setPinned = ::setPinned,
            nameOf = ::nameOf,
            closeSearch = ::closeSearch,
            stepSearch = ::stepSearch,
            jumpTo = { jumpTo(it) },
            saveToSaved = ::saveToSaved
        )

        // Messages (reversed: index 0 is the newest, drawn at the bottom)
        Box(Modifier.weight(1f).fillMaxWidth()) {
        // The wallpaper is its own layer behind the list, baked once; it does not scroll or recompose with the messages.
        com.cove.chat.ui.components.ChatWallpaperLayer(Modifier.fillMaxSize())
        ChatFeed(
            channelState = channelState,
            messagesState = messagesState,
            replyToState = replyToState,
            editingState = editingState,
            selectedIdsState = selectedIdsState,
            reactTargetState = reactTargetState,
            whoTargetState = whoTargetState,
            highlightIdState = highlightIdState,
            inviteDialogState = inviteDialogState,
            arrivalState = arrivalState,
            unreadAnchorState = unreadAnchorState,
            historyFreshState = historyFreshState,
            seenOpenIdState = seenOpenIdState,
            filtersState = filtersState,
            forwardMsgsState = forwardMsgsState,
            profileMentionState = profileMentionState,
            profileLookupState = profileLookupState,
            botProfileIdState = botProfileIdState,
            botLocationRequestState = botLocationRequestState,
            botContactRequestState = botContactRequestState,
            pollVotesForState = pollVotesForState,
            remindForState = remindForState,
            pollCloseForState = pollCloseForState,
            botPendingState = botPendingState,
            botDoneState = botDoneState,
            channelId = channelId,
            onOpenChat = onOpenChat,
            me = me,
            scope = scope,
            context = context,
            listState = listState,
            rootView = rootView,
            keyVersion = keyVersion,
            selecting = selecting,
            albums = albums,
            reducedMotion = reducedMotion,
            mentionMembers = mentionMembers,
            strongMentionNames = strongMentionNames,
            isDm = isDm,
            isSaved = isSaved,
            remoteDomain = remoteDomain,
            sharedWith = sharedWith,
            title = title,
            shown = shown,
            myRole = myRole,
            pinEvents = pinEvents,
            searchHitId = searchHitId,
            firstUnread = firstUnread,
            seenInfo = seenInfo,
            toast = ::toast,
            reactTo = ::reactTo,
            messageCardPerson = ::messageCardPerson,
            setPollVotes = ::setPollVotes,
            votePoll = ::votePoll,
            interact = { r, n, k -> interact(r, n, k) },
            nameOf = ::nameOf,
            jumpTo = { jumpTo(it) },
            goToReminded = ::goToReminded
        )

        ChatJumpButtons(
            newCountState = newCountState,
            unreadAnchorState = unreadAnchorState,
            mentionCountState = mentionCountState,
            c = c,
            scope = scope,
            listState = listState,
            reducedMotion = reducedMotion,
            mentionCycler = mentionCycler,
            unreadPill = unreadPill,
            showJump = showJump,
            jumpThen = { id, then -> jumpTo(id, then) },
            scrollToDivider = { scrollToDivider(it) }
        )
        ChatListOverlays(
            channelState = channelState,
            messagesState = messagesState,
            inputState = inputState,
            replyToState = replyToState,
            editingState = editingState,
            selectedIdsState = selectedIdsState,
            reactTargetState = reactTargetState,
            whoTargetState = whoTargetState,
            pinsState = pinsState,
            reportTargetState = reportTargetState,
            confirmDeleteState = confirmDeleteState,
            deleteFromSheetState = deleteFromSheetState,
            seenOpenIdState = seenOpenIdState,
            filtersState = filtersState,
            searchRunState = searchRunState,
            forwardMsgsState = forwardMsgsState,
            remindForState = remindForState,
            channelId = channelId,
            me = me,
            context = context,
            remindersOn = remindersOn,
            isSaved = isSaved,
            myRole = myRole,
            canPinHere = canPinHere,
            searchPanelOpen = searchPanelOpen,
            searchIndex = searchIndex,
            searchResults = searchResults,
            searchHitId = searchHitId,
            seenInfo = seenInfo,
            toast = ::toast,
            reactTo = ::reactTo,
            setPinned = ::setPinned,
            nameOf = ::nameOf,
            showHit = ::showHit,
            saveToSaved = ::saveToSaved
        )
        }

        ChatComposer(
            channelState = channelState,
            inputState = inputState,
            replyToState = replyToState,
            editingState = editingState,
            composerFocusedState = composerFocusedState,
            locationPickerOpenState = locationPickerOpenState,
            botLocationRequestState = botLocationRequestState,
            contactPickerOpenState = contactPickerOpenState,
            botContactRequestState = botContactRequestState,
            pollCreateOpenState = pollCreateOpenState,
            scheduleOpenState = scheduleOpenState,
            scheduledListOpenState = scheduledListOpenState,
            botsSupportedState = botsSupportedState,
            commandsState = commandsState,
            keyboardChoiceState = keyboardChoiceState,
            botPendingState = botPendingState,
            uploadingState = uploadingState,
            pendingUploadState = pendingUploadState,
            recordingState = recordingState,
            elapsedState = elapsedState,
            pendingVoiceState = pendingVoiceState,
            showVideoRecorderState = showVideoRecorderState,
            me = me,
            scope = scope,
            context = context,
            composerPreview = composerPreview,
            mentionMembers = mentionMembers,
            locationOn = locationOn,
            contactsOn = contactsOn,
            scheduledHere = scheduledHere,
            activeKeyboard = activeKeyboard,
            keyboardSig = keyboardSig,
            keyboardMode = keyboardMode,
            keyboardView = keyboardView,
            isDm = isDm,
            isSaved = isSaved,
            typingText = typingText,
            restriction = restriction,
            onRestrictionAction = { r, done ->
                val peer = channel?.members?.firstOrNull { it != me }
                if (r == ComposerRestriction.Deleted || peer == null) { botConfirm = "delete"; done() }
                else scope.launch {
                    app.apiClient.relationshipAction(peer, "unblock").onSuccess {
                        peerBlocked = false
                        relationsVersion++
                        // Restarting a bot also tells it the person is back, like its Start button.
                        if (r == ComposerRestriction.BlockedBot) app.apiClient.startBot(peer).onFailure { toast(it.message ?: "Couldn't start the bot.") }
                    }.onFailure { toast(it.message ?: "Couldn't unblock.") }
                    done()
                }
            },
            sharedWith = sharedWith,
            title = title,
            myRole = myRole,
            slowRemaining = slowRemaining,
            pickers = pickers,
            recorder = recorder,
            micPermission = micPermission,
            toast = ::toast,
            interact = { r, n, k -> interact(r, n, k) },
            nameOf = ::nameOf,
            jumpTo = { jumpTo(it) },
            finishRecording = ::finishRecording,
            stopForPreview = ::stopForPreview,
            sendPending = ::sendPending,
            sendSticker = ::sendSticker,
            sendGifMessage = ::sendGifMessage,
            send = ::send
        )
    }
    AlbumFlights(albums)
    }

    ChatDialogs(
        channelState = channelState,
        messagesState = messagesState,
        hasMoreState = hasMoreState,
        olderCursorState = olderCursorState,
        replyToState = replyToState,
        selectedIdsState = selectedIdsState,
        reportTargetState = reportTargetState,
        confirmDeleteState = confirmDeleteState,
        deleteFromSheetState = deleteFromSheetState,
        inviteDialogState = inviteDialogState,
        arrivalState = arrivalState,
        searchingState = searchingState,
        pendingJumpState = pendingJumpState,
        showMembersState = showMembersState,
        showProfileState = showProfileState,
        showExportState = showExportState,
        showFilesDlgState = showFilesDlgState,
        forwardMsgsState = forwardMsgsState,
        showSettingsState = showSettingsState,
        profileMentionState = profileMentionState,
        profileLookupState = profileLookupState,
        botProfileIdState = botProfileIdState,
        muteSheetState = muteSheetState,
        locationPickerOpenState = locationPickerOpenState,
        botLocationRequestState = botLocationRequestState,
        contactPickerOpenState = contactPickerOpenState,
        botContactRequestState = botContactRequestState,
        pollCreateOpenState = pollCreateOpenState,
        scheduleOpenState = scheduleOpenState,
        scheduleBusyState = scheduleBusyState,
        scheduledListOpenState = scheduledListOpenState,
        pollVotesForState = pollVotesForState,
        remindForState = remindForState,
        remindersOpenState = remindersOpenState,
        pollCloseForState = pollCloseForState,
        botConfirmState = botConfirmState,
        channelId = channelId,
        onBack = onBack,
        onBlocked = { relationsVersion++ },
        onStartCall = onStartCall,
        onStartWhisper = onStartWhisper,
        onOpenChat = onOpenChat,
        onCallIn = onCallIn,
        onOpenSettings = onOpenSettings,
        app = app,
        api = api,
        ws = ws,
        me = me,
        scope = scope,
        listState = listState,
        keyVersion = keyVersion,
        messageGroups = messageGroups,
        albums = albums,
        mentionMembers = mentionMembers,
        mapsOn = mapsOn,
        mapsAttribution = mapsAttribution,
        isDm = isDm,
        isSaved = isSaved,
        remoteDomain = remoteDomain,
        title = title,
        shown = shown,
        selectedRows = selectedRows,
        myRole = myRole,
        toast = ::toast,
        saveMute = { d, u -> saveMute(d, u) },
        sendLocation = ::sendLocation,
        sendContacts = ::sendContacts,
        createPoll = ::createPoll,
        nameOf = ::nameOf,
        goToReminded = ::goToReminded,
        scheduleSend = ::scheduleSend
    )

}

/** The bar above a chat: back, who it is (tap for the profile), search and the chat's menu. */
@Composable
private fun ChatTitleBar(
    channelId: String,
    channel: Channel?,
    title: String,
    me: String,
    isDm: Boolean,
    isSaved: Boolean,
    remoteDomain: String?,
    sharedWith: List<String>,
    chatMuted: Boolean,
    onBack: () -> Unit,
    onProfile: () -> Unit,
    onSearch: () -> Unit,
    onMute: () -> Unit,
    onFiles: () -> Unit,
    onExport: () -> Unit,
    onBotAction: (String) -> Unit
) {
    val c = CoveTheme.extendedColors
    var botMenuOpen by remember { mutableStateOf(false) }
    var exportMenuOpen by remember { mutableStateOf(false) }
    var savedMenuOpen by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().height(56.dp).padding(end = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(Modifier.size(48.dp).clip(CircleShape).clickable(onClick = onBack), contentAlignment = Alignment.Center) {
            Icon(CoveStyledIcons.ChevronLeft, "Back", tint = c.textPrimary, modifier = Modifier.size(26.dp))
        }
        // Avatar + title open the profile (person for a DM, group profile otherwise), like the web header.
        Row(Modifier.weight(1f).fillMaxHeight().clickable(enabled = !isSaved) { onProfile() }, verticalAlignment = Alignment.CenterVertically) {
        if (isDm) {
            UserAvatar(channel?.members?.firstOrNull { it != me } ?: channelId, size = 38.dp, avatarId = channel?.memberAvatars?.get(channel?.members?.firstOrNull { it != me }))
        } else {
            com.cove.chat.ui.components.ChannelAvatar(channelId, title, channel?.avatarId, size = 38.dp, saved = isSaved)
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.Center) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, color = c.textPrimary, fontSize = CoveType.body.fontSize, lineHeight = 1.2.em, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (isDm && channel?.members?.firstOrNull { it != me }?.let { channel?.memberVerified?.get(it) } == true) {
                    Spacer(Modifier.width(5.dp))
                    com.cove.chat.ui.components.VerifiedBadgeIcon()
                }
                if (remoteDomain != null) {
                    Spacer(Modifier.width(6.dp))
                    com.cove.chat.ui.components.RemoteBadge(remoteDomain)
                } else if (sharedWith.isNotEmpty()) {
                    Spacer(Modifier.width(6.dp))
                    com.cove.chat.ui.components.SharedBadge(sharedWith)
                }
            }
            if (!isDm && !isSaved) Text(com.cove.chat.ui.components.countOf(channel?.members?.size ?: 0, "member"), color = c.textMuted, fontSize = CoveType.caption.fontSize, lineHeight = 1.2.em, maxLines = 1)
        }
        }
        CoveIconButton(CoveStyledIcons.Search, "Search", onSearch, size = 48.dp, iconSize = 22.dp)
        val botPeer = channel?.takeIf { it.isDirectMessage }?.members?.firstOrNull { it != me }?.takeIf { channel?.memberBots?.get(it) == true }
        if (botPeer != null) Box {
            CoveIconButton(CoveStyledIcons.MoreVertical, "Bot chat options", { botMenuOpen = true }, size = 48.dp, iconSize = 21.dp)
            DropdownMenu(expanded = botMenuOpen, onDismissRequest = { botMenuOpen = false }) {
                DropdownMenuItem(text = { Text(if (chatMuted) "Unmute" else "Mute…") }, onClick = { botMenuOpen = false; onMute() })
                DropdownMenuItem(text = { Text("Files") }, onClick = { botMenuOpen = false; onFiles() })
                DropdownMenuItem(text = { Text("Export chat") }, onClick = { botMenuOpen = false; onExport() })
                DropdownMenuItem(text = { Text("Clear history") }, onClick = { botMenuOpen = false; onBotAction("clear") })
                DropdownMenuItem(text = { Text("Remove conversation") }, onClick = { botMenuOpen = false; onBotAction("remove") })
                DropdownMenuItem(text = { Text("Block bot", color = MaterialTheme.colorScheme.error) }, onClick = { botMenuOpen = false; onBotAction("block") })
            }
        }
        // Every other chat (channel or direct message) has one overflow item: Export chat.
        if (botPeer == null && !isSaved && channel != null) Box {
            CoveIconButton(CoveStyledIcons.MoreVertical, "Chat options", { exportMenuOpen = true }, size = 48.dp, iconSize = 21.dp)
            DropdownMenu(expanded = exportMenuOpen, onDismissRequest = { exportMenuOpen = false }) {
                DropdownMenuItem(text = { Text(if (chatMuted) "Unmute" else "Mute…") }, onClick = { exportMenuOpen = false; onMute() })
                DropdownMenuItem(text = { Text("Files") }, onClick = { exportMenuOpen = false; onFiles() })
                DropdownMenuItem(text = { Text("Export chat") }, onClick = { exportMenuOpen = false; onExport() })
            }
        }
        // Saved Messages offers nothing but Clear history (no members, invite, rename, calls or delete).
        if (isSaved) Box {
            CoveIconButton(CoveStyledIcons.MoreVertical, "Saved Messages options", { savedMenuOpen = true }, size = 48.dp, iconSize = 21.dp)
            DropdownMenu(expanded = savedMenuOpen, onDismissRequest = { savedMenuOpen = false }) {
                DropdownMenuItem(text = { Text("Files") }, onClick = { savedMenuOpen = false; onFiles() })
                DropdownMenuItem(text = { Text("Clear history") }, onClick = { savedMenuOpen = false; onBotAction("clear") })
            }
        }
        // Members, settings and calling live in the profile (tap the header), so the bar is just search and a
        // stray tap cannot start a call.
    }
}

/** Keeps the open chat in step: history, the socket's events, pins and the chat's own state. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ChatSync(
    channelState: androidx.compose.runtime.MutableState<Channel?>,
    messagesState: androidx.compose.runtime.MutableState<List<Message>>,
    hasMoreState: androidx.compose.runtime.MutableState<Boolean>,
    olderCursorState: androidx.compose.runtime.MutableState<String?>,
    pinsState: androidx.compose.runtime.MutableState<List<com.cove.chat.data.model.PinnedMessage>>,
    slowDeadlineState: androidx.compose.runtime.MutableState<Long>,
    highlightIdState: androidx.compose.runtime.MutableState<String?>,
    newCountState: androidx.compose.runtime.MutableState<Int>,
    arrivalState: androidx.compose.runtime.MutableState<String?>,
    unreadAnchorState: androidx.compose.runtime.MutableState<SeenLogic.Anchor?>,
    anchorResolvedState: androidx.compose.runtime.MutableState<Boolean>,
    historyFreshState: androidx.compose.runtime.MutableState<Boolean>,
    placedState: androidx.compose.runtime.MutableState<Boolean>,
    searchingState: androidx.compose.runtime.MutableState<Boolean>,
    mentionCountState: androidx.compose.runtime.MutableState<Int>,
    mentionsSeededState: androidx.compose.runtime.MutableState<Boolean>,
    keyboardsState: androidx.compose.runtime.MutableState<List<com.cove.chat.bots.BotKeyboard>>,
    channelId: String,
    app: CoveApp,
    api: com.cove.chat.data.remote.ApiClient,
    ws: com.cove.chat.data.remote.WebSocketManager,
    me: String,
    listState: androidx.compose.foundation.lazy.LazyListState,
    jumps: com.cove.chat.data.model.LatestRequest,
    mentionCycler: MentionCycler,
    pageSize: Int,
    toast: (String) -> Unit,
    loadBots: suspend () -> Unit
) {
    var channel by channelState
    var messages by messagesState
    var hasMore by hasMoreState
    var olderCursor by olderCursorState
    var pins by pinsState
    var slowDeadline by slowDeadlineState
    var highlightId by highlightIdState
    var newCount by newCountState
    var arrival by arrivalState
    var unreadAnchor by unreadAnchorState
    var anchorResolved by anchorResolvedState
    var historyFresh by historyFreshState
    var placed by placedState
    var searching by searchingState
    var mentionCount by mentionCountState
    var mentionsSeeded by mentionsSeededState
    var keyboards by keyboardsState
    // Opening a chat marks it read and silences its notification; the chat counts as "active" while shown.
    DisposableEffect(channelId) {
        ActiveChat.channelId = channelId
        app.notificationHelper.clear(channelId)
        onDispose {
            jumps.begin()
            if (ActiveChat.channelId == channelId) ActiveChat.channelId = null
            if (PendingMessageJump.target.value?.channelId == channelId) PendingMessageJump.target.value = null
        }
    }
    LaunchedEffect(channelId) {
        ws.connectionState.collect {
            if (it) {
                androidx.compose.runtime.snapshotFlow { mentionsSeeded }.first { seeded -> seeded }
                ws.sendReadReceipt(channelId)
            }
        }
    }

    // The list keeps its place by message, so newer ones from the server would load out of sight below the last saved one.
    // Called right before they are put in; the unread divider and a jump to a message place the list themselves.
    fun stayAtNewest() {
        if (listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset < 48 && highlightId == null) listState.requestScrollToItem(0)
    }
    LaunchedEffect(channelId) {
        api.getChannels().onSuccess { list -> channel = list.firstOrNull { it.id == channelId } }
        // Before the read receipt below moves the marker: the divider is placed from how things stood on opening.
        unreadAnchor = SeenLogic.anchor(channel)
        anchorResolved = true
        val unreadMentions = channel?.unreadMentions ?: 0
        if (unreadMentions > 0) {
            api.getMentionIds(channelId, unreadMentions).onSuccess { mentionCycler.seed(it); mentionCount = mentionCycler.count }
        }
        mentionsSeeded = true
        api.getMessages(channelId, pageSize).onSuccess {
            stayAtNewest()
            messages = it.items
            com.cove.chat.data.local.ClientCache.writeMessages(channelId, it.items)
            olderCursor = it.nextCursor
            hasMore = it.hasMore
            historyFresh = true
        }
    }
    // What was sent, edited or deleted while the socket was down is not sent again (the server also disconnects a
    // client that falls too far behind): reload the newest page after reconnecting.
    LaunchedEffect(channelId) {
        var dropped = false
        ws.connectionState.collect { up ->
            if (!up) {
                dropped = true
            } else if (dropped) {
                dropped = false
                api.getMessages(channelId, pageSize).onSuccess { page ->
                    val merged = com.cove.chat.data.mergeLatestPage(messages, page.items)
                    if (merged == null) {
                        olderCursor = page.nextCursor
                        hasMore = page.hasMore
                    }
                    stayAtNewest()
                    messages = merged ?: page.items
                    historyFresh = true
                    com.cove.chat.data.local.ClientCache.writeMessages(channelId, page.items)
                }
            }
        }
    }
    LaunchedEffect(channelId) { ws.channelsChangedFlow.collect { api.getChannels().onSuccess { l -> channel = l.firstOrNull { it.id == channelId } }; loadBots() } }
    LaunchedEffect(channelId) { loadBots() }
    // Pinned messages: loaded once the chat is known (a chat shared with another server has none), again after the
    // socket came back, and kept current by `pins_update` (a new pin is fetched, an unpin is dropped).
    val pinsAvailable = channel?.let { com.cove.chat.data.model.PinLogic.available(it) } == true
    suspend fun loadPins() {
        if (pinsAvailable) api.getPins(channelId).onSuccess { pins = it }
    }
    LaunchedEffect(channelId, pinsAvailable) { loadPins() }
    // My pending scheduled messages of this chat (a refresh of what the app loaded at start).
    LaunchedEffect(channelId) {
        api.getChannelScheduled(channelId).onSuccess { mine ->
            ws.setScheduled(ws.scheduled.value.filterNot { it.channelId == channelId } + mine)
        }
    }
    LaunchedEffect(channelId, pinsAvailable) {
        var dropped = false
        ws.connectionState.collect { up -> if (!up) dropped = true else if (dropped) { dropped = false; loadPins() } }
    }
    LaunchedEffect(channelId, pinsAvailable) {
        ws.pinsFlow.collect { u ->
            if (u.channelId != channelId) return@collect
            if (u.pinned) loadPins() else pins = com.cove.chat.data.model.PinLogic.without(pins, u.messageId)
        }
    }
    LaunchedEffect(channelId) {
        ws.keyboardFlow.collect { u -> if (u.channelId == channelId) keyboards = com.cove.chat.bots.BotLogic.applyKeyboardUpdate(keyboards, u) }
    }
    // Delivery states of your own messages in a federated DM (`message_delivery`). One can arrive right after its
    // message was sent but before the message event itself is collected, so the newest states are kept briefly and
    // also applied when that message shows up.
    val notedDeliveries = remember { java.util.concurrent.ConcurrentHashMap<String, Pair<String, String?>>() }
    LaunchedEffect(channelId) {
        ws.deliveryFlow.collect { u ->
            if (u.channelId != channelId) return@collect
            if (notedDeliveries.size > 200) notedDeliveries.clear()
            val error = u.error?.takeIf { it.isNotBlank() }
            notedDeliveries[u.messageId] = u.delivery to error
            messages = messages.map { if (it.id == u.messageId) it.copy(delivery = u.delivery, deliveryError = error) else it }
        }
    }
    LaunchedEffect(channelId) {
        ws.messageFlow.collect { incoming ->
            if (incoming.channelId == channelId && messages.none { it.id == incoming.id }) {
                val m = notedDeliveries.remove(incoming.id)?.let { (d, e) -> incoming.copy(delivery = d, deliveryError = e) } ?: incoming
                val joins = joinsShownRow(m, messages, me)
                // Keep the list on the newest message so it rises into place; decided before the list changes.
                val moves = com.cove.chat.ui.components.MotionRules.messageMoves(
                    placed, historyFresh,
                    atBottom = listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset < 48,
                    jumping = highlightId != null || searching
                )
                if (moves && !joins) { arrival = m.id; listState.requestScrollToItem(0) }
                messages = listOf(m) + messages
                if (MentionLogic.mentionsMe(m, me)) { mentionCycler.add(m.id); mentionCount = mentionCycler.count }
                ws.sendReadReceipt(channelId)
                if (!moves && !joins) { if (listState.firstVisibleItemIndex <= 1) listState.animateScrollToItem(0) else if (m.senderId != me) newCount++ }
            }
        }
    }
    // Slow mode: my own message (from any of my devices) starts the wait; a (re)loaded channel brings the server's value.
    LaunchedEffect(channelId) {
        ws.messageFlow.collect { incoming ->
            if (incoming.channelId == channelId && incoming.senderId == me) {
                val role = channel?.let { it.memberRoles[me] ?: it.userRole } ?: 0
                val next = com.cove.chat.data.model.SlowModeLogic.deadlineAfterOwnMessage(android.os.SystemClock.elapsedRealtime(), channel?.slowModeSeconds ?: 0, role)
                if (next > 0L) slowDeadline = next
            }
        }
    }
    LaunchedEffect(channel) {
        channel?.let {
            slowDeadline = com.cove.chat.data.model.SlowModeLogic.deadlineAfterLoad(slowDeadline, android.os.SystemClock.elapsedRealtime(), it.slowModeRetryMs, it.slowModeSeconds)
        }
    }
    LaunchedEffect(channelId) {
        ws.messageUpdateFlow.collect { u ->
            if (u.channelId == channelId) {
                messages = messages.map { if (it.id == u.id) com.cove.chat.data.model.ReactionLogic.keepReactions(it, u) else it }
                if (u.type == "text") com.cove.chat.data.model.indexMessage(u.id, u.senderId, u.sentAt, u.type, u.sourceText())?.let { com.cove.chat.data.local.ClientCache.updateIndexedMessage(channelId, it) }
            }
        }
    }
    // Emoji reactions: each `reaction_update` changes one chip; a refusal (limits...) is told to the user.
    LaunchedEffect(channelId) {
        ws.reactionFlow.collect { u ->
            if (u.channelId == channelId) {
                com.cove.chat.ui.components.LiveMotion.mark("reaction:${u.messageId}")
                messages = messages.map { if (it.id == u.messageId) it.copy(reactions = com.cove.chat.data.model.ReactionLogic.apply(it.reactions, u, me)) else it }
            }
        }
    }
    LaunchedEffect(channelId) {
        ws.reactionErrorFlow.collect { e ->
            if (e.channelId == channelId) toast(when (e.code) {
                "reaction_limit" -> "This message already has the most different reactions."
                else -> "Couldn't add that reaction."
            })
        }
    }
    // Polls: `poll_update` carries the tally for everyone, `poll_me` my own selection (only my connections get it).
    LaunchedEffect(channelId) {
        ws.pollUpdateFlow.collect { u -> if (u.channelId == channelId) messages = com.cove.chat.polls.PollLogic.applyUpdate(messages, u) }
    }
    LaunchedEffect(channelId) {
        ws.pollMeFlow.collect { e -> if (e.channelId == channelId) messages = com.cove.chat.polls.PollLogic.applyMe(messages, e) }
    }
    LaunchedEffect(channelId) {
        ws.pollErrorFlow.collect { e ->
            if (e.channelId != channelId) return@collect
            messages = com.cove.chat.polls.PollLogic.applyError(messages, e)
            toast(when (e.code) {
                "poll_closed" -> "This poll is closed."
                "not_found" -> "That poll no longer exists."
                "forbidden" -> "You can't do that on this poll."
                "poll_unsupported" -> "Polls aren't available in shared chats."
                else -> "That poll isn't valid."
            })
            // A refused vote may leave my shown selection wrong: take the tallies from the server again.
            if (e.messageId.isNotEmpty()) api.getMessages(channelId, pageSize).onSuccess { page ->
                messages = com.cove.chat.polls.PollLogic.mergeHistory(messages, page.items)
            }
        }
    }
    // A live location moved or ended: the bubble reads it from the message's liveState.
    LaunchedEffect(channelId) {
        ws.locationLiveFlow.collect { e ->
            if (e.channelId == channelId) messages = messages.map { m -> if (m.id == e.messageId) m.copy(liveState = com.cove.chat.location.LocationLogic.applyEvent(m.liveState, e)) else m }
        }
    }
    // An SOS or an emergency-contact request line changed (safe, cancelled, someone on their way, a new position).
    LaunchedEffect(channelId) {
        ws.sosUpdateFlow.collect { e -> if (e.channelId == channelId) messages = com.cove.chat.sos.SosLogic.applyUpdate(messages, e) }
    }
    // A poll refused when it was sent (a chat shared with another server, or bad settings).
    LaunchedEffect(channelId) {
        ws.messageErrorFlow.collect { e ->
            if (e.channelId != channelId) return@collect
            when (e.code) {
                "location_invalid" -> { com.cove.chat.location.LiveShareManager.cancelExpected(channelId); toast("That location could not be sent.") }
                "federation_unsupported_type" -> { com.cove.chat.location.LiveShareManager.cancelExpected(channelId); toast("Locations cannot be sent to chats shared with another server.") }
                "account_deleted" -> toast("This account has been deleted.")
                "bot_blocked" -> toast("You blocked this bot. Unblock it to chat with it again.")
                "poll_unsupported" -> toast("Polls aren't available in shared chats.")
                "poll_invalid" -> toast("That poll isn't valid.")
                "slow_mode" -> {
                    slowDeadline = com.cove.chat.data.model.SlowModeLogic.deadlineAfterRefusal(android.os.SystemClock.elapsedRealtime(), e.retryAfterMs)
                    toast(com.cove.chat.data.model.SlowModeLogic.refusalText(e.retryAfterMs))
                }
            }
        }
    }
    LaunchedEffect(channelId) {
        ws.messageDeleteFlow.collect { d ->
            if (d.channelId == channelId) {
                messages = messages.filterNot { it.id == d.messageId }
                // The server dropped the pin together with the message.
                pins = com.cove.chat.data.model.PinLogic.without(pins, d.messageId)
                com.cove.chat.data.local.ClientCache.forgetIndexedMessage(channelId, d.messageId)
            }
        }
    }
}

/** Everything above the messages: the top bar, search filters, the player, shares, reminders and pins. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun androidx.compose.foundation.layout.ColumnScope.ChatHeader(
    channelState: androidx.compose.runtime.MutableState<Channel?>,
    inputState: androidx.compose.runtime.MutableState<String>,
    replyToState: androidx.compose.runtime.MutableState<Message?>,
    editingState: androidx.compose.runtime.MutableState<Message?>,
    selectedIdsState: androidx.compose.runtime.MutableState<Set<String>>,
    pinsState: androidx.compose.runtime.MutableState<List<com.cove.chat.data.model.PinnedMessage>>,
    pinIndexState: androidx.compose.runtime.MutableState<Int>,
    pinsListOpenState: androidx.compose.runtime.MutableState<Boolean>,
    confirmDeleteState: androidx.compose.runtime.MutableState<Boolean>,
    searchingState: androidx.compose.runtime.MutableState<Boolean>,
    filtersState: androidx.compose.runtime.MutableState<com.cove.chat.data.model.SearchFilters>,
    filtersOpenState: androidx.compose.runtime.MutableState<Boolean>,
    showProfileState: androidx.compose.runtime.MutableState<Boolean>,
    showExportState: androidx.compose.runtime.MutableState<Boolean>,
    showFilesDlgState: androidx.compose.runtime.MutableState<Boolean>,
    forwardMsgsState: androidx.compose.runtime.MutableState<List<Message>>,
    muteSheetState: androidx.compose.runtime.MutableState<Boolean>,
    remindersOpenState: androidx.compose.runtime.MutableState<Boolean>,
    botConfirmState: androidx.compose.runtime.MutableState<String?>,
    channelId: String,
    onBack: () -> Unit,
    me: String,
    c: com.cove.chat.ui.theme.CoveExtendedColors,
    context: android.content.Context,
    selecting: Boolean,
    chatMuted: Boolean,
    remindersOn: Boolean,
    reminders: List<com.cove.chat.data.model.Reminder>,
    isDm: Boolean,
    isSaved: Boolean,
    remoteDomain: String?,
    sharedWith: List<String>,
    title: String,
    selectedRows: List<com.cove.chat.data.outbox.FeedItem>,
    selectedMessages: List<Message>,
    myRole: Int,
    canPinHere: Boolean,
    pinText: (com.cove.chat.data.model.PinnedMessage) -> String,
    searchIndex: HistoryIndexView,
    searchResults: List<com.cove.chat.data.model.IndexedMessage>,
    searchPos: Int,
    toast: (String) -> Unit,
    saveMute: (Long?, Boolean) -> Unit,
    setPinned: (Message, Boolean) -> Unit,
    nameOf: (String) -> String,
    closeSearch: () -> Unit,
    stepSearch: (Int) -> Unit,
    jumpTo: (String) -> Unit,
    saveToSaved: (List<Message>) -> Unit
) {
    var channel by channelState
    var input by inputState
    var replyTo by replyToState
    var editing by editingState
    var selectedIds by selectedIdsState
    var pins by pinsState
    var pinIndex by pinIndexState
    var pinsListOpen by pinsListOpenState
    var confirmDelete by confirmDeleteState
    var searching by searchingState
    var filters by filtersState
    var filtersOpen by filtersOpenState
    var showProfile by showProfileState
    var showExport by showExportState
    var showFilesDlg by showFilesDlgState
    var forwardMsgs by forwardMsgsState
    var muteSheet by muteSheetState
    var remindersOpen by remindersOpenState
    var botConfirm by botConfirmState
    // Top bar: the card colour also fills the status-bar inset so it blends into the system bar.
    Column(Modifier.fillMaxWidth().background(c.chatCanvas).statusBarsPadding()) {
        if (selecting) SelectionBar(
            count = selectedRows.size, actions = selectionActions(selectedRows.map { SelectedMessage(it.message.senderId, it.message.type) }, isAdmin = myRole >= 10), me = me,
            onClose = { selectedIds = emptySet() },
            onReply = { replyTo = selectedMessages.first(); editing = null; selectedIds = emptySet() },
            onCopy = {
                (context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager)
                    .setPrimaryClip(android.content.ClipData.newPlainText("message", selectedMessages.joinToString("\n") { bodyOf(it) }))
                selectedIds = emptySet()
                toast("Copied")
            },
            onForward = { forwardMsgs = selectedMessages; selectedIds = emptySet() },
            onSave = if (isSaved) null else ({ val batch = selectedMessages; selectedIds = emptySet(); saveToSaved(batch) }),
            onEdit = { val target = selectedMessages.first(); editing = target; replyTo = null; input = bodyOf(target); selectedIds = emptySet() },
            onDelete = { confirmDelete = true }
        ) else if (searching) ChatSearchTopBar(
            filters = filters, total = searchResults.size, position = searchPos, scanning = searchIndex.scanning,
            onQuery = { filters = filters.copy(query = it) }, onStep = stepSearch, onClose = closeSearch
        ) else ChatTitleBar(
            channelId, channel, title, me, isDm, isSaved, remoteDomain, sharedWith, chatMuted,
            onBack = onBack, onProfile = { showProfile = true }, onSearch = { searching = true },
            onMute = { if (chatMuted) saveMute(null, true) else muteSheet = true },
            onFiles = { showFilesDlg = true }, onExport = { showExport = true }, onBotAction = { botConfirm = it }
        )
        SectionDivider()
    }

    if (searching) {
        ChatSearchFilterRow(filters, onChange = { filters = it }, onOpenFilters = { filtersOpen = true })
        if (filtersOpen) ChatSearchFilterSheet(
            channel, nameOf, { channel?.memberAvatars?.get(it) }, filters, onChange = { filters = it }, onDismiss = { filtersOpen = false }
        )
    }

    // Persistent voice-note player (shown while a voice note is loaded), like the web top player bar
    VoicePlayerBar()

    // While one of my live locations in this chat is being sent: how long is left, and Stop.
    LiveShareBar(channelId)

    if (isSaved && remindersOn && reminders.isNotEmpty()) RemindersBar(reminders.size) { remindersOpen = true }

    // Pinned bar: the current pin and "Pinned 2/5"; a tap jumps to it and moves on to the next older pin.
    PinnedBar(
        pins = pins, index = pinIndex, textOf = pinText, canUnpin = canPinHere,
        onTap = {
            val current = com.cove.chat.data.model.PinLogic.clamp(pinIndex, pins.size)
            pins.getOrNull(current)?.let { jumpTo(it.messageId) }
            pinIndex = com.cove.chat.data.model.PinLogic.nextIndex(current, pins.size)
        },
        onList = { pinsListOpen = true },
        onUnpin = { p -> setPinned(p.message, false) }
    )
    if (pinsListOpen) PinnedListSheet(
        pins = pins, textOf = pinText, senderOf = { nameOf(it.message.senderId) }, canUnpin = canPinHere,
        avatarOf = { channel?.memberAvatars?.get(it.message.senderId) },
        timeOf = { p -> p.message.localDate().let { if (it == null || it == LocalDate.now()) p.message.timeLabel() else com.cove.chat.ui.components.t(dayLabel(it)) } },
        onJump = { p -> pinsListOpen = false; jumpTo(p.messageId) },
        onUnpin = { p -> setPinned(p.message, false) },
        onDismiss = { pinsListOpen = false }
    )
}

/** The message list, newest at the bottom. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ChatFeed(
    channelState: androidx.compose.runtime.MutableState<Channel?>,
    messagesState: androidx.compose.runtime.MutableState<List<Message>>,
    replyToState: androidx.compose.runtime.MutableState<Message?>,
    editingState: androidx.compose.runtime.MutableState<Message?>,
    selectedIdsState: androidx.compose.runtime.MutableState<Set<String>>,
    reactTargetState: androidx.compose.runtime.MutableState<Message?>,
    whoTargetState: androidx.compose.runtime.MutableState<Pair<String, com.cove.chat.data.model.Reaction>?>,
    highlightIdState: androidx.compose.runtime.MutableState<String?>,
    inviteDialogState: androidx.compose.runtime.MutableState<String?>,
    arrivalState: androidx.compose.runtime.MutableState<String?>,
    unreadAnchorState: androidx.compose.runtime.MutableState<SeenLogic.Anchor?>,
    historyFreshState: androidx.compose.runtime.MutableState<Boolean>,
    seenOpenIdState: androidx.compose.runtime.MutableState<String?>,
    filtersState: androidx.compose.runtime.MutableState<com.cove.chat.data.model.SearchFilters>,
    forwardMsgsState: androidx.compose.runtime.MutableState<List<Message>>,
    profileMentionState: androidx.compose.runtime.MutableState<MentionMember?>,
    profileLookupState: androidx.compose.runtime.MutableState<com.cove.chat.bots.ProfileRef?>,
    botProfileIdState: androidx.compose.runtime.MutableState<String?>,
    botLocationRequestState: androidx.compose.runtime.MutableState<String?>,
    botContactRequestState: androidx.compose.runtime.MutableState<String?>,
    pollVotesForState: androidx.compose.runtime.MutableState<String?>,
    remindForState: androidx.compose.runtime.MutableState<Pair<com.cove.chat.data.model.ReminderTarget, String>?>,
    pollCloseForState: androidx.compose.runtime.MutableState<String?>,
    botPendingState: androidx.compose.runtime.MutableState<String?>,
    botDoneState: androidx.compose.runtime.MutableState<String?>,
    channelId: String,
    onOpenChat: (String, String) -> Unit,
    me: String,
    scope: kotlinx.coroutines.CoroutineScope,
    context: android.content.Context,
    listState: androidx.compose.foundation.lazy.LazyListState,
    rootView: android.view.View,
    keyVersion: Int,
    selecting: Boolean,
    albums: AlbumState,
    reducedMotion: Boolean,
    mentionMembers: List<MentionMember>,
    strongMentionNames: Set<String>,
    isDm: Boolean,
    isSaved: Boolean,
    remoteDomain: String?,
    sharedWith: List<String>,
    title: String,
    shown: List<com.cove.chat.data.outbox.FeedItem>,
    myRole: Int,
    pinEvents: Map<String, List<com.cove.chat.data.model.PinnedMessage>>,
    searchHitId: String?,
    firstUnread: SeenLogic.FirstUnread?,
    seenInfo: Map<String, SeenLogic.Info>,
    toast: (String) -> Unit,
    reactTo: (Message, String) -> Unit,
    messageCardPerson: (String, String) -> Unit,
    setPollVotes: (Message, List<Int>) -> Unit,
    votePoll: (Message, Int) -> Unit,
    interact: suspend (com.cove.chat.bots.InteractionRequest, String, String?) -> Boolean,
    nameOf: (String) -> String,
    jumpTo: (String) -> Unit,
    goToReminded: (com.cove.chat.data.model.ReminderTarget) -> Unit
) {
    var channel by channelState
    var messages by messagesState
    var replyTo by replyToState
    var editing by editingState
    var selectedIds by selectedIdsState
    var reactTarget by reactTargetState
    var whoTarget by whoTargetState
    var highlightId by highlightIdState
    var inviteDialog by inviteDialogState
    var arrival by arrivalState
    var unreadAnchor by unreadAnchorState
    var historyFresh by historyFreshState
    var seenOpenId by seenOpenIdState
    var filters by filtersState
    var forwardMsgs by forwardMsgsState
    var profileMention by profileMentionState
    var profileLookup by profileLookupState
    var botProfileId by botProfileIdState
    var botLocationRequest by botLocationRequestState
    var botContactRequest by botContactRequestState
    var pollVotesFor by pollVotesForState
    var remindFor by remindForState
    var pollCloseFor by pollCloseForState
    var botPending by botPendingState
    var botDone by botDoneState
    val rtlLayout = androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl
    LazyColumn(
        state = listState,
        reverseLayout = true,
        modifier = Modifier.fillMaxSize()
    ) {
        items(shown.size, key = { shown[it].key }) { i ->
            val item = shown[i]
            val m = item.shownMessage()
            val older = shown.getOrNull(i + 1)?.message
            val newDay = older == null || older.localDate() != m.localDate()
            val bubblesOn = com.cove.chat.ui.components.MessageLayoutSettings.bubbles
            val sameBlock = older != null && !newDay && older.senderId == m.senderId &&
                ((parseInstant(m.sentAt)?.epochSecond ?: 0) - (parseInstant(older.sentAt)?.epochSecond ?: 0)) < 300 &&
                // In bubbles a reply starts a new block, like the web feed.
                !(bubblesOn && m.replyToId != null)
            val newer = shown.getOrNull(i - 1)?.message
            val isLastOfBlock = newer == null || !(
                newer.senderId == m.senderId && newer.localDate() == m.localDate() && newer.replyToId == null && firstUnread?.id != newer.id &&
                    ((parseInstant(newer.sentAt)?.epochSecond ?: 0) - (parseInstant(m.sentAt)?.epochSecond ?: 0)) < 300
                )
            Column(
                Modifier
                    .animateItem(
                        fadeInSpec = null,
                        placementSpec = if (arrival != null) com.cove.chat.ui.theme.Motion.move(reducedMotion, if (albums.flights.isEmpty()) com.cove.chat.ui.theme.Motion.MEDIUM else com.cove.chat.ui.theme.Motion.FLY) else null,
                        fadeOutSpec = null
                    )
                    // From its own bottom corner: the end side for your bubbles, the start side for the rest.
                    .enterFrom(
                        active = arrival in item, dy = 44.dp, from = 0.96f,
                        origin = androidx.compose.ui.graphics.TransformOrigin(if ((m.senderId == me && bubblesOn) != rtlLayout) 1f else 0f, 1f)
                    )
                    .fillMaxWidth()
            ) {
                if (newDay) m.localDate()?.let { DaySeparator(dayLabel(it).let { s -> if (s == "Today" || s == "Yesterday") s else com.cove.chat.ui.components.ltr(s) }) }
                val startsUnread = firstUnread?.id in item
                if (startsUnread) unreadAnchor?.let { UnreadDivider(it.count) }
                val album = albums.album(item, albumWidth(), { rootView.originOnScreen() }, scope, context, channelId)
                androidx.compose.runtime.CompositionLocalProvider(
                    com.cove.chat.ui.components.LocalLinkHold provides { link ->
                        if (!item.pending) {
                            if (selecting) selectedIds = toggleSelected(selectedIds, m.id)
                            else { heldLink = m.id to link; reactTarget = item.message }
                        }
                    }
                ) { MessageRow(
                    m = m,
                    album = album,
                    sending = item.batch != null,
                    author = nameOf(m.senderId),
                    isBot = channel?.memberBots?.get(m.senderId) == true,
                    botParent = channel?.memberBotParents?.get(m.senderId),
                    botVerified = channel?.memberVerified?.get(m.senderId) == true,
                    remoteDomain = if (m.senderId != me) channel?.remoteDomainOf(m.senderId) else null,
                    deliveryDomain = if (m.senderId == me) sharedWith.takeIf { it.isNotEmpty() }?.joinToString(", ") else null,
                    botPendingId = botPending,
                    botDoneId = botDone,
                    onBotPress = { customId ->
                        scope.launch {
                            interact(
                                com.cove.chat.bots.InteractionRequest(type = "button", botId = m.senderId, messageId = m.id, customId = customId),
                                nameOf(m.senderId), customId
                            )
                        }
                    },
                    avatarId = channel?.memberAvatars?.get(m.senderId),
                    showHeader = !sameBlock || startsUnread,
                    bubbles = bubblesOn, isDm = isDm || isSaved, last = isLastOfBlock,
                    seen = seenInfo[item.parts.maxByOrNull { it.sentAt }?.id ?: m.id],
                    onOpenSeen = { seenOpenId = item.parts.maxByOrNull { it.sentAt }?.id ?: m.id },
                    selected = m.id in selectedIds,
                    selecting = selecting && !item.pending,
                    highlighted = highlightId in item || searchHitId in item,
                    quoted = m.replyToId?.let { rid -> messages.firstOrNull { it.id == rid } },
                    quotedAuthor = m.replyToId?.let { rid -> messages.firstOrNull { it.id == rid }?.let { nameOf(it.senderId) } },
                    keyVersion = keyVersion,
                    onQuoteClick = { m.replyToId?.let { jumpTo(it) } },
                    document = channel?.isSystemChat == true,
                    mentionsMe = item.parts.any { MentionLogic.mentionsMe(it, me) },
                    strongMentions = strongMentionNames,
                    highlightTerm = if (searchHitId == m.id) filters.query.trim() else "",
                    onOpenChat = onOpenChat,
                    onInvite = { inviteDialog = it },
                    onMention = { u ->
                        val member = mentionMembers.firstOrNull { it.username.equals(u, ignoreCase = true) }
                        if (member != null && !member.isBot) profileMention = member
                        else com.cove.chat.bots.BotDiscoveryLogic.refOf(u)?.let { profileLookup = it }
                    },
                    onOpenSender = {
                        if (channel?.memberBots?.get(m.senderId) == true) botProfileId = m.senderId
                        else profileMention = MentionMember(m.senderId, nameOf(m.senderId), channel?.memberAvatars?.get(m.senderId))
                    },
                    // A tap only matters once selecting; starting a selection is a long press, like Telegram.
                    onTap = { if (selecting && !item.pending) selectedIds = toggleSelected(selectedIds, m.id) },
                    onLongPress = { if (!item.pending) { if (selecting) selectedIds = toggleSelected(selectedIds, m.id) else { heldLink = null; reactTarget = item.message } } },
                    onToggleReaction = { emoji -> reactTo(m, emoji) },
                    onShowWho = { r -> whoTarget = m.id to r },
                    me = me,
                    myRole = myRole,
                    onPollVote = { index -> if (selecting) selectedIds = toggleSelected(selectedIds, m.id) else votePoll(m, index) },
                    onPollRetract = { setPollVotes(m, emptyList()) },
                    onPollClose = { pollCloseFor = m.id },
                    onPollVotes = { pollVotesFor = m.id },
                    onBotRequest = { kind, bot -> if (kind == "contact") botContactRequest = bot else botLocationRequest = bot },
                    onContactMessage = { id, name -> messageCardPerson(id, name) },
                    sosNames = channel?.memberNames.orEmpty(),
                    sosPartner = channel?.members?.firstOrNull { it != me }?.let { channel?.memberNames?.get(it) }.orEmpty(),
                    onContactProfile = { id, name, avatar -> profileMention = MentionMember(id, name, avatar) },
                    onReply = { if (!item.pending) { replyTo = item.message; editing = null; selectedIds = emptySet() } },
                    onReminderGoTo = goToReminded,
                    onReminderSnooze = { remindFor = it to "Snooze" },
                    onForward = { if (!item.pending) { if (isForwardable(m.type)) forwardMsgs = item.parts else toast("This message cannot be forwarded.") } }
                ) }
                // "X pinned a message" lines come from the pin list, drawn under the message they follow.
                item.parts.forEach { part -> pinEvents[part.id]?.forEach { p -> PinEventLine(nameOf(p.pinnedBy)) { jumpTo(p.messageId) } } }
            }
        }
        item(key = welcomeKey(shown.isEmpty())) {
            // An empty chat shows the start block once its first page has loaded, centred in the feed like the web.
            if (shown.isEmpty()) {
                if (historyFresh) Box(Modifier.fillParentMaxSize(), contentAlignment = Alignment.Center) {
                    if (isSaved) SavedEmptyState() else WelcomeHeader(title, isDm)
                }
            } else if (isSaved) SavedEmptyState() else WelcomeHeader(title, isDm)
        }
    }
}

/** The buttons over the list: first unread, latest and next mention. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun androidx.compose.foundation.layout.BoxScope.ChatJumpButtons(
    newCountState: androidx.compose.runtime.MutableState<Int>,
    unreadAnchorState: androidx.compose.runtime.MutableState<SeenLogic.Anchor?>,
    mentionCountState: androidx.compose.runtime.MutableState<Int>,
    c: com.cove.chat.ui.theme.CoveExtendedColors,
    scope: kotlinx.coroutines.CoroutineScope,
    listState: androidx.compose.foundation.lazy.LazyListState,
    reducedMotion: Boolean,
    mentionCycler: MentionCycler,
    unreadPill: Int,
    showJump: Boolean,
    jumpThen: (String, (Boolean) -> Unit) -> Unit,
    scrollToDivider: suspend (Boolean) -> Unit
) {
    var newCount by newCountState
    var unreadAnchor by unreadAnchorState
    var mentionCount by mentionCountState
    val popIn = androidx.compose.animation.fadeIn(com.cove.chat.ui.theme.Motion.move(reducedMotion, com.cove.chat.ui.theme.Motion.FAST)) +
        androidx.compose.animation.scaleIn(com.cove.chat.ui.theme.Motion.move(reducedMotion, com.cove.chat.ui.theme.Motion.FAST), initialScale = 0.92f)
    val popOut = androidx.compose.animation.fadeOut(com.cove.chat.ui.theme.Motion.move(reducedMotion, com.cove.chat.ui.theme.Motion.QUICK)) +
        androidx.compose.animation.scaleOut(com.cove.chat.ui.theme.Motion.move(reducedMotion, com.cove.chat.ui.theme.Motion.QUICK), targetScale = 0.92f)
    val newBump = com.cove.chat.ui.components.rememberBump(newCount)
    // Jump to the first unread message while its divider is outside the view.
    androidx.compose.animation.AnimatedVisibility(
        visible = unreadPill != 0,
        modifier = Modifier.align(Alignment.TopCenter).padding(top = 10.dp),
        enter = popIn,
        exit = popOut
    ) {
        UnreadPill(unreadAnchor?.count ?: 0, above = unreadPill == 1, onClick = { scope.launch { scrollToDivider(true) } })
    }

    androidx.compose.animation.AnimatedVisibility(
        visible = showJump,
        modifier = Modifier.align(Alignment.BottomEnd).padding(12.dp),
        enter = popIn,
        exit = popOut
    ) {
        Box(contentAlignment = Alignment.TopEnd) {
            Box(
                Modifier.padding(top = 6.dp).size(44.dp).clip(CircleShape).background(c.card).border(1.dp, c.border, CircleShape)
                    .clickable { scope.launch { listState.animateScrollToItem(0); newCount = 0 } },
                contentAlignment = Alignment.Center
            ) { Icon(CoveStyledIcons.ChevronDown, "Scroll to latest", tint = c.textPrimary, modifier = Modifier.size(26.dp)) }
            if (newCount > 0) com.cove.chat.ui.components.CoveBadge(newCount, newBump)
        }
    }
    // Jump to the next unread mention (oldest first); the button shows how many are left and goes away at 0.
    androidx.compose.animation.AnimatedVisibility(
        visible = mentionCount > 0,
        modifier = Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = if (showJump) 72.dp else 12.dp),
        enter = popIn,
        exit = popOut
    ) {
        val next = com.cove.chat.ui.components.t("Next mention")
        Box(contentAlignment = Alignment.TopEnd) {
            Box(
                Modifier.padding(top = 6.dp).size(44.dp).clip(CircleShape).background(c.card).border(1.5.dp, MENTION_ROW_COLOR, CircleShape)
                    .semantics { contentDescription = next; role = androidx.compose.ui.semantics.Role.Button }
                    .clickable {
                        mentionCycler.next()?.let { id ->
                            jumpThen(id) { _ -> mentionCycler.reached(id); mentionCount = mentionCycler.count }
                        }
                    },
                contentAlignment = Alignment.Center
            ) { Icon(CoveStyledIcons.AtSign, null, tint = MENTION_ROW_COLOR, modifier = Modifier.size(24.dp)) }
            if (mentionCount > 0) com.cove.chat.ui.components.CoveBadge(mentionCount)
        }
    }
}

/** The long-press sheet, who saw or reacted, and the search results over the list. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun androidx.compose.foundation.layout.BoxScope.ChatListOverlays(
    channelState: androidx.compose.runtime.MutableState<Channel?>,
    messagesState: androidx.compose.runtime.MutableState<List<Message>>,
    inputState: androidx.compose.runtime.MutableState<String>,
    replyToState: androidx.compose.runtime.MutableState<Message?>,
    editingState: androidx.compose.runtime.MutableState<Message?>,
    selectedIdsState: androidx.compose.runtime.MutableState<Set<String>>,
    reactTargetState: androidx.compose.runtime.MutableState<Message?>,
    whoTargetState: androidx.compose.runtime.MutableState<Pair<String, com.cove.chat.data.model.Reaction>?>,
    pinsState: androidx.compose.runtime.MutableState<List<com.cove.chat.data.model.PinnedMessage>>,
    reportTargetState: androidx.compose.runtime.MutableState<Message?>,
    confirmDeleteState: androidx.compose.runtime.MutableState<Boolean>,
    deleteFromSheetState: androidx.compose.runtime.MutableState<Boolean>,
    seenOpenIdState: androidx.compose.runtime.MutableState<String?>,
    filtersState: androidx.compose.runtime.MutableState<com.cove.chat.data.model.SearchFilters>,
    searchRunState: androidx.compose.runtime.MutableState<Int>,
    forwardMsgsState: androidx.compose.runtime.MutableState<List<Message>>,
    remindForState: androidx.compose.runtime.MutableState<Pair<com.cove.chat.data.model.ReminderTarget, String>?>,
    channelId: String,
    me: String,
    context: android.content.Context,
    remindersOn: Boolean,
    isSaved: Boolean,
    myRole: Int,
    canPinHere: Boolean,
    searchPanelOpen: Boolean,
    searchIndex: HistoryIndexView,
    searchResults: List<com.cove.chat.data.model.IndexedMessage>,
    searchHitId: String?,
    seenInfo: Map<String, SeenLogic.Info>,
    toast: (String) -> Unit,
    reactTo: (Message, String) -> Unit,
    setPinned: (Message, Boolean) -> Unit,
    nameOf: (String) -> String,
    showHit: (Int) -> Unit,
    saveToSaved: (List<Message>) -> Unit
) {
    var channel by channelState
    var messages by messagesState
    var input by inputState
    var replyTo by replyToState
    var editing by editingState
    var selectedIds by selectedIdsState
    var reactTarget by reactTargetState
    var whoTarget by whoTargetState
    var pins by pinsState
    var reportTarget by reportTargetState
    var confirmDelete by confirmDeleteState
    var deleteFromSheet by deleteFromSheetState
    var seenOpenId by seenOpenIdState
    var filters by filtersState
    var searchRun by searchRunState
    var forwardMsgs by forwardMsgsState
    var remindFor by remindForState
    var selectFrom by remember(channelId) { mutableStateOf<String?>(null) }
    selectFrom?.let { SelectTextDialog(it) { selectFrom = null } }
    reactTarget?.let { t ->
        // Long-press sheet: quick reactions on top, then every action that fits this one message.
        val live = messages.firstOrNull { it.id == t.id } ?: t
        val acts = selectionActions(listOf(SelectedMessage(t.senderId, t.type)), isAdmin = myRole >= 10)
        val icons = CoveStyledIcons
        val sheetActions = buildList {
            add(MessageSheetAction(CoveStyledIcons.Reply, "Reply") { replyTo = t; editing = null; selectedIds = emptySet() })
            if (acts.canForward) add(MessageSheetAction(CoveStyledIcons.Forward, "Forward") { forwardMsgs = com.cove.chat.data.model.partsOf(messages, t) })
            if (acts.canCopy) add(MessageSheetAction(icons.Copy, "Copy") {
                (context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager)
                    .setPrimaryClip(android.content.ClipData.newPlainText("message", bodyOf(t)))
                toast("Copied")
            })
            val caption = if (t.type != "file") null else
                com.cove.chat.data.model.partsOf(messages, t).firstNotNullOfOrNull { it.fileMeta()?.caption?.takeIf(String::isNotBlank) }
            if (caption != null) add(MessageSheetAction(icons.Copy, "Copy") {
                (context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager)
                    .setPrimaryClip(android.content.ClipData.newPlainText("message", caption))
                toast("Copied")
            })
            val link = heldLink?.takeIf { it.first == t.id }?.second
            if (link != null) add(MessageSheetAction(icons.Link, "Copy link") {
                (context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager)
                    .setPrimaryClip(android.content.ClipData.newPlainText("link", link))
                toast("Copied")
            })
            val partOf = when (t.type) {
                "text" -> bodyOf(t)
                "voice" -> com.cove.chat.speech.Speech.controller.items[t.id]?.takeIf { it.shown }?.text
                else -> caption
            }
            if (!partOf.isNullOrBlank()) add(MessageSheetAction(icons.Type, "Select text") { selectFrom = partOf })
            if (remindersOn && t.type != "reminder") add(MessageSheetAction(icons.Clock, "Remind me") {
                remindFor = com.cove.chat.data.model.ReminderTarget(channelId, t.id) to "Remind me"
            })
            if (canPinHere) {
                val pinned = pins.any { it.messageId == t.id }
                add(MessageSheetAction(if (pinned) PinIcons.Off else PinIcons.Pin, if (pinned) "Unpin" else "Pin") { setPinned(t, !pinned) })
            }
            if (!isSaved && acts.canSave) add(MessageSheetAction(icons.Bookmark, "Save") { saveToSaved(com.cove.chat.data.model.partsOf(messages, t)) })
            if (acts.canEdit(me)) add(MessageSheetAction(icons.Edit, "Edit") { editing = t; replyTo = null; input = bodyOf(t); selectedIds = emptySet() })
            add(MessageSheetAction(icons.CheckCircle, "Select") { selectedIds = toggleSelected(selectedIds, t.id) })
            if (acts.canDelete(me)) add(MessageSheetAction(icons.Trash, "Delete", destructive = true) { deleteFromSheet = true; selectedIds = setOf(t.id); confirmDelete = true })
            if (com.cove.chat.data.model.ReportLogic.canReportMessage(t, me, channel)) add(MessageSheetAction(icons.Flag, "Report", destructive = true) { reportTarget = t })
        }
        MessageActionSheet(
            current = live.reactions,
            actions = sheetActions,
            seenRow = seenSheetRow(
                seenInfo[t.id], channel?.isDirectMessage == true, nameOf, { channel?.memberAvatars?.get(it) }, { seenOpenId = t.id },
                time = ::seenTime, date = { com.cove.chat.ui.components.ltr(dayLabel(it)) }
            ),
            onReact = { e -> reactTarget = null; reactTo(t, e) },
            onDismiss = { reactTarget = null }
        )
    }
    seenOpenId?.let { id ->
        val info = seenInfo[id]
        if (info == null || info.seenBy.isEmpty()) seenOpenId = null
        else SeenReadersDialog(info, nameOf, { channel?.memberAvatars?.get(it) }) { seenOpenId = null }
    }
    whoTarget?.let { (mid, r) ->
        // Read the live chip, so the list follows reactions that arrive while it is open.
        val live = messages.firstOrNull { it.id == mid }?.reactions?.firstOrNull { it.emoji == r.emoji }
        if (live == null) whoTarget = null
        else ReactionWhoDialog(live, nameOf) { whoTarget = null }
    }
    if (searchPanelOpen) {
        ChatSearchResultList(
            results = searchResults, currentId = searchHitId, filters = filters, scanning = searchIndex.scanning,
            complete = searchIndex.complete, failed = searchIndex.failed,
            nameOf = nameOf, avatarOf = { channel?.memberAvatars?.get(it) },
            onPick = showHit,
            onScanOlder = { searchRun++ },
            modifier = Modifier.fillMaxSize()
        )
    }
}

/** Everything under the messages: suggestions, strips and the message box or what stands in for it. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun androidx.compose.foundation.layout.ColumnScope.ChatComposer(
    channelState: androidx.compose.runtime.MutableState<Channel?>,
    inputState: androidx.compose.runtime.MutableState<String>,
    replyToState: androidx.compose.runtime.MutableState<Message?>,
    editingState: androidx.compose.runtime.MutableState<Message?>,
    composerFocusedState: androidx.compose.runtime.MutableState<Boolean>,
    locationPickerOpenState: androidx.compose.runtime.MutableState<Boolean>,
    botLocationRequestState: androidx.compose.runtime.MutableState<String?>,
    contactPickerOpenState: androidx.compose.runtime.MutableState<Boolean>,
    botContactRequestState: androidx.compose.runtime.MutableState<String?>,
    pollCreateOpenState: androidx.compose.runtime.MutableState<Boolean>,
    scheduleOpenState: androidx.compose.runtime.MutableState<Boolean>,
    scheduledListOpenState: androidx.compose.runtime.MutableState<Boolean>,
    botsSupportedState: androidx.compose.runtime.MutableState<Boolean>,
    commandsState: androidx.compose.runtime.MutableState<List<com.cove.chat.bots.ChannelCommand>>,
    keyboardChoiceState: androidx.compose.runtime.MutableState<Pair<String, com.cove.chat.bots.BotLogic.KeyboardMode>?>,
    botPendingState: androidx.compose.runtime.MutableState<String?>,
    uploadingState: androidx.compose.runtime.MutableState<Boolean>,
    pendingUploadState: androidx.compose.runtime.MutableState<UploadUi?>,
    recordingState: androidx.compose.runtime.MutableState<Boolean>,
    elapsedState: androidx.compose.runtime.MutableState<Int>,
    pendingVoiceState: androidx.compose.runtime.MutableState<VoiceRecorder.Result?>,
    showVideoRecorderState: androidx.compose.runtime.MutableState<Boolean>,
    me: String,
    scope: kotlinx.coroutines.CoroutineScope,
    context: android.content.Context,
    composerPreview: ComposerPreview,
    mentionMembers: List<MentionMember>,
    locationOn: Boolean,
    contactsOn: Boolean,
    scheduledHere: List<com.cove.chat.data.model.ScheduledItem>,
    activeKeyboard: com.cove.chat.bots.BotKeyboard?,
    keyboardSig: String?,
    keyboardMode: com.cove.chat.bots.BotLogic.KeyboardMode?,
    keyboardView: com.cove.chat.bots.BotLogic.KeyboardView,
    isDm: Boolean,
    isSaved: Boolean,
    typingText: String,
    restriction: ComposerRestriction?,
    onRestrictionAction: (ComposerRestriction, () -> Unit) -> Unit,
    sharedWith: List<String>,
    title: String,
    myRole: Int,
    slowRemaining: Int,
    pickers: FilePickers,
    recorder: VoiceRecorder,
    micPermission: androidx.activity.result.ActivityResultLauncher<String>,
    toast: (String) -> Unit,
    interact: suspend (com.cove.chat.bots.InteractionRequest, String, String?) -> Boolean,
    nameOf: (String) -> String,
    jumpTo: (String) -> Unit,
    finishRecording: () -> Unit,
    stopForPreview: () -> Unit,
    sendPending: (VoiceRecorder.Result) -> Unit,
    sendSticker: (String, com.cove.chat.data.model.PackItem) -> Unit,
    sendGifMessage: (com.cove.chat.data.model.GifResult) -> Unit,
    send: () -> Unit
) {
    var channel by channelState
    var input by inputState
    var replyTo by replyToState
    var editing by editingState
    var composerFocused by composerFocusedState
    var locationPickerOpen by locationPickerOpenState
    var botLocationRequest by botLocationRequestState
    var contactPickerOpen by contactPickerOpenState
    var botContactRequest by botContactRequestState
    var pollCreateOpen by pollCreateOpenState
    var scheduleOpen by scheduleOpenState
    var scheduledListOpen by scheduledListOpenState
    var botsSupported by botsSupportedState
    var commands by commandsState
    var keyboardChoice by keyboardChoiceState
    var botPending by botPendingState
    var uploading by uploadingState
    var pendingUpload by pendingUploadState
    var recording by recordingState
    var elapsed by elapsedState
    var pendingVoice by pendingVoiceState
    var showVideoRecorder by showVideoRecorderState
    // @mention suggestions: tapping one inserts it (the web popup needed Enter).
    val mentionQuery = detectMention(input)
    if (mentionQuery != null) {
        MentionSuggestions(
            query = mentionQuery,
            members = filterMentionMembers(mentionMembers, me, mentionQuery),
            special = if (MentionLogic.canMentionAll(channel)) filterSpecialMentions(mentionQuery) else emptyList(),
            onPick = { input = applyMention(input, it.username) },
            onPickSpecial = { input = applyMention(input, it) }
        )
    }

    // `:name` suggestions for custom emoji; the list is empty on servers without them.
    val shortcode = if (mentionQuery == null) com.cove.chat.emoji.Shortcode.query(input) else null
    if (shortcode != null) {
        com.cove.chat.emoji.EmojiEngine.epoch // read again when the set changes
        val matches = com.cove.chat.emoji.Shortcode.filter(com.cove.chat.emoji.EmojiEngine.customItems(), shortcode)
        if (matches.isNotEmpty()) ShortcodeSuggestions(shortcode, matches, onPick = { input = com.cove.chat.emoji.Shortcode.apply(input, it) })
    }

    // Slash-command suggestions: tapping one inserts it.
    val slashTyped = if (botsSupported && mentionQuery == null) com.cove.chat.bots.BotLogic.slashQuery(input) else null
    // The bot's Menu button lists every command. The text it was opened on is kept: typing anything closes it.
    val peerBot = channel?.takeIf { it.isDirectMessage }?.let { ch -> ch.members.firstOrNull { it != me && ch.memberBots[it] == true } }
    val hasMenu = botsSupported && peerBot != null && commands.isNotEmpty() && editing == null && restriction == null && !recording && pendingVoice == null && !keyboardView.showMenu
    var menuFor by remember(channel?.id) { mutableStateOf<String?>(null) }
    val menuOpen = hasMenu && menuFor == input
    val slashMatches = if (menuOpen) commands else slashTyped?.let { com.cove.chat.bots.BotLogic.filterCommands(commands, it, AppLanguage.code) }.orEmpty()
    androidx.activity.compose.BackHandler(enabled = menuOpen) { menuFor = null }
    if (slashMatches.isNotEmpty()) {
        SlashSuggestions(slashMatches, avatars = channel?.memberAvatars.orEmpty(), onPick = { cmd ->
            menuFor = null
            // Picked from the Menu, a command that takes nothing is sent at once.
            if (menuOpen && cmd.options.isEmpty()) scope.launch {
                interact(com.cove.chat.bots.InteractionRequest(type = "command", botId = cmd.botId, command = cmd.name), cmd.botUsername, null)
            } else input = com.cove.chat.bots.BotLogic.commandInsertText(cmd, commands, AppLanguage.code)
        })
    }
    // A persistent action menu the user closed comes back from this strip.
    if (keyboardView.showToggle && activeKeyboard != null) {
        ActionMenuToggle(activeKeyboard.botUsername, onShow = { keyboardChoice = keyboardSig?.let { it to com.cove.chat.bots.BotLogic.KeyboardMode.Menu } })
    }

    if (typingText.isNotEmpty()) TypingIndicatorRow(typingText)
    LinkPreviewChip(composerPreview.state, onDismiss = { composerPreview.dismiss() })
    if (com.cove.chat.data.model.SlowModeLogic.isOn(channel) && channel?.isSystemChat != true) SlowModeHint(channel?.slowModeSeconds ?: 0, slowRemaining, exempt = com.cove.chat.data.model.SlowModeLogic.isExempt(myRole))
    pendingUpload?.let { u ->
        Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), contentAlignment = Alignment.Center) {
            if (u.isImage) ImageUploadCard(u, onClose = { pendingUpload = null }) else FileUploadPill(u)
        }
    }

    if (restriction?.isAction == true) {
        var busy by remember(restriction) { mutableStateOf(false) }
        ComposerAction(restriction, busy, onClick = { busy = true; onRestrictionAction(restriction) { busy = false } })
    } else if (restriction != null) {
        ComposerNotice(restriction)
    } else if (keyboardView.showMenu && activeKeyboard != null) {
        // The bot's action menu REPLACES the composer's input area until the user switches back to typing.
        androidx.compose.runtime.CompositionLocalProvider(LocalBotRequest provides { b -> if (b.request == "contact") botContactRequest = activeKeyboard.botUsername else if (b.request == "location") botLocationRequest = activeKeyboard.botUsername }) {
        ActionMenu(
            keyboard = activeKeyboard,
            pendingId = botPending,
            onTyping = { keyboardChoice = keyboardSig?.let { it to com.cove.chat.bots.BotLogic.KeyboardMode.Typing } },
            onPress = { id ->
                scope.launch {
                    val ok = interact(com.cove.chat.bots.InteractionRequest(type = "keyboard", botId = activeKeyboard.botId, customId = id), activeKeyboard.botUsername, id)
                    if (ok) com.cove.chat.bots.BotLogic.modeAfterPress(activeKeyboard, keyboardMode)?.let { m -> keyboardChoice = keyboardSig?.let { it to m } }
                }
            }
        )
        }
    } else ChatInputBar(
        // Sticker packs cannot be shared with someone on another server; null hides the Stickers tab.
        onSendSticker = if (sharedWith.isEmpty()) ({ p, i -> sendSticker(p, i) }) else null,
        onSendGif = { g -> sendGifMessage(g) },
        input = input,
        onInputChange = { input = it },
        targetLabel = if (isDm) "@$title" else "#$title",
        placeholder = if (isSaved) "Message…" else if (isDm) "Message @$title" else "Message #$title",
        context = (replyTo ?: editing)?.let { InputContext(editing != null, nameOf(it.senderId), quoteOf(it), it.id) },
        onCancelContext = { replyTo = null; if (editing != null) { editing = null; input = "" } },
        onJumpToContext = { (replyTo ?: editing)?.let { jumpTo(it.id) } },
        uploading = uploading,
        recording = recording,
        elapsedSeconds = elapsed,
        onSend = { send() },
        onPickMedia = pickers.media,
        onPickAudio = pickers.audio,
        onPickFile = pickers.file,
        onStartRecording = {
            if (androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                micPermission.launch(android.Manifest.permission.RECORD_AUDIO)
            } else if (!uploading && recorder.start()) recording = true else toast("Couldn't start the microphone.")
        },
        onCancelRecording = { recording = false; recorder.cancel() },
        onFinishRecording = { finishRecording() },
        onStopRecording = { stopForPreview() },
        liveLevels = recorder.liveLevels,
        pendingVoice = pendingVoice,
        onSendPendingVoice = { sendPending(it) },
        onDiscardPendingVoice = { pendingVoice?.file?.delete(); pendingVoice = null },
        onVideo = { if (!uploading) showVideoRecorder = true },
        // A poll's votes are not relayed to another server, so polls are not offered in a shared chat.
        onPoll = if (sharedWith.isEmpty()) ({ pollCreateOpen = true }) else null,
        // A location stays on this server like a poll, so it is not offered in a shared chat or on a server that does not know it.
        onLocation = if (locationOn && sharedWith.isEmpty()) ({ locationPickerOpen = true }) else null,
        onContact = if (contactsOn && sharedWith.isEmpty()) ({ contactPickerOpen = true }) else null,
        // Only plain text can be scheduled, never an edit, and not in a chat shared with another server.
        onSchedule = if (com.cove.chat.data.model.ScheduledLogic.available(channel, editing != null, input.isNotBlank())) ({ scheduleOpen = true }) else null,
        scheduledCount = scheduledHere.size,
        onOpenScheduled = { scheduledListOpen = true },
        slowModeWaitSeconds = slowRemaining,
        commandMenuOpen = if (hasMenu) menuOpen else null,
        onToggleCommandMenu = { menuFor = if (menuOpen) null else input },
        onFocusChange = { composerFocused = it }
    )
}

/** The chat's dialogs, sheets and profile screens. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ChatDialogs(
    channelState: androidx.compose.runtime.MutableState<Channel?>,
    messagesState: androidx.compose.runtime.MutableState<List<Message>>,
    hasMoreState: androidx.compose.runtime.MutableState<Boolean>,
    olderCursorState: androidx.compose.runtime.MutableState<String?>,
    replyToState: androidx.compose.runtime.MutableState<Message?>,
    selectedIdsState: androidx.compose.runtime.MutableState<Set<String>>,
    reportTargetState: androidx.compose.runtime.MutableState<Message?>,
    confirmDeleteState: androidx.compose.runtime.MutableState<Boolean>,
    deleteFromSheetState: androidx.compose.runtime.MutableState<Boolean>,
    inviteDialogState: androidx.compose.runtime.MutableState<String?>,
    arrivalState: androidx.compose.runtime.MutableState<String?>,
    searchingState: androidx.compose.runtime.MutableState<Boolean>,
    pendingJumpState: androidx.compose.runtime.MutableState<String?>,
    showMembersState: androidx.compose.runtime.MutableState<Boolean>,
    showProfileState: androidx.compose.runtime.MutableState<Boolean>,
    showExportState: androidx.compose.runtime.MutableState<Boolean>,
    showFilesDlgState: androidx.compose.runtime.MutableState<Boolean>,
    forwardMsgsState: androidx.compose.runtime.MutableState<List<Message>>,
    showSettingsState: androidx.compose.runtime.MutableState<Boolean>,
    profileMentionState: androidx.compose.runtime.MutableState<MentionMember?>,
    profileLookupState: androidx.compose.runtime.MutableState<com.cove.chat.bots.ProfileRef?>,
    botProfileIdState: androidx.compose.runtime.MutableState<String?>,
    muteSheetState: androidx.compose.runtime.MutableState<Boolean>,
    locationPickerOpenState: androidx.compose.runtime.MutableState<Boolean>,
    botLocationRequestState: androidx.compose.runtime.MutableState<String?>,
    contactPickerOpenState: androidx.compose.runtime.MutableState<Boolean>,
    botContactRequestState: androidx.compose.runtime.MutableState<String?>,
    pollCreateOpenState: androidx.compose.runtime.MutableState<Boolean>,
    scheduleOpenState: androidx.compose.runtime.MutableState<Boolean>,
    scheduleBusyState: androidx.compose.runtime.MutableState<Boolean>,
    scheduledListOpenState: androidx.compose.runtime.MutableState<Boolean>,
    pollVotesForState: androidx.compose.runtime.MutableState<String?>,
    remindForState: androidx.compose.runtime.MutableState<Pair<com.cove.chat.data.model.ReminderTarget, String>?>,
    remindersOpenState: androidx.compose.runtime.MutableState<Boolean>,
    pollCloseForState: androidx.compose.runtime.MutableState<String?>,
    botConfirmState: androidx.compose.runtime.MutableState<String?>,
    channelId: String,
    onBack: () -> Unit,
    onBlocked: () -> Unit,
    onStartCall: (Boolean) -> Unit,
    onStartWhisper: (String, String) -> Unit,
    onOpenChat: (String, String) -> Unit,
    onCallIn: (String, String, Boolean) -> Unit,
    onOpenSettings: () -> Unit,
    app: CoveApp,
    api: com.cove.chat.data.remote.ApiClient,
    ws: com.cove.chat.data.remote.WebSocketManager,
    me: String,
    scope: kotlinx.coroutines.CoroutineScope,
    listState: androidx.compose.foundation.lazy.LazyListState,
    keyVersion: Int,
    messageGroups: Boolean,
    albums: AlbumState,
    mentionMembers: List<MentionMember>,
    mapsOn: Boolean,
    mapsAttribution: String,
    isDm: Boolean,
    isSaved: Boolean,
    remoteDomain: String?,
    title: String,
    shown: List<com.cove.chat.data.outbox.FeedItem>,
    selectedRows: List<com.cove.chat.data.outbox.FeedItem>,
    myRole: Int,
    toast: (String) -> Unit,
    saveMute: (Long?, Boolean) -> Unit,
    sendLocation: (LocationChoice) -> Unit,
    sendContacts: (List<String>) -> Unit,
    createPoll: (String, com.cove.chat.polls.PollSettings) -> Unit,
    nameOf: (String) -> String,
    goToReminded: (com.cove.chat.data.model.ReminderTarget) -> Unit,
    scheduleSend: (Long) -> Unit
) {
    var channel by channelState
    var messages by messagesState
    var hasMore by hasMoreState
    var olderCursor by olderCursorState
    var replyTo by replyToState
    var selectedIds by selectedIdsState
    var reportTarget by reportTargetState
    var confirmDelete by confirmDeleteState
    var deleteFromSheet by deleteFromSheetState
    var inviteDialog by inviteDialogState
    var arrival by arrivalState
    var searching by searchingState
    var pendingJump by pendingJumpState
    var showMembers by showMembersState
    var showProfile by showProfileState
    var showExport by showExportState
    var showFilesDlg by showFilesDlgState
    var forwardMsgs by forwardMsgsState
    var showSettings by showSettingsState
    var profileMention by profileMentionState
    var profileLookup by profileLookupState
    var botProfileId by botProfileIdState
    var muteSheet by muteSheetState
    var locationPickerOpen by locationPickerOpenState
    var botLocationRequest by botLocationRequestState
    var contactPickerOpen by contactPickerOpenState
    var botContactRequest by botContactRequestState
    var pollCreateOpen by pollCreateOpenState
    var scheduleOpen by scheduleOpenState
    var scheduleBusy by scheduleBusyState
    var scheduledListOpen by scheduledListOpenState
    var pollVotesFor by pollVotesForState
    var remindFor by remindForState
    var remindersOpen by remindersOpenState
    var pollCloseFor by pollCloseForState
    var botConfirm by botConfirmState
    botConfirm?.let { action ->
        ChatConfirmDialog(
            action, isSaved, channel, me, onDismiss = { botConfirm = null },
            onCleared = {
                messages = emptyList(); olderCursor = null; hasMore = false
                com.cove.chat.data.local.ClientCache.writeMessages(channelId, emptyList())
            },
            channelId = channelId, scope = scope, onBack = onBack, onBlocked = onBlocked
        )
    }

    reportTarget?.let { m ->
        ReportDialog(onDismiss = { reportTarget = null }, channel = channel, message = m, chatMessages = messages)
    }
    if (muteSheet && !showProfile) MuteSheet(onDismiss = { muteSheet = false }, onPick = { d -> saveMute(d, false) })
    if (showExport) channel?.let { ch -> com.cove.chat.ui.screens.ExportChatDialog(ch, me, onDismiss = { showExport = false }) }
    // Files straight from the chat menu: the shared files list on its Files tab (web reaches it from the header in two clicks too).
    if (showFilesDlg) channel?.let { ch ->
        ChannelFilesDialog(ch, onDismiss = { showFilesDlg = false }, onJump = { id -> showFilesDlg = false; pendingJump = id }, initialTab = com.cove.chat.data.model.SharedTab.Files)
    }
    if (showProfile) {
        val peer = channel?.members?.firstOrNull { it != me }
        if (isDm && peer != null) {
            val peerIsBot = channel?.memberBots?.get(peer) == true
            DmProfileScreen(
                channel = channel!!, peerId = peer, username = title, avatarId = channel?.memberAvatars?.get(peer),
                muted = com.cove.chat.ui.screens.ChatListLogic.isMuted(channel!!, System.currentTimeMillis()),
                // A person on another server cannot be called, whispered to or befriended.
                remoteDomain = remoteDomain,
                canContact = channel?.isSystemChat != true,
                isSystem = channel?.isSystemChat == true,
                onDismiss = { showProfile = false },
                onCall = { video -> showProfile = false; onCallIn(channelId, title, video) },
                onWhisper = { showProfile = false; onStartWhisper(peer, title) },
                onSearch = { showProfile = false; searching = true },
                onMute = { d -> saveMute(d, false) },
                onUnmute = { saveMute(null, true) },
                onExport = { showProfile = false; showExport = true },
                // The app removes or clears a conversation only for bots.
                onClearHistory = if (peerIsBot) ({ showProfile = false; botConfirm = "clear" }) else null,
                onRemoveChat = if (peerIsBot) ({ showProfile = false; botConfirm = "remove" }) else null,
                onJump = { id -> showProfile = false; pendingJump = id }
            )
        } else channel?.let { ch ->
            ChannelProfileDialog(
                ch, me, onDismiss = { showProfile = false },
                onMembers = { showProfile = false; showMembers = true },
                onSettings = { showProfile = false; showSettings = true },
                onCall = if (ch.isSystemChat || ch.otherServers.isNotEmpty()) null else ({ showProfile = false; onStartCall(false) })
            )
        }
    }
    if (forwardMsgs.isNotEmpty()) {
        ForwardDialog(channelId, onDismiss = { forwardMsgs = emptyList() }, onPick = { target ->
            val batch = forwardMsgs
            forwardMsgs = emptyList()
            scope.launch {
                // One by one in reading order, so the copies arrive in the same order they were written.
                val ok = forwardAll(batch, target)
                // A group counts as the one message it looks like.
                val count = batch.map { it.groupKey ?: it.id }.distinct().size
                toast(if (ok) (if (count == 1) "Forwarded" else "Forwarded $count messages") else "Couldn't forward the messages.")
            }
        })
    }

    if (confirmDelete) {
        val count = selectedRows.size
        com.cove.chat.ui.components.CoveConfirmDialog(
            title = if (count == 1) "Delete message?" else "Delete $count messages?",
            message = if (count == 1 && selectedRows.first().message.isGrouped) "Delete this message and its files?"
                else "This removes ${if (count == 1) "it" else "them"} for everyone in the chat.",
            confirmLabel = "Delete",
            destructive = true,
            onConfirm = {
                confirmDelete = false
                deleteFromSheet = false
                val targets = selectedRows.map { it.message }
                selectedIds = emptySet()
                scope.launch { if (!targets.all { ws.deleteMessage(channelId, it.id, group = it.isGrouped) }) toast("Couldn't delete every message.") }
            },
            onDismiss = { confirmDelete = false; if (deleteFromSheet) { deleteFromSheet = false; selectedIds = emptySet() } }
        )
    }

    AlbumWindows(
        albums, channelId, shown, keyVersion, me, isAdmin = myRole >= 10, canGroup = messageGroups,
        onSend = { files, asOne, caption ->
            app.outbox.send(channelId, files, asOne, caption, replyTo?.id, MentionExtractor.extract(caption, mentionMembers, me, MentionLogic.canMentionAll(channel)))
            replyTo = null
            // The moving pictures are the arrival; only the older messages slide.
            arrival = if (albums.flights.isEmpty()) app.outbox.batches.value.lastOrNull()?.feedKey else "moving"
            listState.requestScrollToItem(0)
        },
        onForward = { forwardMsgs = listOf(it) },
        onDelete = { m -> scope.launch { if (!ws.deleteMessage(channelId, m.id)) toast("Couldn't delete the message.") } }
    )
    if (scheduleOpen) ScheduleMessageDialog(onDismiss = { scheduleOpen = false }, onConfirm = { scheduleSend(it) }, busy = scheduleBusy)
    remindFor?.let { (target, title) ->
        ReminderChoiceDialog(title, onDismiss = { remindFor = null }, onPick = { at ->
            remindFor = null
            setReminder(scope, target.channelId, target.messageId, at)
        })
    }
    if (remindersOpen) RemindersSheet(onOpen = { remindersOpen = false; goToReminded(it) }, onDismiss = { remindersOpen = false })
    if (scheduledListOpen) channel?.let { ch -> ScheduledMessagesSheet(ch, mentionMembers, onDismiss = { scheduledListOpen = false }) }
    if (locationPickerOpen) LocationPickerSheet(mapsOn, mapsAttribution, onSend = { sendLocation(it) }, onDismiss = { locationPickerOpen = false })
    botLocationRequest?.let { bot -> BotLocationConsentDialog(bot, onSend = { sendLocation(it) }, onDismiss = { botLocationRequest = null }) }
    if (contactPickerOpen) channel?.let { ch -> ContactPickerSheet(ch, onSend = { sendContacts(it) }, onOpenSettings = { contactPickerOpen = false; onOpenSettings() }, onDismiss = { contactPickerOpen = false }) }
    botContactRequest?.let { bot -> BotContactConsentSheet(bot, onSend = { sendContacts(listOf(it)) }, onOpenSettings = { botContactRequest = null; onOpenSettings() }, onDismiss = { botContactRequest = null }) }
    if (pollCreateOpen) CreatePollDialog(onDismiss = { pollCreateOpen = false }, onCreate = { body, settings -> createPoll(body, settings) })
    pollVotesFor?.let { id ->
        // The live message, so the list follows votes that arrive while it is open.
        val live = messages.firstOrNull { it.id == id }
        val pollBody = live?.let { com.cove.chat.polls.PollLogic.decodeBody(CryptoManager.decryptMessage(it.channelId, it.ciphertext, it.nonce)) }
        if (live?.poll == null || pollBody == null) pollVotesFor = null
        else PollVotesDialog(pollBody, live.poll, live.pollState, nameOf) { pollVotesFor = null }
    }
    pollCloseFor?.let { id ->
        com.cove.chat.ui.components.CoveConfirmDialog(
            title = "Close poll?",
            message = "Nobody will be able to vote after this. This can't be undone.",
            confirmLabel = "Close poll",
            destructive = true,
            onConfirm = {
                pollCloseFor = null
                scope.launch { if (!ws.sendPollClose(channelId, id)) toast("Couldn't send. Check your connection and try again.") }
            },
            onDismiss = { pollCloseFor = null }
        )
    }

    profileMention?.let { m ->
        MemberProfileDialog(
            userId = m.id, username = m.username, avatarId = m.avatarId,
            onDismiss = { profileMention = null },
            onOpenChat = { id, name -> profileMention = null; if (id != channelId) onOpenChat(id, name) },
            onCall = { id, name, video -> profileMention = null; onCallIn(id, name, video) },
            onStartWhisper = { id, name -> profileMention = null; onStartWhisper(id, name) },
            remoteDomain = channel?.remoteDomainOf(m.id),
            reportChannel = channel, isSystem = channel?.memberSystem?.get(m.id) == true
        )
    }

    profileLookup?.let { ref ->
        ProfileLookupDialog(
            ref = ref, onDismiss = { profileLookup = null },
            onOpenChat = { id, name -> profileLookup = null; if (id != channelId) onOpenChat(id, name) },
            onCall = { id, name, video -> profileLookup = null; onCallIn(id, name, video) },
            onStartWhisper = { id, name -> profileLookup = null; onStartWhisper(id, name) },
            reportChannel = channel
        )
    }
    botProfileId?.let { id ->
        BotProfileDialog(id, onDismiss = { botProfileId = null }, onOpenChat = { cid, name -> botProfileId = null; if (cid != channelId) onOpenChat(cid, name) })
    }

    inviteDialog?.let { code ->
        com.cove.chat.ui.components.CoveDialog(onDismiss = { inviteDialog = null }, title = "Invitation") {
            Box(Modifier.padding(16.dp)) {
                InviteCard(code, onOpenChannel = { id, name -> inviteDialog = null; onOpenChat(id, name) })
            }
        }
    }

    val reloadChannel: () -> Unit = {
        scope.launch { api.getChannels().onSuccess { l -> channel = l.firstOrNull { it.id == channelId } } }
    }
    if (showMembers) channel?.let { ch ->
        MembersDialog(
            ch, me, onDismiss = { showMembers = false }, onChanged = reloadChannel,
            onViewProfile = { id -> showMembers = false; profileMention = MentionMember(id, ch.memberNames[id] ?: "Unknown", ch.memberAvatars[id]) }
        )
    }
    if (showSettings) channel?.let {
        ChannelSettingsDialog(
            channel = it,
            me = me,
            onDismiss = { showSettings = false },
            onChanged = reloadChannel,
            onDeleted = { showSettings = false; onBack() },
            onJumpToMessage = { id -> showSettings = false; pendingJump = id },
            onLeave = {
                scope.launch {
                    api.leaveChannel(channelId, me).fold(
                        onSuccess = { showSettings = false; onBack() },
                        onFailure = { e -> toast(e.message ?: "Couldn't leave the channel.") }
                    )
                }
            }
        )
    }
}

/** "Clear history", "Remove conversation" and "Block bot", asked first. */
@Composable
private fun ChatConfirmDialog(
    action: String,
    isSaved: Boolean,
    channel: Channel?,
    me: String,
    onDismiss: () -> Unit,
    onCleared: () -> Unit,
    channelId: String,
    scope: kotlinx.coroutines.CoroutineScope,
    onBack: () -> Unit,
    onBlocked: () -> Unit
) {
    var alsoBlock by remember(action) { mutableStateOf(false) }
    val api = CoveApp.instance.apiClient
    val context = LocalContext.current
    fun toast(msg: String) = I18nToast.make(context, msg, Toast.LENGTH_SHORT).show()
    val botPeerId = channel?.members?.firstOrNull { it != me }.orEmpty()
    val botName = channel?.memberNames?.get(botPeerId) ?: "the bot"
    com.cove.chat.ui.components.CoveConfirmDialog(
        title = when (action) { "clear" -> "Clear history"; "remove" -> "Remove conversation"; "delete" -> "Delete chat"; else -> "Block bot" },
        message = when (action) {
            "clear" -> if (isSaved) "Clear everything in Saved Messages? This can't be undone."
                else "Clear your messages with $botName? This only affects your side; $botName keeps its own copy. The chat stays in your list."
            "remove" -> "Remove the chat with $botName from your list? You can start it again from Explore > Bots; the old messages stay hidden."
            "delete" -> "Delete this chat from your list? This account no longer exists, so you can't start it again."
            else -> "Block $botName? It can no longer message you or be started until you unblock it."
        },
        confirmLabel = when (action) { "clear" -> "Clear history"; "remove" -> "Remove conversation"; "delete" -> "Delete chat"; else -> "Block bot" },
        destructive = true,
        extra = if (action == "remove") ({
            Row(
                Modifier.fillMaxWidth().clickable(role = androidx.compose.ui.semantics.Role.Checkbox) { alsoBlock = !alsoBlock }.heightIn(min = 48.dp).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                androidx.compose.material3.Checkbox(checked = alsoBlock, onCheckedChange = null)
                Text("Also block this bot", fontSize = 14.sp, color = CoveTheme.extendedColors.textPrimary)
            }
        }) else null,
        onDismiss = onDismiss,
        onConfirm = {
            onDismiss()
            scope.launch {
                when (action) {
                    "clear" -> api.clearHistory(channelId).onSuccess {
                        onCleared()
                        toast("History cleared")
                    }.onFailure { toast(it.message ?: "Couldn't clear the history.") }
                    "remove", "delete" -> (if (alsoBlock) api.relationshipAction(botPeerId, "block") else Result.success(Unit))
                        // Blocked first: if that fails the chat is still here to try again.
                        .mapCatching { api.deleteChannel(channelId).getOrThrow() }
                        .onSuccess { toast("Conversation removed"); onBack() }
                        .onFailure { toast(it.message ?: "Couldn't remove the conversation.") }
                    else -> api.relationshipAction(botPeerId, "block").onSuccess { onBlocked(); toast("$botName blocked") }
                        .onFailure { toast(it.message ?: "Couldn't block the bot.") }
                }
            }
        }
    )
}

/** "Today" pill between two hairlines (Rows), or a translucent card pill that reads on the wallpaper (bubbles). */
@Composable
internal fun DaySeparator(label: String) {
    val c = CoveTheme.extendedColors
    val bubbles = com.cove.chat.ui.components.MessageLayoutSettings.bubbles
    // Web: a 1px border-border/50 rule with a bg-background pill (border-border/50) centred on it.
    val hairline = c.border.copy(alpha = 0.5f)
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), contentAlignment = Alignment.Center) {
        if (!bubbles) Box(Modifier.fillMaxWidth().height(1.dp).background(hairline))
        Text(
            label, color = if (bubbles) c.textPrimary.copy(alpha = 0.7f) else c.textMuted, fontSize = CoveType.caption.fontSize, fontWeight = FontWeight.SemiBold,
            modifier = Modifier
                .then(
                    if (bubbles) Modifier.chatCard(CircleShape)
                    else Modifier.clip(CircleShape).background(c.chatCanvas).border(1.dp, hairline, CircleShape)
                )
                .padding(horizontal = 12.dp, vertical = 2.dp)
        )
    }
}

/** Start of Saved Messages: a bookmark, what the chat is for and that only you see it. */
@Composable
private fun SavedEmptyState() {
    val c = CoveTheme.extendedColors
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 24.dp, bottom = 16.dp).introCard(), horizontalAlignment = Alignment.CenterHorizontally) {
        com.cove.chat.ui.components.SavedAvatar(64.dp)
        Spacer(Modifier.height(12.dp))
        Text("Save messages here", color = c.textPrimary, fontSize = 28.sp, fontWeight = FontWeight.Bold, lineHeight = 34.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text("Forward or save messages, files and notes here. Only you can see them.", color = c.textMuted, fontSize = CoveType.body.fontSize, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}

/** The "beginning of this chat" block: the wallpaper fades out in a soft clearing behind it so the text reads on the clean base. */
@Composable
private fun Modifier.introCard(): Modifier =
    this.wallpaperClearing().padding(horizontal = 24.dp, vertical = 32.dp)

/** Start-of-conversation banner ("Welcome to #general!"). */
@Composable
private fun WelcomeHeader(title: String, isDm: Boolean) {
    val c = CoveTheme.extendedColors
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 24.dp, bottom = 16.dp).introCard(), horizontalAlignment = Alignment.CenterHorizontally) {
        // Like the web: a direct chat starts with the walkie-talkie illustration, a channel with the cups.
        com.cove.chat.ui.doodles.DoodleImage(
            if (isDm) com.cove.chat.ui.doodles.Doodle.DmStart else com.cove.chat.ui.doodles.Doodle.ChatStart,
            paper = c.card, modifier = Modifier.width(176.dp),
        )
        Spacer(Modifier.height(12.dp))
        Text(
            if (isDm) title else "Welcome to #$title!",
            color = c.textPrimary, fontSize = 28.sp, fontWeight = FontWeight.Bold, lineHeight = 34.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center
        )
        Spacer(Modifier.height(6.dp))
        Text(
            if (isDm) "This is the beginning of your direct message history with $title."
            else "This is the start of the #$title channel.",
            color = c.textMuted, fontSize = CoveType.body.fontSize, textAlign = androidx.compose.ui.text.style.TextAlign.Center
        )
    }
}


@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageRow(
    m: Message,
    /** Set when the row shows several files as one message. */
    album: AlbumInfo? = null,
    /** Some of its files are still on their way: no ticks yet. */
    sending: Boolean = false,
    author: String,
    isBot: Boolean,
    /** For a sub-bot: the username of the bot that created it ("via @parent"). */
    botParent: String? = null,
    /** The author is an official (verified) bot: the verified badge goes before the BOT tag. */
    botVerified: Boolean = false,
    /** The author's home server when they are on another one (federation badge next to the name). */
    remoteDomain: String?,
    /** The other server of this federated DM when the message is your own; null otherwise (no delivery UI). */
    deliveryDomain: String?,
    /** Sent / seen state of this message when it is your own in a chat with "Seen" receipts; null otherwise. */
    seen: SeenLogic.Info?,
    onOpenSeen: () -> Unit,
    botPendingId: String?,
    botDoneId: String?,
    onBotPress: (customId: String) -> Unit,
    avatarId: String?,
    showHeader: Boolean,
    /** Chat bubbles instead of the flat rows; [isDm] hides names and avatars, [last] is the newest bubble of its block (avatar, tail). */
    bubbles: Boolean = false,
    isDm: Boolean = false,
    last: Boolean = true,
    selected: Boolean,
    selecting: Boolean,
    highlighted: Boolean,
    quoted: Message?,
    quotedAuthor: String?,
    keyVersion: Int,
    onQuoteClick: () -> Unit,
    onOpenChat: (channelId: String, name: String) -> Unit,
    onInvite: (code: String) -> Unit,
    onMention: (username: String) -> Unit,
    /** Tapping the sender's name or BOT tag opens their profile. */
    onOpenSender: () -> Unit = {},
    onTap: () -> Unit,
    onLongPress: () -> Unit,
    onToggleReaction: (String) -> Unit,
    onShowWho: (com.cove.chat.data.model.Reaction) -> Unit,
    onReply: () -> Unit,
    onForward: () -> Unit,
    me: String,
    myRole: Int,
    onPollVote: (index: Int) -> Unit,
    onPollRetract: () -> Unit,
    onPollClose: () -> Unit,
    onPollVotes: () -> Unit,
    // The Cove account's notices (release notes) are curated Markdown and render as documents.
    document: Boolean = false,
    // The message mentions the reader (named, @everyone or @here): tinted row with an accent bar, own @name drawn stronger.
    mentionsMe: Boolean = false,
    strongMentions: Set<String> = emptySet(),
    highlightTerm: String = "",
    /** A button of this bot's message asked for something (`request`): the chat opens the consent dialog for [botName]. */
    onBotRequest: (kind: String, botName: String) -> Unit = { _, _ -> },
    /** A contact card's "Message" and "View profile". */
    onContactMessage: (userId: String, name: String) -> Unit = { _, _ -> },
    onContactProfile: (userId: String, name: String, avatarId: String?) -> Unit = { _, _, _ -> },
    /** A reminder card's "Go to message" and "Snooze". */
    onReminderGoTo: (com.cove.chat.data.model.ReminderTarget) -> Unit = {},
    onReminderSnooze: (com.cove.chat.data.model.ReminderTarget) -> Unit = {},
    /** For an `sos` card: the chat's member names (who is on the way) and the other person of a direct chat. */
    sosNames: Map<String, String> = emptyMap(),
    sosPartner: String = ""
) {
    val c = CoveTheme.extendedColors
    // keyVersion forces a re-decrypt once the channel key has arrived over the socket.
    val text = remember(m.id, m.ciphertext, keyVersion) { bodyOf(m) }
    val emojiClass = if (m.type == "text") com.cove.chat.emoji.rememberEmojiMessageClass(text) else com.cove.chat.emoji.EmojiMessageClass.Normal
    // Swipe towards the end edge = reply, towards the start edge = forward (mirrored in RTL); springs back on release.
    val density = androidx.compose.ui.platform.LocalDensity.current
    val trigger = with(density) { 64.dp.toPx() }
    val maxDrag = with(density) { 96.dp.toPx() }
    // The pull is plain state written the moment a drag event arrives (not through a coroutine): letting go reads the
    // value the finger actually left, and the spring back starts from it.
    val swipe = remember { androidx.compose.runtime.mutableFloatStateOf(0f) }
    val swipeScope = rememberCoroutineScope()
    val sign = if (com.cove.chat.ui.components.AppLanguage.isRtl) -1f else 1f
    val haptic = androidx.compose.ui.platform.LocalHapticFeedback.current
    var crossed by remember { mutableStateOf(false) }
    val primary = MaterialTheme.colorScheme.primary
    val flash by androidx.compose.animation.animateColorAsState(
        if (highlighted) primary.copy(alpha = 0.2f) else Color.Transparent,
        androidx.compose.animation.core.tween(com.cove.chat.ui.theme.Motion.SLOW), label = "jumpFlash"
    )
    // A reminder is posted in my name but reads as something that arrived.
    val arrived = m.type == "reminder"
    val own = m.senderId == me && !arrived
    val bubbleFg = com.cove.chat.ui.components.bubbleText(c, own)
    val bubbleLink = if (own) bubbleFg else c.link
    val lastLine = com.cove.chat.ui.components.rememberLastLine(m.id to text)
    val fileMeta = remember(m.id, m.ciphertext, keyVersion) { m.fileMeta()?.let { fm -> fm.copy(mime = resolveMime(fm.mime, fm.name)) } }
    // Delivery to the other server of a federated DM (own messages only): "delivered" is the tick at the
    // end of the last text line, "pending"/"failed" render as their own little row below the bubble.
    val delivery = deliveryDomain?.let { d -> m.delivery.takeIf { it.isNotBlank() }?.let { s -> d to s } }
    // Every own message carries a sent / seen status mark, except where delivery to another server stands in for it.
    val ownStatus = own && delivery == null && !sending
    val caption = album?.caption ?: fileMeta?.caption?.takeIf { m.type == "file" }.orEmpty()
    val plainTextFlow = fileMeta == null && album == null && m.type != "invite" && m.type != "bot" && m.type != "sticker" && m.type != "poll" && m.type != "location" && m.type != "contact" && m.type != "sos" && m.type != "reminder" &&
        !(m.type == "text" && com.cove.chat.emoji.StickerLogic.parseShare(text) != null) &&
        com.cove.chat.data.remote.ApiStandard.isKnownMessageType(m.type) &&
        emojiClass is com.cove.chat.emoji.EmojiMessageClass.Normal
    // A join link in a typed message becomes an invite card under the text, or the whole bubble when it is all there is.
    val ownHosts = rememberOwnHosts()
    val foundInvite = remember(text, fileMeta, ownHosts) { if (m.type == "text" && fileMeta == null && com.cove.chat.emoji.StickerLogic.parseShare(text) == null)
            // A link inside hidden text makes no card.
            InviteLinks.find(text, ownHosts)?.takeIf { InviteLinks.codeOn(com.cove.chat.ui.components.visibleSource(text), ownHosts) == it.code } else null }
    // When the app knows no separate web address, a dead invite shows the whole text again, link included.
    var inviteDead by androidx.compose.runtime.saveable.rememberSaveable(m.id, text) { mutableStateOf(false) }
    val invite = if (inviteDead && ownHosts.isEmpty()) foundInvite?.copy(text = text) else foundInvite
    val cardOnly = invite != null && invite.text.isEmpty()
    val previewShown = m.type == "text" && m.preview != null &&
        (invite == null || !InviteLinks.isInviteUrl(com.cove.chat.data.model.extractLinks(text).firstOrNull()?.url, invite.code))
    val inviteCode = remember(m.id, m.ciphertext, keyVersion) { if (m.type == "invite") parseInviteCode(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce)) else null }
    val hasChips = m.reactions.isNotEmpty()
    // Who carries the time of a bubble with a card: the card itself, the text above it, or (neither) the usual meta row.
    val cardHasTime = bubbles && !hasChips && (cardOnly || inviteCode != null)
    val textHasTime = bubbles && !hasChips && invite != null && !cardOnly && !previewShown
    // Seen / sent ticks stay where they are while the bubble content slides.
    val stay = Modifier
        .offset { androidx.compose.ui.unit.IntOffset(-swipe.floatValue.toInt(), 0) }
        // ... and fade out before the sliding text can reach them, back in as the bubble springs home.
        .graphicsLayer { alpha = (1f - kotlin.math.abs(swipe.floatValue) / (trigger * 0.4f)).coerceIn(0f, 1f) }
    @Composable
    fun TypeContent() {
                if (album != null) {
                    val open: (AlbumTile) -> Unit = { if (selecting) onTap() else album.onOpen(it) }
                    // A file that was not sent offers to be removed; one still going up has no menu.
                    val hold: (AlbumTile) -> Unit = { tile ->
                        if (tile.status == null) onLongPress()
                        else if (tile.status == com.cove.chat.data.outbox.SendStatus.Failed) tile.picked?.let { album.onDiscard(it.id) }
                    }
                    if (album.media) AlbumGridView(
                        m.channelId, album.tiles, album.width, keyVersion, open, hold, album.onRetry, album.hidden, album.onBounds,
                        overlay = if (bubbles && caption.isBlank()) ({ BubbleTimeOverlay() }) else null
                    ) else AlbumRows(
                        album.tiles, open, hold, album.onRetry,
                        textColor = if (bubbles) bubbleFg else c.textPrimary,
                        metaColor = if (bubbles) com.cove.chat.ui.components.bubbleMetaColor(c, own) else c.textMuted,
                        hidden = album.hidden, onBounds = album.onBounds
                    )
                } else if (fileMeta != null) {
                    when (m.type) {
                        "voice" -> VoiceBubble(
                            m.channelId, fileMeta, keyVersion, author,
                            com.cove.chat.ui.screens.SpeechSource(
                                com.cove.chat.speech.VoiceSource(m.id, persist = true) {
                                    loadAttachment(m.channelId, fileMeta) ?: throw com.cove.chat.speech.SpeechError(com.cove.chat.speech.SpeechProblem.Failed)
                                },
                                sentAt = m.sentAt.takeIf { m.senderId != me }
                            )
                        )
                        "video" -> VideoBubble(m.channelId, fileMeta, keyVersion)
                        else -> when {
                            fileMeta.mime.startsWith("video/") -> VideoBubble(m.channelId, fileMeta, keyVersion)
                            // Music and other audio files play inline like voice notes; "send as file" keeps the card.
                            isInlineAudio(fileMeta.mime) && fileMeta.asDocument != true -> AudioFileBubble(m.channelId, fileMeta, keyVersion)
                            com.cove.chat.emoji.GifLogic.opensAsGif(fileMeta.gif, fileMeta.mime, fileMeta.size, fileMeta.asDocument) -> GifBubble(m.channelId, fileMeta, keyVersion)
                            isThemeFile(fileMeta) -> ThemeFileCard(m.channelId, fileMeta, keyVersion)
                            else -> FileBubble(m.channelId, fileMeta, keyVersion, date = m.timeLabel())
                        }
                    }
                } else if (m.type == "invite") {
                    // An invitation is a card with a Join button, never text or a link.
                    if (inviteCode != null) InviteCard(
                        inviteCode, onOpenChat, Modifier.padding(top = if (bubbles) 0.dp else 6.dp),
                        showTime = cardHasTime, bleedBottom = cardHasTime, onLongPress = onLongPress
                    )
                    else Text("This invitation can't be shown.", color = c.textMuted, fontSize = CoveType.label.fontSize)
                } else if (m.type == "bot") {
                    // Text plus a glass button grid; callback buttons become interactions for the bot.
                    val botBody = remember(m.id, m.ciphertext, m.editedAt, keyVersion) { CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce) }
                    androidx.compose.runtime.CompositionLocalProvider(LocalBotRequest provides { b -> b.request?.let { onBotRequest(it, author) } }) {
                        BotMessageView(botBody, onBotPress, botPendingId, botDoneId, Modifier.padding(top = 2.dp), onLongPress = onLongPress)
                    }
                    if (m.editedAt != null) Text("(edited)", color = c.textMuted, fontSize = 10.sp)
                } else if (m.type == "poll") {
                    // Question and options are in the ciphertext; the settings and the tally are plaintext next to it.
                    val pollBody = remember(m.id, m.ciphertext, keyVersion) {
                        com.cove.chat.polls.PollLogic.decodeBody(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce))
                    }
                    PollCard(
                        body = pollBody, settings = m.poll, pollState = m.pollState, senderId = m.senderId, me = me, myRole = myRole,
                        onVote = onPollVote, onRetract = onPollRetract, onClosePoll = onPollClose, onViewVotes = onPollVotes, onLongPress = onLongPress
                    )
                } else if (m.type == "location") {
                    val locBody = remember(m.id, m.ciphertext, keyVersion) { com.cove.chat.location.LocationLogic.parseBody(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce)) }
                    val locCtx = androidx.compose.ui.platform.LocalContext.current
                    val locMaps by CoveApp.instance.serverFeatures.maps.collectAsState()
                    val locCredit by CoveApp.instance.serverFeatures.mapsAttribution.collectAsState()
                    LocationBubble(
                        body = locBody, state = m.liveState, sentAtMs = com.cove.chat.location.LocationLogic.parseInstantMs(m.sentAt) ?: System.currentTimeMillis(),
                        own = m.senderId == me, mapsOn = locMaps, attribution = locCredit,
                        onStop = {
                            if (com.cove.chat.location.LiveShareManager.shares.value.containsKey(m.id)) com.cove.chat.location.LiveShareManager.stop(locCtx, m.id, notify = true)
                            else com.cove.chat.location.LiveShareManager.stopRemote(m.channelId, m.id)
                        }
                    )
                } else if (m.type == "contact") {
                    val card = remember(m.id, m.ciphertext, keyVersion) { com.cove.chat.contacts.ContactLogic.parseBody(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce)) }
                    ContactBubble(card, showDetails = m.self, onMessage = onContactMessage, onViewProfile = onContactProfile)
                } else if (m.type == "reminder") {
                    val target = remember(m.id, m.ciphertext, keyVersion) { com.cove.chat.data.model.ReminderLogic.parseBody(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce)) }
                    ReminderCard(target, textColor = if (bubbles) bubbleFg else c.textPrimary, accent = if (bubbles) bubbleLink else c.link, onGoTo = onReminderGoTo, onSnooze = onReminderSnooze)
                } else if (m.type == "sos") {
                    val sosBody = remember(m.id, m.ciphertext, keyVersion) { com.cove.chat.sos.SosLogic.parseBody(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce)) }
                    val sosMaps by CoveApp.instance.serverFeatures.maps.collectAsState()
                    val sosCredit by CoveApp.instance.serverFeatures.mapsAttribution.collectAsState()
                    SosBubble(
                        body = sosBody, state = m.sosState, sentAtMs = com.cove.chat.location.LocationLogic.parseInstantMs(m.sentAt) ?: System.currentTimeMillis(),
                        senderId = m.senderId, me = me, senderName = author, partnerName = sosPartner, memberNames = sosNames,
                        mapsOn = sosMaps, attribution = sosCredit, onMessage = onContactMessage
                    )
                } else if (m.type == "sticker") {
                    val sticker = remember(m.id, m.ciphertext, keyVersion) { com.cove.chat.emoji.StickerLogic.parse(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce)) }
                    if (sticker != null) StickerBubble(sticker, Modifier.padding(top = 4.dp))
                    else Text("This sticker can't be shown.", color = c.textMuted, fontSize = CoveType.label.fontSize)
                } else if (m.type == "text" && com.cove.chat.emoji.StickerLogic.parseShare(text) != null) {
                    PackShareCard(com.cove.chat.emoji.StickerLogic.parseShare(text)!!)
                } else if (!com.cove.chat.data.remote.ApiStandard.isKnownMessageType(m.type)) {
                    // A type from a newer Cove: keep it in the timeline as a placeholder instead of showing raw data.
                    Text("This message needs a newer version of Cove", color = c.textMuted, fontSize = CoveType.label.fontSize)
                } else if (emojiClass !is com.cove.chat.emoji.EmojiMessageClass.Normal && m.type == "text") {
                    // One animated emoji, or up to three jumbo ones: large, no bubble, tap replays the animation.
                    com.cove.chat.emoji.BigEmojiMessage(emojiClass, text)
                } else if (cardOnly) {
                    if (!bubbles && m.editedAt != null) Text("(edited)", color = c.textMuted, fontSize = 10.sp)
                } else if (bubbles) {
                    // The time and ticks are the bubble's meta (see BubbleBody), so the text carries no end badge.
                    MessageText(
                        invite?.text ?: text, color = bubbleFg, fontSize = CoveType.body.fontSize, linkColor = bubbleLink,
                        onMention = onMention, onInvite = onInvite, onLongPress = onLongPress,
                        document = document,
                        strongMentions = if (mentionsMe) strongMentions else emptySet(),
                        highlightTerm = highlightTerm,
                        onTextLayout = { lastLine.layout = it }
                    )
                } else Row(verticalAlignment = Alignment.Bottom) {
                    MessageText(
                        invite?.text ?: text, color = c.textPrimary, fontSize = CoveType.body.fontSize, linkColor = CoveTheme.extendedColors.link,
                        modifier = Modifier.weight(1f, fill = false), onMention = onMention, onInvite = onInvite, onLongPress = onLongPress,
                        document = document,
                        strongMentions = if (mentionsMe) strongMentions else emptySet(),
                        highlightTerm = highlightTerm,
                        endBadge = when {
                            delivery?.second == "delivered" -> ({ Box(stay) { com.cove.chat.ui.components.DeliveryTick(delivery!!.first) } })
                            ownStatus -> ({ Box(stay) { OwnStatus(seen, onOpenSeen) } })
                            else -> null
                        }
                    )
                    if (m.editedAt != null) {
                        Spacer(Modifier.width(6.dp))
                        Text("(edited)", color = c.textMuted, fontSize = 10.sp)
                    }
                }
    }

    /** The words sent with the files; in a bubble the time ends their line. */
    @Composable
    fun CaptionLine(timeContent: (@Composable () -> Unit)?) {
        val edge = album?.media ?: (fileMeta?.mime?.startsWith("image/") == true || fileMeta?.mime?.startsWith("video/") == true)
        val wide = bubbles && edge
        Row(
            (if (wide) Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp) else Modifier.padding(top = 6.dp)),
            verticalAlignment = Alignment.Bottom
        ) {
            MessageText(
                caption, color = if (bubbles) bubbleFg else c.textPrimary, fontSize = CoveType.body.fontSize,
                linkColor = if (bubbles) bubbleLink else c.link, modifier = Modifier.weight(1f, fill = wide),
                onMention = onMention, onInvite = onInvite, onLongPress = onLongPress,
                strongMentions = if (mentionsMe) strongMentions else emptySet(), highlightTerm = highlightTerm
            )
            if (timeContent != null) {
                Spacer(Modifier.width(8.dp))
                timeContent()
            }
        }
    }

    /** The content, with its link preview and the invite card of a join link in it. */
    @Composable
    fun MessageContent(timeContent: (@Composable () -> Unit)? = null) {
        val body: @Composable () -> Unit = {
            Column(if (album?.media == true) Modifier.width(album.width) else Modifier) {
                TypeContent()
                if (caption.isNotBlank()) CaptionLine(timeContent.takeIf { bubbles && !hasChips })
                // Link preview card: decrypted from the message's own `preview` field, never fetched by the reader.
                if (previewShown) MessageLinkPreview(m.channelId, text, m.preview, keyVersion, Modifier.padding(top = 6.dp))
            }
        }
        if (invite == null) return body()
        val card: @Composable () -> Unit = {
            InviteCard(
                invite.code, onOpenChat, Modifier.padding(top = if (bubbles) 0.dp else 6.dp), underText = !cardOnly,
                showTime = cardHasTime, bleedBottom = cardHasTime || textHasTime,
                onDead = { inviteDead = true }, onLongPress = onLongPress
            )
        }
        when {
            cardOnly -> card()
            !bubbles -> Column { body(); card() }
            textHasTime && timeContent != null -> TextWithInvite({
                com.cove.chat.ui.components.BubbleBody(com.cove.chat.ui.components.MetaPlacement.Flow, lastLine, meta = timeContent, main = body)
            }, card)
            else -> TextWithInvite(body, card)
        }
    }

    @Composable
    fun BubbleContent() {
        val claim: com.cove.chat.ui.components.BubbleClaim? = when {
            album != null -> if (album.media) com.cove.chat.ui.components.BubbleClaim.Bleed else com.cove.chat.ui.components.BubbleClaim.Inline
            // A caption needs the bubble's surface under it.
            fileMeta != null && caption.isNotBlank() && fileMeta.mime.startsWith("video/") -> com.cove.chat.ui.components.BubbleClaim.Inline
            fileMeta != null -> when {
                m.type == "voice" -> com.cove.chat.ui.components.BubbleClaim.Inline
                m.type == "video" || fileMeta.mime.startsWith("video/") -> com.cove.chat.ui.components.BubbleClaim.Bare
                isInlineAudio(fileMeta.mime) && fileMeta.asDocument != true -> com.cove.chat.ui.components.BubbleClaim.Inline
                com.cove.chat.emoji.GifLogic.opensAsGif(fileMeta.gif, fileMeta.mime, fileMeta.size, fileMeta.asDocument) -> com.cove.chat.ui.components.BubbleClaim.Bleed
                isThemeFile(fileMeta) -> com.cove.chat.ui.components.BubbleClaim.Inline
                fileMeta.mime.startsWith("image/") && !fileMeta.mime.contains("svg") -> com.cove.chat.ui.components.BubbleClaim.Bleed
                else -> com.cove.chat.ui.components.BubbleClaim.Inline
            }
            m.type == "invite" || m.type == "bot" || m.type == "poll" || m.type == "reminder" -> com.cove.chat.ui.components.BubbleClaim.Inline
            m.type == "sticker" -> com.cove.chat.ui.components.BubbleClaim.Bare
            m.type == "location" || m.type == "contact" || m.type == "sos" -> com.cove.chat.ui.components.BubbleClaim.Bleed
            m.type == "text" && com.cove.chat.emoji.StickerLogic.parseShare(text) != null -> com.cove.chat.ui.components.BubbleClaim.Inline
            !com.cove.chat.data.remote.ApiStandard.isKnownMessageType(m.type) -> null
            emojiClass !is com.cove.chat.emoji.EmojiMessageClass.Normal && m.type == "text" -> com.cove.chat.ui.components.BubbleClaim.Bare
            cardOnly -> com.cove.chat.ui.components.BubbleClaim.Inline
            else -> null
        }
        val bleed = claim == com.cove.chat.ui.components.BubbleClaim.Bleed
        val grouped = !showHeader
        val tail = last && claim != com.cove.chat.ui.components.BubbleClaim.Bare && !bleed
        val shape = remember(own, grouped, tail) { com.cove.chat.ui.components.BubbleShape(own, grouped, tail) }
        val showName = !own && !isDm && !arrived && showHeader
        val hasHeader = showName || m.replyToId != null
        // A voice message shows its time in the row with its length, reactions or not.
        val voiceHasTime = m.type == "voice" && fileMeta != null
        val placement = when {
            bleed || cardHasTime || textHasTime || caption.isNotBlank() || voiceHasTime -> com.cove.chat.ui.components.MetaPlacement.None
            // A link preview card hangs under the text: the time and ticks go to the row under the card, not up on the text line.
            // An invite card is part of the main content too: a time tucked "after the last line" would cover its action.
            claim == null && plainTextFlow && m.type == "text" && m.preview == null && invite == null -> com.cove.chat.ui.components.MetaPlacement.Flow
            else -> com.cove.chat.ui.components.MetaPlacement.Row
        }
        val metaColor = if (claim == com.cove.chat.ui.components.BubbleClaim.Bare) c.textMuted else com.cove.chat.ui.components.bubbleMetaColor(c, own)
        val accent = if (own) bubbleFg else c.link
        val timeContent: @Composable () -> Unit = {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                val tone = com.cove.chat.ui.components.LocalBubbleMeta.current ?: metaColor
                if (m.editedAt != null) Text("(edited)", color = tone, fontSize = 11.sp, maxLines = 1)
                Text(com.cove.chat.ui.components.ltr(m.timeLabel()), color = tone, fontSize = 11.sp, maxLines = 1)
                when {
                    delivery?.second == "delivered" -> com.cove.chat.ui.components.DeliveryTick(delivery.first)
                    ownStatus -> OwnStatus(seen, onOpenSeen)
                }
            }
        }
        val maxBubble = (androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp * 0.85f).dp
        Box(
            Modifier
                .fillMaxWidth()
                .offset { androidx.compose.ui.unit.IntOffset(swipe.floatValue.toInt(), 0) }
                .combinedClickable(onClick = onTap, onLongClick = onLongPress)
                .padding(start = 12.dp, end = 12.dp, top = if (grouped) 3.dp else 7.dp, bottom = 3.dp) // 14dp: the 8.6dp tail tip hangs outside the bubble and must stay on screen
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                if (selecting) Box(Modifier.width(34.dp).padding(start = 4.dp, bottom = 6.dp)) { SelectCheck(selected) }
                Row(
                    Modifier.weight(1f),
                    horizontalArrangement = if (own) Arrangement.End else Arrangement.Start,
                    verticalAlignment = Alignment.Bottom
                ) {
                    // Others sit on the leading side; in groups the avatar stands beside the last bubble of a block.
                    if (!own && !isDm && !arrived) Box(Modifier.width(40.dp)) { if (last) UserAvatar(m.senderId, size = 32.dp, avatarId = avatarId) }
                    Column(Modifier.widthIn(max = maxBubble), horizontalAlignment = if (own) Alignment.End else Alignment.Start) {
                        Box(
                            (if (bleed) Modifier.width(album?.width ?: 280.dp) else Modifier)
                                .then(if (claim == com.cove.chat.ui.components.BubbleClaim.Bare) Modifier else Modifier.bubbleSurface(shape, com.cove.chat.ui.components.bubbleFill(c, own), com.cove.chat.ui.components.bubbleShadow(c)))
                                .then(if (bleed) Modifier.clip(shape) else Modifier)
                                .padding(com.cove.chat.ui.components.bubblePadding(claim))
                        ) {
                            com.cove.chat.ui.components.ProvideBubble(
                                com.cove.chat.ui.components.BubbleScope(own, claim, hasHeader, timeContent, overlayTime = !hasChips && caption.isBlank()),
                                metaColor
                            ) {
                                val inset = if (bleed) Modifier.padding(horizontal = 14.dp, vertical = 8.dp) else Modifier
                                com.cove.chat.ui.components.BubbleBody(
                                    placement = placement, lastLine = lastLine,
                                    header = if (!hasHeader) null else ({
                                        Column(inset) {
                                            if (showName) Row(Modifier.clickable(onClick = onOpenSender), verticalAlignment = Alignment.CenterVertically) {
                                                Text(
                                                    author, color = com.cove.chat.ui.components.senderNameColor(m.senderId, c.dark), fontSize = 13.sp,
                                                    fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                                    style = CoveTextStyle.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Content)
                                                )
                                                if (isBot) { Spacer(Modifier.width(6.dp)); com.cove.chat.ui.components.BotBadge(parent = botParent, verified = botVerified) }
                                                if (remoteDomain != null) { Spacer(Modifier.width(6.dp)); com.cove.chat.ui.components.RemoteBadge(remoteDomain) }
                                            }
                                            if (m.replyToId != null) {
                                                // An accent bar plus the original's name and text: no box inside the bubble.
                                                Row(
                                                    Modifier.padding(vertical = 2.dp).height(androidx.compose.foundation.layout.IntrinsicSize.Min).clickable(onClick = onQuoteClick)
                                                ) {
                                                    Box(Modifier.width(3.dp).fillMaxHeight().clip(androidx.compose.foundation.shape.RoundedCornerShape(2.dp)).background(accent))
                                                    Column(Modifier.padding(start = 8.dp)) {
                                                        Text(quotedAuthor ?: "Original message", color = accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Content))
                                                        Text(quoted?.let { quoteOf(it) } ?: "Tap to find the original", color = bubbleFg.copy(alpha = 0.8f), fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Content))
                                                    }
                                                }
                                            }
                                        }
                                    }),
                                    chips = if (!hasChips) null else ({
                                        Box(inset) { ReactionChips(m.reactions, onToggleReaction, onShowWho, ownBubble = own, messageId = m.id) }
                                    }),
                                    meta = if (voiceHasTime) ({}) else timeContent,
                                    main = { Column { MessageContent(timeContent) } }
                                )
                            }
                        }
                        // Waiting / failed delivery to the other server sits under the bubble.
                        if (delivery != null && delivery.second != "delivered") {
                            com.cove.chat.ui.components.DeliveryStatusLine(
                                domain = delivery.first, state = delivery.second, error = m.deliveryError, modifier = Modifier.padding(top = 2.dp)
                            )
                        }
                    }
                }
            }
        }
    }

    // The outer box never moves: it carries the selected / jump / mention washes edge to edge, so the highlight stays
    // put (and adjacent selected rows join into one band) while the content slides, and it owns the drag so the
    // finger's position is not measured against a box that moves under it.
    Box(
        Modifier
            .fillMaxWidth()
            .background(if (selected) primary.copy(alpha = 0.16f) else flash)
            .then(
                if (!mentionsMe) Modifier else Modifier.drawBehind {
                    drawRect(MENTION_ROW_COLOR.copy(alpha = 0.12f))
                    val bar = 3.dp.toPx()
                    val x = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - bar else 0f
                    drawRect(MENTION_ROW_COLOR, topLeft = androidx.compose.ui.geometry.Offset(x, 0f), size = androidx.compose.ui.geometry.Size(bar, size.height))
                }
            )
            .then(
                // No swipe while picking messages: a tap toggles, a drag would only fight the selection.
                if (selecting) Modifier else Modifier.pointerInput(sign, trigger) {
                    detectHorizontalDragGestures(
                        onDragStart = { crossed = false },
                        onDragEnd = {
                            val action = SwipeLogic.action(swipe.floatValue, trigger, sign)
                            crossed = false
                            swipeScope.launch {
                                when (action) {
                                    SwipeLogic.Action.Reply -> onReply()
                                    SwipeLogic.Action.Forward -> onForward()
                                    SwipeLogic.Action.None -> Unit
                                }
                                androidx.compose.animation.core.animate(swipe.floatValue, 0f, animationSpec = androidx.compose.animation.core.spring(stiffness = androidx.compose.animation.core.Spring.StiffnessMedium)) { v, _ -> swipe.floatValue = v }
                            }
                        },
                        onDragCancel = {
                            crossed = false
                            swipeScope.launch { androidx.compose.animation.core.animate(swipe.floatValue, 0f) { v, _ -> swipe.floatValue = v } }
                        }
                    ) { change, drag ->
                        change.consume()
                        val next = SwipeLogic.next(swipe.floatValue, drag, maxDrag)
                        swipe.floatValue = next
                        // One tick per crossing of the point where letting go triggers reply / forward.
                        val over = SwipeLogic.isPast(next, trigger)
                        if (SwipeLogic.crossedUp(crossed, over)) haptic.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.LongPress)
                        crossed = over
                    }
                }
            )
    ) {
    SwipeIndicator(swipe.floatValue, trigger, sign, Modifier.matchParentSize())
    if (!bubbles) Box(
        Modifier
            .fillMaxWidth()
            .offset { androidx.compose.ui.unit.IntOffset(swipe.floatValue.toInt(), 0) }
            .combinedClickable(onClick = onTap, onLongClick = onLongPress)
            .padding(horizontal = 16.dp, vertical = if (showHeader) 6.dp else 1.dp)
    ) {
        Row(Modifier.fillMaxWidth()) {
            Box(Modifier.width(42.dp)) {
                if (selecting) SelectCheck(selected, Modifier.padding(top = 2.dp)) else if (showHeader) UserAvatar(m.senderId, size = 32.dp, avatarId = avatarId)
            }
            Column(Modifier.weight(1f)) {
                if (showHeader) {
                    Row(Modifier.clickable(onClick = onOpenSender), verticalAlignment = Alignment.Bottom) {
                        Text(author, color = c.textPrimary, fontSize = CoveType.body.fontSize, fontWeight = FontWeight.Bold)
                        if (isBot) { Spacer(Modifier.width(6.dp)); com.cove.chat.ui.components.BotBadge(Modifier.align(Alignment.CenterVertically), parent = botParent, verified = botVerified) }
                        if (remoteDomain != null) { Spacer(Modifier.width(6.dp)); com.cove.chat.ui.components.RemoteBadge(remoteDomain, Modifier.align(Alignment.CenterVertically)) }
                        Spacer(Modifier.width(8.dp))
                        Text(com.cove.chat.ui.components.ltr(m.timeLabel()), color = c.textMuted, fontSize = CoveType.caption.fontSize)
                    }
                }
                if (m.replyToId != null) {
                    // Same look as the composer's reply strip; tapping jumps to the original.
                    Row(
                        Modifier
                            .padding(vertical = 3.dp)
                            .height(androidx.compose.foundation.layout.IntrinsicSize.Min)
                            .clip(CoveShapes.md)
                            .background(c.card)
                            .clickable(onClick = onQuoteClick)
                            .padding(end = 12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(Modifier.width(3.dp).fillMaxHeight().background(MaterialTheme.colorScheme.primary))
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.padding(vertical = 6.dp)) {
                            Text(quotedAuthor ?: "Original message", color = MaterialTheme.colorScheme.primary, fontSize = CoveType.caption.fontSize, fontWeight = FontWeight.Bold, maxLines = 1, style = CoveTextStyle.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Content))
                            Text(quoted?.let { quoteOf(it) } ?: "Tap to find the original", color = c.textMuted, fontSize = CoveType.caption.fontSize, maxLines = 1, overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Content))
                        }
                    }
                }
                MessageContent()
                if (delivery != null && !(delivery.second == "delivered" && plainTextFlow && !cardOnly)) {
                    com.cove.chat.ui.components.DeliveryStatusLine(
                        domain = delivery.first, state = delivery.second, error = m.deliveryError,
                        modifier = Modifier.padding(top = 2.dp).then(stay)
                    )
                }
                // Files, voice notes and the like have no text line to carry the ticks: they get a row of their own.
                if (ownStatus && (!plainTextFlow || cardOnly)) OwnStatus(seen, onOpenSeen, Modifier.padding(top = 2.dp).then(stay))
                ReactionChips(m.reactions, onToggleReaction, onShowWho, messageId = m.id)
            }
        }
    } else BubbleContent()
    }
}

/** Accent of a message that mentions you (same amber as the chat-list "@" badge). */
private val MENTION_ROW_COLOR = Color(0xFFD9822B)

/** The round tick shown at the start of every row while selecting: filled with a check once the message is picked. */
@Composable
private fun SelectCheck(selected: Boolean, modifier: Modifier = Modifier) {
    val primary = MaterialTheme.colorScheme.primary
    val c = CoveTheme.extendedColors
    Box(
        modifier.size(24.dp).clip(CircleShape)
            .background(if (selected) primary else Color.Transparent)
            .border(2.dp, if (selected) primary else c.textMuted, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        if (selected) Icon(CoveStyledIcons.Check, "Selected", tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(16.dp))
    }
}

/**
 * Replaces the chat header while messages are selected (Telegram style): close, the count, then only the actions
 * that fit the selection (see [selectionActions]): reply and edit for one message, copy and forward for text, delete
 * only when every selected message may be deleted.
 */
@Composable
private fun SelectionBar(
    count: Int,
    actions: SelectionActions,
    me: String,
    onClose: () -> Unit,
    onReply: () -> Unit,
    onCopy: () -> Unit,
    onForward: () -> Unit,
    onSave: (() -> Unit)?,
    onEdit: () -> Unit,
    onDelete: () -> Unit
) {
    val c = CoveTheme.extendedColors
    Row(Modifier.fillMaxWidth().height(56.dp).padding(end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        CoveIconButton(CoveStyledIcons.Close, "Cancel selection", onClose, size = 48.dp, iconSize = 24.dp)
        Text(
            if (count == 1) "1 selected" else "$count selected", color = c.textPrimary, fontSize = CoveType.body.fontSize,
            fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).padding(start = 4.dp)
        )
        if (actions.canReply) CoveIconButton(CoveStyledIcons.Reply, "Reply", onReply, iconSize = 21.dp)
        if (actions.canEdit(me)) CoveIconButton(CoveStyledIcons.Edit, "Edit", onEdit, iconSize = 21.dp)
        if (actions.canCopy) CoveIconButton(CoveStyledIcons.Copy, "Copy", onCopy, iconSize = 21.dp)
        if (actions.canForward) CoveIconButton(CoveStyledIcons.Forward, "Forward", onForward, iconSize = 21.dp)
        if (onSave != null && actions.canSave) CoveIconButton(CoveStyledIcons.Bookmark, "Save", onSave, iconSize = 21.dp)
        if (actions.canDelete(me)) CoveIconButton(CoveStyledIcons.Trash, "Delete", onDelete, iconSize = 21.dp, tint = MaterialTheme.colorScheme.error)
    }
}

/** The message's text with the system's own selection handles, for copying a part of it. Hidden text is not in it. */
@Composable
private fun SelectTextDialog(source: String, onDismiss: () -> Unit) {
    val text = com.cove.chat.ui.components.selectableText(source)
    com.cove.chat.ui.components.CoveDialog(onDismiss = onDismiss, title = "Select text", size = com.cove.chat.ui.components.DialogSize.Md) {
        androidx.compose.foundation.text.selection.SelectionContainer {
            androidx.compose.material3.Text(
                text, color = CoveTheme.extendedColors.textPrimary, fontSize = 16.sp, lineHeight = 22.sp,
                style = com.cove.chat.ui.theme.CoveTextStyle.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Content),
                modifier = Modifier.fillMaxWidth().heightIn(max = 360.dp).verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp)
            )
        }
    }
}
