package com.cove.chat.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.cove.chat.CoveApp
import com.cove.chat.data.model.UserSummary
import com.cove.chat.sos.SosContact
import com.cove.chat.sos.SosFlowRequest
import com.cove.chat.sos.SosLogic
import com.cove.chat.sos.SosManager
import com.cove.chat.sos.SosNotifier
import com.cove.chat.sos.SosSettings
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveSwitchRow
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.launch

// Settings > Safety: what SOS does and does not do, the emergency contacts, the requests others sent me, the local
// emergency number, what is shared, full-screen alerts (Android 14+) and the Send SOS button. Matches `sos-settings.png`.

@Composable
internal fun SafetySettings() {
    val c = CoveTheme.extendedColors
    val red = SosPalette.red()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = CoveApp.instance.preferencesManager
    val contacts by SosManager.contacts.collectAsState()
    val requests by SosManager.requests.collectAsState()
    val settings by SosManager.settings.collectAsState()
    val loaded by SosManager.loaded.collectAsState()
    var addOpen by remember { mutableStateOf(false) }
    var number by remember(settings.emergencyNumber) { mutableStateOf(settings.emergencyNumber) }
    var note by remember { mutableStateOf(prefs.sosNote) }
    var busyId by remember { mutableStateOf<String?>(null) }
    // The full-screen permission is read again each time the person comes back from the system page.
    var resumes by remember { mutableIntStateOf(0) }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val obs = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) resumes++ }
        owner.lifecycle.addObserver(obs)
        onDispose { owner.lifecycle.removeObserver(obs) }
    }
    LaunchedEffect(Unit) { SosManager.refresh(context) }
    fun toast(text: String) = I18nToast.make(context, text, Toast.LENGTH_SHORT).show()

    Column(verticalArrangement = Arrangement.spacedBy(24.dp)) {
        Text("If you are in trouble, SOS tells the people below where you are. It does not call emergency services.", color = c.textMuted, fontSize = 15.sp)

        Column {
            GroupLabel("What SOS does")
            FieldGroup {
                InfoRow(CoveStyledIcons.Check, c.success, "Sends your live location and your message to the people who agreed, for 1 hour at a time.")
                GroupDivider()
                InfoRow(CoveStyledIcons.Check, c.success, "Rings on their phone even if they muted your chat.")
                GroupDivider()
                InfoRow(CoveStyledIcons.Close, red, "It never calls emergency services. Call them yourself first if you can.")
            }
        }

        // People who named me their emergency contact.
        if (requests.isNotEmpty()) Column {
            GroupLabel("You are an emergency contact for")
            FieldGroup {
                requests.forEachIndexed { i, r ->
                    if (i > 0) GroupDivider()
                    PersonRow(r, busy = busyId == r.userId) {
                        if (r.accepted) {
                            SmallAction("Stop", enabled = busyId == null) {
                                busyId = r.userId
                                scope.launch { SosManager.leaveRequest(r.userId).onFailure { toast(it.message ?: "Couldn't do that.") }; busyId = null }
                            }
                        } else {
                            SmallAction("Not now", enabled = busyId == null) {
                                busyId = r.userId
                                scope.launch { SosManager.answerRequest(r.userId, false).onFailure { toast(it.message ?: "Couldn't do that.") }; busyId = null }
                            }
                            Spacer(Modifier.width(6.dp))
                            SmallAction("Agree", filled = true, enabled = busyId == null) {
                                busyId = r.userId
                                scope.launch { SosManager.answerRequest(r.userId, true).onFailure { toast(it.message ?: "Couldn't do that.") }; busyId = null }
                            }
                        }
                    }
                }
            }
        }

        Column {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    GroupLabel("Emergency contacts")
                    Text(
                        "Up to 5. Each one has to agree, because your SOS rings even when they muted you.", color = c.textMuted, fontSize = 12.sp,
                        modifier = Modifier.padding(start = Spacing.xs, bottom = 8.dp)
                    )
                }
                if (contacts.size < SosLogic.MAX_CONTACTS) CoveButton("Add", { addOpen = true }, size = ButtonSize.Sm, variant = ButtonVariant.Secondary)
            }
            FieldGroup {
                if (contacts.isEmpty()) Text(
                    if (loaded) "No emergency contacts yet." else "Loading…", color = c.textMuted, fontSize = 14.sp,
                    modifier = Modifier.padding(horizontal = Spacing.md, vertical = 14.dp)
                )
                contacts.forEachIndexed { i, ct ->
                    if (i > 0) GroupDivider()
                    PersonRow(ct, busy = busyId == ct.userId) {
                        CoveIconButton(CoveStyledIcons.Trash, t("Remove {name}").replace("{name}", ct.username), {
                            busyId = ct.userId
                            scope.launch { SosManager.removeContact(ct.userId).onFailure { toast(it.message ?: "Couldn't do that.") }; busyId = null }
                        }, size = 36.dp, iconSize = 18.dp)
                    }
                }
            }
        }

        Column {
            GroupLabel("Message sent with your SOS")
            GrowingCountedField(note, { note = SosLogic.cleanNote(it); prefs.sosNote = note }, SosLogic.MAX_NOTE, "I need help. This is my live location.")
        }

        Column {
            GroupLabel("Emergency number")
            FieldGroup {
                GroupInputRow("Number", number, { number = SosLogic.cleanNumber(it) }, placeholder = "For example 112")
                GroupDivider()
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                    Text("Shown on the SOS screen so you can call it yourself.", color = c.textMuted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    CoveButton("Save", {
                        SosManager.saveSettings(settings.copy(emergencyNumber = number.trim())) { r ->
                            r.fold({ toast("Saved") }, { toast(it.message ?: "Couldn't save.") })
                        }
                    }, size = ButtonSize.Sm, enabled = number.trim() != settings.emergencyNumber)
                }
            }
        }

        Column {
            GroupLabel("What SOS shares")
            FieldGroup {
                Column(Modifier.padding(horizontal = Spacing.md, vertical = 6.dp)) {
                    CoveSwitchRow(
                        "My phone number", settings.sharePhone,
                        caption = "So they can call you. From My Account > Contact details."
                    ) { on ->
                        SosManager.saveSettings(SosSettings(settings.emergencyNumber, on)) { r -> r.onFailure { toast(it.message ?: "Couldn't save.") } }
                    }
                }
            }
        }

        if (android.os.Build.VERSION.SDK_INT >= 34) {
            val allowed = remember(resumes) { SosNotifier.canFullScreen(context) }
            Column {
                GroupLabel("Alerts from others")
                FieldGroup {
                    Column(Modifier.padding(horizontal = Spacing.md, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(if (allowed) "Full-screen alerts are on" else "Full-screen alerts are off", color = c.textPrimary, fontWeight = FontWeight.Medium, fontSize = 15.sp)
                        Text(
                            if (allowed) "When someone who named you sends an SOS, it opens over the lock screen."
                            else "To show someone's SOS over the lock screen, allow full-screen alerts for Cove. Until then it shows as a pop-up that rings.",
                            color = c.textMuted, fontSize = 13.sp
                        )
                        if (!allowed) CoveButton("Allow full-screen alerts", {
                            SosNotifier.fullScreenSettings(context)?.let { runCatching { context.startActivity(it) } }
                        }, size = ButtonSize.Sm, variant = ButtonVariant.Secondary)
                    }
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CoveButton("Send SOS", { SosFlowRequest.open = true }, Modifier.fillMaxWidth(), containerColor = red, contentColor = SosPalette.onRed())
            Text("You will hold a button for 2 seconds, then have 5 seconds to cancel. Nothing is sent before that.", color = c.textMuted, fontSize = 12.sp)
        }
    }

    if (addOpen) AddContactSheet(existing = contacts.map { it.userId }.toSet(), onDismiss = { addOpen = false }) { user ->
        scope.launch {
            SosManager.addContact(user.id).fold(
                onSuccess = { addOpen = false; toast(t("Asked {name}. They have to agree first.").replace("{name}", user.username)) },
                onFailure = { toast(it.message ?: "Couldn't add that person.") }
            )
        }
    }
}

@Composable
private fun InfoRow(icon: ImageVector, tint: Color, text: String) {
    val c = CoveTheme.extendedColors
    Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.md, vertical = 12.dp), verticalAlignment = Alignment.Top) {
        Icon(icon, null, tint = tint, modifier = Modifier.padding(top = 2.dp).size(18.dp))
        Spacer(Modifier.width(12.dp))
        Text(text, color = c.textPrimary, fontSize = 14.sp)
    }
}

/** One person: avatar, name, the Waiting / Agreed state (an icon and words), and [trailing] actions. */
@Composable
private fun PersonRow(contact: SosContact, busy: Boolean, trailing: @Composable () -> Unit) {
    val c = CoveTheme.extendedColors
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = Spacing.md, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        UserAvatar(contact.userId, size = 32.dp, avatarId = contact.avatarId)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(contact.username, color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(if (contact.accepted) CoveStyledIcons.Check else CoveStyledIcons.Clock, null, tint = if (contact.accepted) c.success else c.textMuted, modifier = Modifier.size(13.dp))
                Spacer(Modifier.width(4.dp))
                Text(
                    if (contact.accepted) "Agreed" else t("Waiting for {name}").replace("{name}", contact.username),
                    color = if (contact.accepted) c.success else c.textMuted, fontSize = 13.sp, maxLines = 1
                )
            }
        }
        if (busy) androidx.compose.material3.CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(20.dp)) else trailing()
    }
}

@Composable
private fun SmallAction(label: String, filled: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    CoveButton(label, onClick, size = ButtonSize.Sm, variant = if (filled) ButtonVariant.Default else ButtonVariant.Secondary, enabled = enabled)
}

/** Pick a friend (or type a username on this server) to ask. The person must agree before anything can reach them. */
@Composable
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
private fun AddContactSheet(existing: Set<String>, onDismiss: () -> Unit, onPick: (UserSummary) -> Unit) {
    val c = CoveTheme.extendedColors
    val api = CoveApp.instance.apiClient
    val me = CoveApp.instance.preferencesManager.userId
    var friends by remember { mutableStateOf<List<UserSummary>?>(null) }
    var query by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<UserSummary?>(null) }
    var looking by remember { mutableStateOf(false) }
    var notFound by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) {
        api.getRelationships().onSuccess { list -> friends = list.filter { it.type == "friend" }.mapNotNull { it.user }.filter { !it.isBot && !it.isRemote } }
            .onFailure { friends = emptyList() }
    }
    val q = query.trim().lowercase()
    val shown = friends.orEmpty().filter { it.id != me && it.id !in existing && (q.isEmpty() || it.username.lowercase().contains(q)) }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = c.popover, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Spacing.md)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.lg), verticalAlignment = Alignment.CenterVertically) {
                Text("Add an emergency contact", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, modifier = Modifier.weight(1f))
                CoveIconButton(CoveStyledIcons.Close, "Close", onDismiss, size = 36.dp, iconSize = 20.dp)
            }
            Text("They get a request in your chat and have to agree before your SOS can reach them.", color = c.textMuted, fontSize = 13.sp, modifier = Modifier.padding(horizontal = Spacing.lg, vertical = 4.dp))
            CoveTextField(query, { query = it; found = null; notFound = false }, Modifier.fillMaxWidth().padding(horizontal = Spacing.lg, vertical = Spacing.sm), placeholder = "Search friends or type a username")
            LazyColumn(Modifier.heightIn(max = 420.dp)) {
                items(shown, key = { it.id }) { u ->
                    Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { onPick(u) }.padding(horizontal = Spacing.lg, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        UserAvatar(u.id, size = 36.dp, avatarId = u.avatarId)
                        Spacer(Modifier.width(12.dp))
                        Text(u.username, color = c.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    }
                }
                if (friends == null) item { Text("Loading…", color = c.textMuted, fontSize = 14.sp, modifier = Modifier.padding(Spacing.lg)) }
                else if (shown.isEmpty() && found == null) item {
                    Column(Modifier.padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(if (notFound) "No one with that username." else "No friends match.", color = c.textMuted, fontSize = 14.sp)
                        if (q.isNotEmpty()) CoveButton("Look up this username", {
                            looking = true
                            scope.launch {
                                api.userLookup(query.trim()).fold({ found = it; notFound = false }, { found = null; notFound = true })
                                looking = false
                            }
                        }, size = ButtonSize.Sm, variant = ButtonVariant.Secondary, loading = looking)
                    }
                }
                found?.let { u ->
                    item {
                        Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { if (u.id != me && u.id !in existing && !u.isRemote && !u.isBot) onPick(u) }.padding(horizontal = Spacing.lg, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            UserAvatar(u.id, size = 36.dp, avatarId = u.avatarId)
                            Spacer(Modifier.width(12.dp))
                            Text(u.username, color = c.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                }
            }
        }
    }
}
