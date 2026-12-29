package com.cove.chat.ui.screens

import dev.cove.kit.icons.CoveStyledIcons
import android.net.Uri
import android.widget.Toast
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.AlbumBox
import com.cove.chat.data.model.MAX_PER_GROUP
import com.cove.chat.data.model.albumLayout
import com.cove.chat.data.model.moved
import com.cove.chat.data.outbox.Picked
import com.cove.chat.data.outbox.isMedia
import com.cove.chat.data.outbox.splitTooLarge
import com.cove.chat.ui.components.*
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.Motion
import com.cove.chat.ui.theme.rememberReducedMotion
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import com.cove.chat.ui.theme.CoveTextStyle

/** Files chosen for the send window. [asDocument] sends pictures and videos untouched. */
data class SendRequest(val uris: List<Uri>, val asDocument: Boolean, val caption: String = "")

/** Where each file's box sat on the screen when Send was pressed. */
typealias SendRects = Map<String, Rect>

/** The title: "Send 4 photos", "Send 2 photos as files", "Send 3 files". */
internal fun sendTitle(picked: List<Picked>, lang: String = AppLanguage.code): String {
    val visual = picked.filter { it.mime.startsWith("image/") || it.mime.startsWith("video/") }
    if (visual.size != picked.size && visual.isNotEmpty()) return AppLanguage.translate("Send files")
    val kinds = if (visual.isEmpty()) listOf(GroupKind.File)
    else picked.map { if (it.mime.startsWith("video/")) GroupKind.Video else GroupKind.Photo }
    val words = if (visual.isNotEmpty() && picked.all { it.asDocument }) "Send {what} as files" else "Send {what}"
    return AppLanguage.translate(words).replace("{what}", groupCount(kinds, picked.size, lang))
}

/** The window from the bottom where photos, or several files, are looked over before they go. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SendSheet(
    request: SendRequest,
    /** Null on a server that does not keep groups: there is no switch and files go on their own. */
    canGroup: Boolean,
    onDismiss: () -> Unit,
    onSend: (picked: List<Picked>, asOne: Boolean, caption: String, rects: SendRects) -> Unit
) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val prefs = CoveApp.instance.preferencesManager
    var picked by remember(request) { mutableStateOf<List<Picked>?>(null) }
    var left by remember(request) { mutableStateOf<List<String>>(emptyList()) }
    var asOne by remember { mutableStateOf(prefs.sendAsOne) }
    var field by remember(request) { mutableStateOf(TextFieldValue(request.caption, TextRange(request.caption.length))) }
    val rects = remember { HashMap<String, Rect>() }
    var editing by remember(request) { mutableStateOf<Picked?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(request) {
        val (fits, tooLarge, unread) = withContext(Dispatchers.IO) {
            val all = request.uris.map { describePicked(context, it, request.asDocument) }
            val (ok, large) = splitTooLarge(all.filterNotNull(), MAX_ATTACHMENT_BYTES.toLong())
            Triple(ok, large, all.count { it == null })
        }
        if (unread > 0) I18nToast.make(context, "Couldn't read the selected file.", Toast.LENGTH_SHORT).show()
        left = tooLarge
        picked = fits
        if (fits.isEmpty() && tooLarge.isEmpty()) onDismiss()
    }

    val list = picked
    val one = canGroup && asOne
    // Sent as one message, pictures and videos go first; the window shows that order.
    val shown = list.orEmpty().let { all -> if (one) all.filter { it.isMedia } + all.filterNot { it.isMedia } else all }

    fun remove(id: String) {
        val next = picked.orEmpty().filterNot { it.id == id }
        picked = next
        rects.remove(id)
        if (next.isEmpty()) onDismiss()
    }
    fun move(id: String, to: String) {
        val all = picked.orEmpty()
        val from = all.indexOfFirst { it.id == id }
        val target = all.indexOfFirst { it.id == to }
        if (from >= 0 && target >= 0 && (!one || all[from].isMedia == all[target].isMedia)) picked = all.moved(from, target)
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss, containerColor = c.popover,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        val view = LocalView.current
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = 16.dp).padding(bottom = 12.dp)) {
            if (shown.isNotEmpty()) Text(sendTitle(shown), color = c.textPrimary, fontSize = 17.sp)
            if (list == null) Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
            }
            val screen = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp
            Column(Modifier.fillMaxWidth().weight(1f, fill = false).heightIn(max = (screen * 0.45f).dp).padding(top = 10.dp).verticalScroll(rememberScrollState())) {
                Preview(shown, one, ::remove, ::move, { editing = it }) { id, rect ->
                    val at = IntArray(2).also { view.getLocationOnScreen(it) }
                    rects[id] = rect.translate(Offset(at[0].toFloat(), at[1].toFloat()))
                }
            }
            if (left.isNotEmpty()) Text(
                t("Too large and left out (limit {size} MB): {names}")
                    .replace("{size}", (MAX_ATTACHMENT_BYTES / 1048576).toString())
                    .replace("{names}", left.joinToString(", ") { isolate(it) }),
                color = MaterialTheme.colorScheme.error, fontSize = 13.sp, modifier = Modifier.padding(top = 8.dp)
            )
            if (canGroup && shown.size > 1) CoveSwitchRow("Send as one message", asOne) { asOne = it; prefs.sendAsOne = it }
            if (shown.isNotEmpty()) CaptionField(field) { field = it }
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                CoveButton("Cancel", onDismiss, variant = ButtonVariant.Ghost)
                CoveButton("Send", { onSend(shown, one, field.text.trim(), HashMap(rects)) }, enabled = shown.isNotEmpty())
            }
        }
    }

    editing?.let { item ->
        PhotoEditorDialog(Uri.parse(item.uri), onCancel = { editing = null }, onDone = { bitmap ->
            if (bitmap == null) editing = null
            else scope.launch {
                val edited = withContext(Dispatchers.IO) { saveEdited(context, item, bitmap) }
                editing = null
                if (edited == null) I18nToast.make(context, "That image could not be read.", Toast.LENGTH_SHORT).show()
                else {
                    rects.remove(item.id)
                    picked = picked.orEmpty().map { if (it.id == item.id) edited else it }
                }
            }
        })
    }
}

/** Writes an edited picture into the cache and describes it like a picked file; null when it cannot be saved. */
private fun saveEdited(context: android.content.Context, item: Picked, bitmap: android.graphics.Bitmap): Picked? = runCatching {
    val (name, mime) = PhotoEditLogic.editedName(item.name, item.mime)
    // A folder of its own keeps the file's name, which is what gets sent.
    val dir = java.io.File(context.cacheDir, "attachments/edit-" + java.util.UUID.randomUUID()).apply { mkdirs() }
    val file = java.io.File(dir, name.replace('/', '_'))
    val format = when (mime) {
        "image/png" -> android.graphics.Bitmap.CompressFormat.PNG
        "image/webp" -> @Suppress("DEPRECATION") android.graphics.Bitmap.CompressFormat.WEBP
        else -> android.graphics.Bitmap.CompressFormat.JPEG
    }
    file.outputStream().use { bitmap.compress(format, 92, it) }
    describePicked(context, Uri.fromFile(file), item.asDocument)?.copy(name = name, mime = mime)
}.getOrNull()

/** The boxes (in dp) of the preview: grids of ten for pictures and videos, rows for the rest. */
private fun previewBoxes(shown: List<Picked>, asOne: Boolean, width: Float): Pair<List<AlbumBox>, Float> {
    val boxes = ArrayList<AlbumBox>(shown.size)
    val gap = if (asOne) 3f else 10f
    var y = 0f
    var i = 0
    while (i < shown.size) {
        if (shown[i].isMedia) {
            var end = i
            while (end < shown.size && end - i < MAX_PER_GROUP && shown[end].isMedia) end++
            val grid = albumLayout(width, shown.subList(i, end).map { if (it.width > 0 && it.height > 0) it.width.toFloat() / it.height else 1f }, gap)
            grid.boxes.forEach { boxes.add(it.copy(y = it.y + y)) }
            y += grid.height + 10f
            i = end
        } else {
            boxes.add(AlbumBox(0f, y, width, 48f))
            y += 56f
            i++
        }
    }
    return boxes to maxOf(0f, y - if (shown.lastOrNull()?.isMedia == true) 10f else 8f)
}

@Composable
private fun Preview(
    shown: List<Picked>,
    asOne: Boolean,
    onRemove: (String) -> Unit,
    onMove: (id: String, to: String) -> Unit,
    onEdit: (Picked) -> Unit,
    onBounds: (String, Rect) -> Unit
) {
    val c = CoveTheme.extendedColors
    val reduced = rememberReducedMotion()
    val haptic = LocalHapticFeedback.current
    val spec = Motion.move<Dp>(reduced, Motion.MEDIUM, Motion.Out)
    val latest by rememberUpdatedState(shown)
    val move by rememberUpdatedState(onMove)
    var dragged by remember { mutableStateOf<String?>(null) }
    val bounds = remember { HashMap<String, Rect>() }
    var origin by remember { mutableStateOf(Offset.Zero) }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val (boxes, height) = previewBoxes(shown, asOne, maxWidth.value)
        Box(
            Modifier.fillMaxWidth().height(height.dp)
                .onGloballyPositioned { origin = it.positionInRoot() }
                .pointerInput(Unit) {
                    var at = Offset.Zero
                    var over: String? = null
                    fun under(p: Offset) = latest.firstOrNull { bounds[it.id]?.contains(p) == true }?.id
                    detectDragGesturesAfterLongPress(
                        onDragStart = { start ->
                            at = origin + start
                            dragged = under(at)
                            over = dragged
                            if (dragged != null) haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        },
                        onDragEnd = { dragged = null },
                        onDragCancel = { dragged = null }
                    ) { change, drag ->
                        change.consume()
                        at += drag
                        val id = dragged ?: return@detectDragGesturesAfterLongPress
                        val target = under(at)
                        // Once per box entered, so two boxes of different shapes do not keep swapping.
                        if (target != null && target != over && target != id) move(id, target)
                        over = target
                    }
                }
        ) {
            shown.forEachIndexed { i, item ->
                val box = boxes[i]
                key(item.id) {
                    val x by animateDpAsState(box.x.dp, spec, label = "pickX")
                    val y by animateDpAsState(box.y.dp, spec, label = "pickY")
                    val w by animateDpAsState(box.w.dp, spec, label = "pickW")
                    val h by animateDpAsState(box.h.dp, spec, label = "pickH")
                    val earlier = t("Move earlier")
                    val later = t("Move later")
                    val remove = named("Remove {name}", item.name)
                    val edit = named("Edit {name}", item.name)
                    val canEdit = PhotoEditLogic.editable(item.mime)
                    Box(
                        Modifier.offset(x, y).size(w, h).alpha(if (dragged == item.id) 0.6f else 1f)
                            .onGloballyPositioned { val r = it.boundsInRoot(); bounds[item.id] = r; onBounds(item.id, r) }
                            .semantics {
                                contentDescription = item.name
                                customActions = listOfNotNull(
                                    latest.getOrNull(i - 1)?.let { p -> CustomAccessibilityAction(earlier) { move(item.id, p.id); true } },
                                    latest.getOrNull(i + 1)?.let { n -> CustomAccessibilityAction(later) { move(item.id, n.id); true } },
                                    CustomAccessibilityAction(remove) { onRemove(item.id); true },
                                    if (canEdit) CustomAccessibilityAction(edit) { onEdit(item); true } else null
                                )
                            }
                    ) {
                        if (item.isMedia) {
                            Box(Modifier.fillMaxSize().clip(RoundedCornerShape(6.dp)).background(c.card)) {
                                tileCache.get(item.uri)?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
                                if (item.mime.startsWith("video/")) Icon(CoveStyledIcons.PlayFilled, null, tint = androidx.compose.ui.graphics.Color.White, modifier = Modifier.align(Alignment.Center).size(24.dp))
                            }
                            CoveIconButton(CoveStyledIcons.Close, remove, { onRemove(item.id) }, Modifier.align(Alignment.TopEnd).padding(4.dp), variant = IconButtonVariant.Scrim, size = 28.dp, iconSize = 16.dp)
                            if (canEdit) CoveIconButton(CoveStyledIcons.Edit, edit, { onEdit(item) }, Modifier.align(Alignment.TopStart).padding(4.dp), variant = IconButtonVariant.Scrim, size = 28.dp, iconSize = 16.dp)
                        } else Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                            DocumentIcon(item.name, Modifier.size(40.dp))
                            Column(Modifier.weight(1f).padding(start = 10.dp)) {
                                Text(item.name, color = c.textPrimary, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = TextDirection.Content))
                                Text(ltr(UploadLogic.sizeLabel(item.size)), color = c.textMuted, fontSize = 12.sp)
                            }
                            if (canEdit) CoveIconButton(CoveStyledIcons.Edit, edit, { onEdit(item) })
                            CoveIconButton(CoveStyledIcons.Close, remove, { onRemove(item.id) })
                        }
                    }
                }
            }
        }
    }
}

/** One caption for the message, with the emoji panel and the formatting row of the message box. */
@Composable
private fun CaptionField(field: TextFieldValue, onChange: (TextFieldValue) -> Unit) {
    val c = CoveTheme.extendedColors
    val palette = chatComposerPalette()
    val keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    var emoji by remember { mutableStateOf(false) }
    var linkDraft by remember { mutableStateOf<String?>(null) }
    val top = remember { BoxTop() }
    val marked = Marked(field.text, field.selection.min, field.selection.max)
    fun apply(next: Marked) = onChange(TextFieldValue(next.text, TextRange(next.start, next.end)))
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        if (!field.selection.collapsed) FormatToolbar(
            marked, palette, linkDraft,
            onFormat = { f -> if (f == Format.Link && !isOn(marked, f)) linkDraft = "https://" else apply(toggle(marked, f)) },
            onLinkChange = { linkDraft = it },
            onLinkDone = { url -> apply(addLink(marked, url)); linkDraft = null },
            onLinkCancel = { linkDraft = null }
        )
        Row(
            Modifier.fillMaxWidth().boxTop(top).border(1.dp, FieldStyle.rest(c), RoundedCornerShape(12.dp)),
            verticalAlignment = Alignment.Bottom
        ) {
            CoveIconButton(
                if (emoji) CoveStyledIcons.Keyboard else CoveStyledIcons.Smile, if (emoji) "Show keyboard" else "Add emoji",
                { emoji = !emoji; if (emoji) keyboard?.hide() else keyboard?.show() }, size = 48.dp, iconSize = 24.dp
            )
            val hint = t("Add a caption")
            Box(Modifier.weight(1f).heightIn(min = 48.dp, max = 120.dp).padding(vertical = 12.dp).padding(end = 12.dp), contentAlignment = Alignment.CenterStart) {
                if (field.text.isEmpty()) Text("Add a caption", color = c.textMuted, fontSize = 16.sp, maxLines = 1)
                KeepFormatBarFree(top) { BasicTextField(
                    field, onChange, maxLines = 4,
                    textStyle = CoveTextStyle.copy(color = c.textPrimary, fontSize = 16.sp, textDirection = TextDirection.Content),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = hint }
                ) }
            }
        }
        if (emoji) Box(Modifier.padding(top = 6.dp)) {
            EmojiStickerPanel(
                260.dp,
                onEmoji = { s ->
                    val sel = field.selection
                    onChange(TextFieldValue(field.text.replaceRange(sel.min, sel.max, s), TextRange(sel.min + s.length)))
                },
                onSticker = null, onDismiss = { emoji = false }
            )
        }
    }
}
