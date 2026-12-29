package com.cove.chat.ui.screens

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import androidx.navigation.compose.currentBackStackEntryAsState
import com.cove.chat.CoveApp
import com.cove.chat.data.ChatLink
import com.cove.chat.data.ChatLinkApp
import com.cove.chat.data.ChatLinkResult
import com.cove.chat.data.ChatLinks
import com.cove.chat.data.callQuestion
import com.cove.chat.data.followChatLink
import com.cove.chat.data.model.Channel
import com.cove.chat.data.parseWebChatLink
import com.cove.chat.data.remote.ApiException
import com.cove.chat.data.sameServer
import com.cove.chat.rtc.CallRouter
import com.cove.chat.security.AppLock
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.ltr
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

private fun knownAddresses(): List<String> {
    val app = CoveApp.instance
    return listOf(app.preferencesManager.serverUrl, app.serverFeatures.webAddress.value).filter { it.isNotBlank() }
}

/** A link to a chat on this server, tapped inside the app, opens here; every other link goes where it always went. */
internal class ChatLinkUriHandler(private val browser: UriHandler) : UriHandler {
    override fun openUri(uri: String) {
        val signedIn = !CoveApp.instance.preferencesManager.authToken.isNullOrBlank()
        val link = if (signedIn) parseWebChatLink(uri, knownAddresses()) else null
        if (link != null) ChatLinks.open(link) else browser.openUri(uri)
    }
}

/**
 * Opens the waiting chat link once the person is signed in and unlocked, and shows what there is to say about it.
 * Does nothing at all while no link was opened.
 */
@Composable
internal fun ChatLinkHost(navController: NavController, onOpenCall: (channelId: String, name: String) -> Unit) {
    var active by remember { mutableStateOf<ChatLink?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var shown by remember { mutableStateOf<ChatLinkResult?>(null) }
    if (ChatLinks.pending == null && active == null) return

    val coveApp = CoveApp.instance
    val prefs = coveApp.preferencesManager
    val entry by navController.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val signedIn = !prefs.authToken.isNullOrBlank() && route != null && route != "server" && route != "login"
    val locked = AppLock.locked

    LaunchedEffect(ChatLinks.pending, signedIn, locked) {
        ChatLinks.take(signedIn, locked)?.let {
            shown = null
            active = it
            attempt++
        }
    }
    // Signing out drops what was being shown.
    LaunchedEffect(signedIn) { if (!signedIn) { active = null; shown = null } }

    fun finish() {
        active = null
        shown = null
    }

    fun displayName(chat: Channel) = chat.displayName(prefs.userId)

    val app = remember {
        object : ChatLinkApp {
            override suspend fun ownAddresses(link: ChatLink): List<String> {
                // On a cold start the web client's address may not be known yet.
                if (!sameServer(link.server, knownAddresses()) && coveApp.serverFeatures.webAddress.value.isBlank()) coveApp.apiClient.getVersion()
                return knownAddresses()
            }

            override suspend fun chats() = coveApp.apiClient.getChannels()

            override suspend fun messageGone(channelId: String, messageId: String): Boolean {
                val error = coveApp.apiClient.getMessage(channelId, messageId).exceptionOrNull()
                return error is ApiException && error.status in listOf(400, 403, 404)
            }

            override fun openChat(chat: Channel, messageId: String?) {
                if (messageId != null) PendingMessageJump.target.value = PendingMessageJump.Target(chat.id, messageId)
                val top = navController.currentBackStackEntry
                if (top?.destination?.route?.startsWith("chat/") == true && top.arguments?.getString("channelId") == chat.id) return
                val name = java.net.URLEncoder.encode(chat.displayName(prefs.userId), "UTF-8")
                navController.navigate("chat/${chat.id}/$name") { launchSingleTop = true }
            }

            override fun messageNotHere() {
                I18nToast.make(coveApp, "That message is no longer here.", Toast.LENGTH_LONG).show()
            }

            override fun inCallOf(channelId: String) = (coveApp.webRTCManager as? CallRouter)?.isInCallOf(channelId) == true

            override fun openCall(chat: Channel) = onOpenCall(chat.id, chat.displayName(prefs.userId))
        }
    }

    LaunchedEffect(active, attempt) {
        val link = active ?: return@LaunchedEffect
        shown = null
        val result = followChatLink(link, app)
        if (result is ChatLinkResult.AskCall) {
            // The server tells who is in a call once the socket is up; give it a moment before asking.
            val ws = coveApp.webSocketManager
            withTimeoutOrNull(if (ws.connectionState.replayCache.lastOrNull() == true) 700L else 2500L) { ws.callRosters.first { result.chat.id in it } }
        }
        when (result) {
            ChatLinkResult.Done -> finish()
            is ChatLinkResult.OtherServer -> {
                I18nToast.make(coveApp, t("This link is for another server: {host}").replace("{host}", ltr(result.host)), Toast.LENGTH_LONG).show()
                finish()
            }
            else -> shown = result
        }
    }

    // A dialog would be drawn over the lock screen.
    if (locked || !signedIn) return
    val c = CoveTheme.extendedColors
    when (val result = shown) {
        ChatLinkResult.NoAccess -> LinkDialog(
            title = "This chat is not available",
            message = "It may have been deleted, or you are not a member. Ask the person who sent the link to add you.",
            confirm = "Open Cove",
            onConfirm = { finish(); navController.popBackStack("channels", inclusive = false) },
            onDismiss = ::finish
        )
        ChatLinkResult.Failed -> LinkDialog(
            title = "Couldn't open the link",
            message = "Check your connection and try again.",
            confirm = "Try again",
            dismiss = "Close",
            onConfirm = { shown = null; attempt++ },
            onDismiss = ::finish
        )
        is ChatLinkResult.AskCall -> {
            val chat = result.chat
            DisposableEffect(chat.id) {
                ChatLinks.askingAbout = chat.id
                onDispose { ChatLinks.askingAbout = null }
            }
            val rosters by coveApp.webSocketManager.callRosters.collectAsState()
            val question = callQuestion(rosters[chat.id].orEmpty(), prefs.userId.orEmpty())
            val name = displayName(chat)
            val dm = chat.isDirectMessage
            val title = when {
                question.start -> if (dm) "Start a call with {name}?" else "Start a call in {name}?"
                else -> if (dm) "Join the call with {name}?" else "Join the call in {name}?"
            }
            val others = question.others.map { id -> chat.memberNames[id] ?: t("Someone") }
            val who = when (others.size) {
                0 -> null
                1 -> t("{a} is in the call")
                2 -> t("{a} and {b} are in the call")
                3 -> t("{a}, {b} and 1 other are in the call")
                else -> t("{a}, {b} and {n} others are in the call").replace("{n}", (others.size - 2).toString())
            }?.replace("{a}", others.getOrElse(0) { "" })?.replace("{b}", others.getOrElse(1) { "" })
            val message = when {
                !question.start -> "You opened a call link. You are not in the call until you join."
                dm -> t("Nobody is in a call here right now. {name} will see that you started one.").replace("{name}", name)
                else -> "Nobody is in a call here right now. The others in this chat will see that you started one."
            }
            LinkDialog(
                title = t(title).replace("{name}", name),
                message = message,
                confirm = if (question.start) "Start call" else "Join call",
                dismiss = "Not now",
                onConfirm = {
                    finish()
                    if (coveApp.webRTCManager.isInCall.value && !app.inCallOf(chat.id)) {
                        I18nToast.make(coveApp, "Leave the call you are in first.", Toast.LENGTH_LONG).show()
                    } else app.openCall(chat)
                },
                onDismiss = ::finish,
                extra = who?.let { line ->
                    {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                                question.others.take(3).forEach { id -> UserAvatar(id, size = 32.dp, avatarId = chat.memberAvatars[id]) }
                            }
                            Text(line, color = c.textPrimary, style = CoveType.label)
                        }
                    }
                }
            )
        }
        else -> Unit
    }
}

@Composable
private fun LinkDialog(
    title: String,
    message: String,
    confirm: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    dismiss: String? = null,
    extra: (@Composable () -> Unit)? = null
) {
    CoveDialog(
        onDismiss = onDismiss, title = title, size = DialogSize.Sm, showClose = false,
        footer = {
            if (dismiss != null) CoveButton(dismiss, onDismiss, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
            CoveButton(confirm, onConfirm, size = ButtonSize.Sm)
        }
    ) {
        Column(Modifier.padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
            extra?.invoke()
            Text(message, color = CoveTheme.extendedColors.textMuted, style = CoveType.body)
        }
    }
}
