package com.cove.chat.ui.screens

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import com.cove.chat.ui.components.enterFrom
import com.cove.chat.ui.components.rememberBump
import com.cove.chat.ui.components.slidingMarker
import com.cove.chat.ui.theme.Motion
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.Folder
import com.cove.chat.data.model.FolderChange
import com.cove.chat.data.model.FolderRules
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.ChannelAvatar
import com.cove.chat.ui.components.CoveBadge
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.FieldLabel
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.foldForSearch
import com.cove.chat.ui.components.mirrorInRtl
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.material3.Text as PlainText

// Folder names and chat names are the person's own words: they use PlainText, which never translates.

@Composable
private fun folderIcon(icon: String): ImageVector = when (icon) {
    "home" -> CoveStyledIcons.Home
    "laptop" -> CoveStyledIcons.Laptop
    "star" -> CoveStyledIcons.Star
    "users" -> CoveStyledIcons.Users
    "bot" -> CoveStyledIcons.Bot
    "music" -> CoveStyledIcons.Music
    "plane" -> CoveStyledIcons.Plane
    "dumbbell" -> CoveStyledIcons.Dumbbell
    else -> CoveStyledIcons.Folder
}

/** The editor: [folder] is null for a new one, which may start with a chat already ticked. */
data class FolderEditorTarget(val folder: Folder?, val preselected: String? = null)

/** What is open (editor, picker) and the actions shared by the tabs, the picker and the editor. */
@Stable
class FolderUi(private val scope: CoroutineScope, private val toast: (String) -> Unit) {
    var editor by mutableStateOf<FolderEditorTarget?>(null)
    var picking by mutableStateOf<String?>(null)
    val snackbar = SnackbarHostState()

    fun pickFor(ch: Channel) { picking = ch.id }

    fun change(c: FolderChange) { CoveApp.instance.folderStore.change(c, toast) }

    fun delete(folder: Folder, index: Int) {
        change(FolderChange.Delete(folder.id))
        scope.launch {
            val answer = snackbar.showSnackbar(t("Folder deleted"), actionLabel = t("Undo"), duration = SnackbarDuration.Long)
            if (answer == SnackbarResult.ActionPerformed) change(FolderChange.Restore(folder, index))
        }
    }
}

@Composable
fun rememberFolderUi(): FolderUi {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current.applicationContext
    return remember { FolderUi(scope) { I18nToast.make(context, it, android.widget.Toast.LENGTH_SHORT).show() } }
}

@Composable
fun FolderSnackbar(ui: FolderUi, modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    SnackbarHost(ui.snackbar, modifier) {
        Snackbar(it, Modifier.enterFrom(active = true, dy = 24.dp, from = 0.97f, ms = Motion.SLOW), containerColor = c.card, contentColor = c.textPrimary, actionColor = MaterialTheme.colorScheme.primary)
    }
}

/** A sideways swipe over the list goes to the next or previous tab. */
@Composable
fun Modifier.swipeTabs(keys: List<String>, current: String, rtl: Boolean, onSelect: (String) -> Unit): Modifier {
    val latest by rememberUpdatedState(Triple(keys, current, onSelect))
    return pointerInput(rtl) {
        var dx = 0f
        detectHorizontalDragGestures(
            onDragStart = { dx = 0f },
            onDragEnd = {
                val (k, now, select) = latest
                val next = FolderLogic.swipeTarget(k, now, dx, 72.dp.toPx(), rtl)
                if (next != now) select(next)
            }
        ) { _, amount -> dx += amount }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Tab(
    label: String,
    translate: Boolean,
    selected: Boolean,
    badge: Int,
    onClick: () -> Unit,
    onLongClick: (() -> Unit)? = null,
    /** A plain number after the label, in place of the badge. */
    count: Int = 0
) {
    val c = CoveTheme.extendedColors
    val color by animateColorAsState(if (selected) c.textPrimary else c.textMuted, tween(Motion.FAST), label = "tabColor")
    val bump = rememberBump(badge)
    Column(
        Modifier.width(IntrinsicSize.Max).combinedClickable(role = Role.Tab, onClick = onClick, onLongClick = onLongClick)
    ) {
        Row(Modifier.height(40.dp).padding(horizontal = Spacing.md), verticalAlignment = Alignment.CenterVertically) {
            PlainText(
                (if (translate) t(label) else label) + if (count > 0) " $count" else "", color = color, style = CoveType.label, fontWeight = FontWeight.Medium,
                maxLines = 1, softWrap = false
            )
            if (badge > 0) {
                Spacer(Modifier.width(6.dp))
                CoveBadge(badge, bump)
            }
        }
        // Room for the row's sliding marker.
        Spacer(Modifier.height(2.dp))
    }
}

/** All, Direct, Groups and the folders in one scrollable row; a long press on a folder edits, moves or deletes it. */
@Composable
fun FolderTabs(
    ui: FolderUi,
    channels: List<Channel>,
    folders: List<Folder>,
    selected: String,
    now: Long,
    ready: Boolean,
    onSelect: (String) -> Unit
) {
    val state = rememberLazyListState()
    val keys = FolderLogic.tabKeys(folders)
    LaunchedEffect(selected) {
        val i = keys.indexOf(selected)
        val info = state.layoutInfo
        val shown = info.visibleItemsInfo.firstOrNull { it.index == i }
        if (i >= 0 && (shown == null || shown.offset < 0 || shown.offset + shown.size > info.viewportEndOffset)) state.animateScrollToItem(i)
    }
    val badges = remember(channels, folders, now) {
        keys.associateWith { FolderLogic.badge(FolderLogic.tabChats(channels, it, folders), now) }
    }
    var menuFor by remember { mutableStateOf<String?>(null) }
    LazyRow(
        Modifier.fillMaxWidth().padding(horizontal = Spacing.xs).slidingMarker(state, keys.indexOf(selected), MaterialTheme.colorScheme.primary),
        state = state
    ) {
        items(listOf(FolderLogic.ALL to "All", FolderLogic.DIRECT to "Direct", FolderLogic.GROUPS to "Groups"), key = { it.first }) { (key, label) ->
            Tab(label, true, selected == key, badges[key] ?: 0, { onSelect(key) })
        }
        itemsIndexed(folders, key = { _, f -> f.id }) { index, folder ->
            Box {
                Tab(folder.name, false, selected == folder.id, badges[folder.id] ?: 0, { onSelect(folder.id) }, onLongClick = { menuFor = folder.id })
                DropdownMenu(expanded = menuFor == folder.id, onDismissRequest = { menuFor = null }) {
                    @Composable
                    fun item(label: String, icon: ImageVector, mirror: Boolean = false, action: () -> Unit) = DropdownMenuItem(
                        text = { Text(label) },
                        leadingIcon = { Icon(icon, null, modifier = Modifier.size(18.dp).then(if (mirror) Modifier.mirrorInRtl() else Modifier)) },
                        onClick = { menuFor = null; action() }
                    )
                    item("Edit folder", CoveStyledIcons.Edit) { ui.editor = FolderEditorTarget(folder) }
                    if (index > 0) item("Move earlier", CoveStyledIcons.ArrowLeft, mirror = true) { ui.change(FolderChange.Move(folder.id, -1)) }
                    if (index < folders.lastIndex) item("Move later", CoveStyledIcons.ArrowRight, mirror = true) { ui.change(FolderChange.Move(folder.id, 1)) }
                    item("Delete folder", CoveStyledIcons.Trash) { ui.delete(folder, index) }
                }
            }
        }
        if (ready && folders.size < FolderRules.MAX_FOLDERS) {
            item(key = "new-folder") {
                CoveIconButton(CoveStyledIcons.Plus, "New folder", { ui.editor = FolderEditorTarget(null) }, size = 42.dp)
            }
        }
    }
}

@Composable
fun UnreadFilterRow(unreadOnly: Boolean, unread: Int, onChange: (Boolean) -> Unit) {
    val state = rememberLazyListState()
    LazyRow(
        Modifier.fillMaxWidth().padding(horizontal = Spacing.xs).padding(bottom = Spacing.xs)
            .slidingMarker(state, if (unreadOnly) 1 else 0, MaterialTheme.colorScheme.primary),
        state = state
    ) {
        item { Tab("All", true, !unreadOnly, 0, { onChange(false) }) }
        item { Tab("Unread", true, unreadOnly, 0, { onChange(true) }, count = unread) }
    }
}

@Composable
fun EmptyListNote(text: String) {
    Text(text, color = CoveTheme.extendedColors.textMuted, style = CoveType.label, modifier = Modifier.padding(Spacing.lg))
}

@Composable
private fun ChatPickRow(ch: Channel, me: String?, checked: Boolean, onToggle: () -> Unit) {
    val name = ch.displayName(me)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(role = Role.Checkbox, onClick = onToggle).padding(horizontal = Spacing.lg),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (ch.isDirectMessage) {
            val other = ch.members.firstOrNull { it != me } ?: ch.id
            UserAvatar(other, size = 32.dp, avatarId = ch.memberAvatars[other])
        } else {
            ChannelAvatar(ch.id, name, ch.avatarId, size = 32.dp, saved = ch.isSaved)
        }
        Spacer(Modifier.width(Spacing.md))
        PlainText(
            name, color = CoveTheme.extendedColors.textPrimary, style = CoveType.body, maxLines = 1,
            overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f)
        )
        Checkbox(checked = checked, onCheckedChange = null)
    }
}

/** "Add to folder": every folder with a tick, and "New folder". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FolderPickSheet(ui: FolderUi, channelId: String, folders: List<Folder>) {
    val c = CoveTheme.extendedColors
    ModalBottomSheet(
        onDismissRequest = { ui.picking = null },
        containerColor = c.card,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Spacing.md)) {
            Text("Add to folder", color = c.textPrimary, style = CoveType.title, modifier = Modifier.padding(horizontal = Spacing.xl, vertical = Spacing.sm))
            @Composable
            fun row(icon: ImageVector, ticked: Boolean, role: Role, onClick: () -> Unit, label: @Composable (Modifier) -> Unit) = Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(role = role, onClick = onClick).padding(horizontal = Spacing.xl),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(icon, null, tint = c.textMuted, modifier = Modifier.size(22.dp))
                Spacer(Modifier.width(Spacing.lg))
                label(Modifier.weight(1f))
                if (ticked) Icon(CoveStyledIcons.Check, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
            }
            LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)) {
                items(folders, key = { it.id }) { f ->
                    val inIt = channelId in f.channelIds
                    row(folderIcon(f.icon), inIt, Role.Checkbox, { ui.change(FolderChange.SetChat(f.id, channelId, !inIt)) }) {
                        PlainText(f.name, color = c.textPrimary, style = CoveType.body, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = it)
                    }
                }
            }
            if (folders.size < FolderRules.MAX_FOLDERS) {
                row(CoveStyledIcons.Plus, false, Role.Button, { ui.picking = null; ui.editor = FolderEditorTarget(null, channelId) }) {
                    Text("New folder", color = c.textPrimary, style = CoveType.body, modifier = it)
                }
            }
        }
    }
}

/** Name, icon, chats and place of one folder; the same dialog makes a new one. */
@Composable
private fun FolderEditor(ui: FolderUi, target: FolderEditorTarget, channels: List<Channel>, folders: List<Folder>, me: String?) {
    val c = CoveTheme.extendedColors
    val original = target.folder
    var name by remember { mutableStateOf(original?.name.orEmpty()) }
    var icon by remember { mutableStateOf(original?.icon ?: FolderRules.DEFAULT_ICON) }
    var chosen by remember { mutableStateOf(original?.channelIds?.toSet() ?: setOfNotNull(target.preselected)) }
    var move by remember { mutableStateOf(0) }
    var query by remember { mutableStateOf("") }
    val all = remember(channels) { ChatListLogic.mainList(channels) + ChatListLogic.archivedList(channels) }
    val shown = remember(all, query) {
        val q = foldForSearch(query.trim())
        if (q.isEmpty()) all else all.filter { q in foldForSearch(it.displayName(me)) }
    }
    val index = folders.indexOfFirst { it.id == original?.id }
    val place = index + move

    fun close() { ui.editor = null }
    fun save() {
        val trimmed = name.trim()
        // Keeps the list's order for newly ticked chats.
        val ids = all.map { it.id }.filter { it in chosen }
        ui.change(
            if (original == null) FolderChange.Add(Folder(java.util.UUID.randomUUID().toString(), trimmed, icon, ids))
            else FolderChange.Edit(
                original.id,
                name = trimmed.takeIf { it != original.name },
                icon = icon.takeIf { it != original.icon },
                added = ids.filter { it !in original.channelIds },
                removed = original.channelIds.filter { it !in chosen }.toSet(),
                move = move
            )
        )
        close()
    }

    CoveDialog(
        onDismiss = ::close,
        title = if (original == null) "New folder" else "Edit folder",
        footer = {
            if (original != null && index >= 0) {
                CoveButton("Delete folder", { close(); ui.delete(folders[index], index) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, contentColor = MaterialTheme.colorScheme.error)
                Spacer(Modifier.weight(1f))
            }
            CoveButton("Cancel", ::close, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            CoveButton("Save", ::save, size = ButtonSize.Sm, enabled = FolderRules.validName(name) && chosen.size <= FolderRules.MAX_CHATS)
        }
    ) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = (LocalConfiguration.current.screenHeightDp * 0.6f).dp)) {
            item(key = "fields") {
                Column(Modifier.padding(Spacing.lg)) {
                    FieldLabel("Name")
                    CoveTextField(name, { if (it.codePointCount(0, it.length) <= FolderRules.MAX_NAME) name = it })
                    Spacer(Modifier.height(Spacing.lg))
                    FieldLabel("Icon")
                    Row(Modifier.fillMaxWidth()) {
                        FolderRules.ICONS.forEach { key ->
                            val on = key == icon
                            val label = t(key.replaceFirstChar { it.uppercase() })
                            Box(
                                Modifier.weight(1f).height(40.dp).clip(CoveShapes.inset)
                                    .background(if (on) MaterialTheme.colorScheme.primary.copy(alpha = 0.2f) else Color.Transparent)
                                    .then(if (on) Modifier.border(1.dp, MaterialTheme.colorScheme.primary, CoveShapes.inset) else Modifier)
                                    .clickable(role = Role.RadioButton) { icon = key }
                                    .semantics { contentDescription = label },
                                contentAlignment = Alignment.Center
                            ) { Icon(folderIcon(key), null, tint = if (on) MaterialTheme.colorScheme.primary else c.textMuted, modifier = Modifier.size(20.dp)) }
                        }
                    }
                    if (index >= 0 && folders.size > 1) {
                        Spacer(Modifier.height(Spacing.lg))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Position", color = c.textPrimary, style = CoveType.label, modifier = Modifier.weight(1f))
                            CoveIconButton(CoveStyledIcons.ArrowLeft, "Move earlier", { move-- }, Modifier.mirrorInRtl(), enabled = place > 0)
                            PlainText("${place + 1} / ${folders.size}", color = c.textMuted, style = CoveType.label, modifier = Modifier.widthIn(min = 48.dp).padding(horizontal = Spacing.sm))
                            CoveIconButton(CoveStyledIcons.ArrowRight, "Move later", { move++ }, Modifier.mirrorInRtl(), enabled = place < folders.lastIndex)
                        }
                    }
                    Spacer(Modifier.height(Spacing.lg))
                    Row {
                        Text("Chats", color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                        Text("${chosen.count { id -> all.any { it.id == id } }} chosen", color = c.textMuted, style = CoveType.label)
                    }
                    Spacer(Modifier.height(Spacing.sm))
                    CoveTextField(query, { query = it }, placeholder = "Search chats")
                }
            }
            if (shown.isEmpty()) item(key = "none") { EmptyListNote("No chats found") }
            items(shown, key = { it.id }) { ch ->
                ChatPickRow(ch, me, ch.id in chosen) { chosen = if (ch.id in chosen) chosen - ch.id else chosen + ch.id }
            }
        }
    }
}

@Composable
fun FolderDialogs(ui: FolderUi, channels: List<Channel>, folders: List<Folder>, me: String?) {
    ui.picking?.let { FolderPickSheet(ui, it, folders) }
    ui.editor?.let { FolderEditor(ui, it, channels, folders, me) }
}
