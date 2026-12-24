package com.cove.chat.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.unit.Dp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.fileMeta
import com.cove.chat.data.model.groupKey
import com.cove.chat.data.outbox.FeedItem
import com.cove.chat.data.outbox.OutBatch
import com.cove.chat.data.outbox.buildFeed
import com.cove.chat.data.outbox.isMedia
import com.cove.chat.share.ShareInbox
import com.cove.chat.ui.components.CoveConfirmDialog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/*
 * The parts of the chat screen that belong to files sent together, kept here: the screen's own function is close to the
 * largest a method may be.
 */

/** The send window, the group viewer and the pictures in motion of one chat. */
class AlbumState {
    var sendRequest by mutableStateOf<SendRequest?>(null)

    /** The row and the message the group viewer is open on. */
    var viewing by mutableStateOf<Pair<String, String>?>(null)
    var discardItem by mutableStateOf<String?>(null)
    var flights by mutableStateOf<Map<String, Flight>>(emptyMap())
    val flightUris = HashMap<String, String>()

    fun album(
        item: FeedItem,
        width: Dp,
        rootOrigin: () -> Offset,
        scope: CoroutineScope,
        context: Context,
        channelId: String
    ): AlbumInfo? {
        if (!item.isAlbum) return null
        val tiles = albumTiles(item.parts, item.batch)
        return AlbumInfo(
            tiles, albumCaption(tiles, item.batch), width, flights.keys,
            onOpen = { tile ->
                val part = tile.message
                val meta = tile.meta
                if (part != null && tile.media) viewing = item.key to part.id
                else if (part != null && meta != null) scope.launch { openAttachment(context, channelId, meta) }
            },
            onRetry = { CoveApp.instance.outbox.retry(it) },
            onDiscard = { discardItem = it },
            onBounds = { id, rect ->
                val flight = flights[id]
                if (flight != null && flight.to == null) flights = flights + (id to flight.copy(to = rect.translate(rootOrigin())))
            }
        )
    }
}

/** The chat's rows: messages, groups and files on their way. */
fun chatFeed(messages: List<Message>, batches: List<OutBatch>, me: String): List<FeedItem> {
    val outbox = CoveApp.instance.outbox
    return buildFeed(messages, batches, me, { it.fileMeta()?.fileId }, if (outbox.hasAliases) outbox::aliasOf else null)
}

/** Another file of a group that is shown, or my own file taking the place it already has: not a new row. */
fun joinsShownRow(m: Message, messages: List<Message>, me: String): Boolean {
    if (m.groupKey?.let { key -> messages.any { it.groupKey == key } } == true) return true
    val fileId = (if (m.type == "file" && m.senderId == me) m.fileMeta()?.fileId else null) ?: return false
    val outbox = CoveApp.instance.outbox
    return outbox.aliasOf(fileId) != null || outbox.batches.value.any { b ->
        b.channelId == m.channelId && (m.groupId != null && b.groupId == m.groupId || b.items.any { it.meta?.fileId == fileId })
    }
}

/** Takes what another app shared once [ready]: files open the send window, text goes to the message box. */
@Composable
fun ShareIntake(channelId: String, ready: Boolean, restricted: () -> Boolean, onFiles: (SendRequest) -> Unit, onText: (String) -> Unit, onRefused: () -> Unit) {
    LaunchedEffect(ShareInbox.target, ready) {
        val shared = ShareInbox.shared ?: return@LaunchedEffect
        if (ShareInbox.target != channelId || !ready) return@LaunchedEffect
        ShareInbox.clear()
        when {
            restricted() -> onRefused()
            shared.uris.isNotEmpty() -> onFiles(SendRequest(shared.uris, asDocument = false, caption = shared.text))
            else -> onText(shared.text)
        }
    }
}

class FilePickers(val media: () -> Unit, val audio: () -> Unit, val file: () -> Unit)

/** The three attachment pickers, each taking several files. */
@Composable
fun rememberFilePickers(onPicked: (List<Uri>, asPhoto: Boolean) -> Unit): FilePickers {
    val latest by rememberUpdatedState(onPicked)
    val media = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia()) { latest(it, true) }
    // OpenDocument takes several MIME filters, so Ogg audio reported as application/ogg shows up too.
    val audio = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.OpenMultipleDocuments()) { latest(it, false) }
    val file = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.GetMultipleContents()) { latest(it, false) }
    return FilePickers(
        media = { media.launch(androidx.activity.result.PickVisualMediaRequest(androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageAndVideo)) },
        audio = { audio.launch(arrayOf("audio/*", "application/ogg")) },
        file = { file.launch("*/*") }
    )
}

@Composable
fun AlbumWindows(
    state: AlbumState,
    channelId: String,
    rows: List<FeedItem>,
    keyVersion: Int,
    me: String,
    isAdmin: Boolean,
    canGroup: Boolean,
    onSend: (picked: List<com.cove.chat.data.outbox.Picked>, asOne: Boolean, caption: String) -> Unit,
    onForward: (Message) -> Unit,
    onDelete: (Message) -> Unit
) {
    val reducedMotion = com.cove.chat.ui.theme.rememberReducedMotion()
    state.sendRequest?.let { request ->
        // A sheet draws above the lock screen, so it waits behind it.
        if (!com.cove.chat.security.AppLock.locked) SendSheet(
            request, canGroup = canGroup, onDismiss = { state.sendRequest = null },
            onSend = { files, asOne, caption, rects: Map<String, Rect> ->
                state.sendRequest = null
                if (!reducedMotion) {
                    files.forEach { state.flightUris[it.id] = it.uri }
                    state.flights = rects.filter { (id, _) -> files.any { it.id == id && it.isMedia } }.mapValues { Flight(it.value) }
                }
                onSend(files, asOne, caption)
            }
        )
    }
    state.viewing?.let { (rowKey, startId) ->
        val parts = rows.firstOrNull { it.key == rowKey }?.parts.orEmpty().filter { albumTiles(listOf(it), null).first().media }
        fun rights(m: Message) = selectionActions(listOf(SelectedMessage(m.senderId, m.type)), isAdmin = isAdmin)
        GroupViewer(
            channelId, parts, startId, keyVersion,
            canForward = { rights(it).canForward }, canDelete = { rights(it).canDelete(me) },
            onForward = { state.viewing = null; onForward(it) }, onDelete = onDelete,
            onDismiss = { state.viewing = null }
        )
    }
    state.discardItem?.let { id ->
        CoveConfirmDialog(
            title = "Remove", message = "Remove the file that was not sent?", confirmLabel = "Remove", destructive = true,
            onConfirm = { state.discardItem = null; CoveApp.instance.outbox.discard(id) },
            onDismiss = { state.discardItem = null }
        )
    }
}

/** The pictures on their way from the send window, over the whole chat. */
@Composable
fun AlbumFlights(state: AlbumState) {
    FlightLayer(state.flights, uriOf = { state.flightUris[it] }, onDone = { state.flights = state.flights - it })
}
