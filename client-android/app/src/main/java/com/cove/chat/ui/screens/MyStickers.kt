package com.cove.chat.ui.screens

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.Pack
import com.cove.chat.data.model.PackItem
import com.cove.chat.data.model.PackListResponse
import com.cove.chat.data.remote.ApiException
import com.cove.chat.emoji.EmojiText
import com.cove.chat.emoji.EmojiView
import com.cove.chat.emoji.ServerImage
import com.cove.chat.emoji.StickerLogic
import com.cove.chat.emoji.StickerUpload
import com.cove.chat.ui.components.*
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

private fun packError(e: Throwable): String {
    val api = e as? ApiException
    return t(StickerUpload.errorText(api?.code, api?.status, api?.message))
}


/** Settings > My stickers: the packs you made (open one to edit it) and the packs you added from others. */
@Composable
fun MyStickers() {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val api = CoveApp.instance.apiClient
    val userId = CoveApp.instance.preferencesManager.userId
    var list by remember { mutableStateOf<PackListResponse?>(null) }
    var failed by remember { mutableStateOf(false) }
    var tick by remember { mutableIntStateOf(0) }
    var editing by remember { mutableStateOf<String?>(null) }
    var preview by remember { mutableStateOf<Pack?>(null) }
    var creating by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(tick, editing) { api.getPacks().onSuccess { list = it; failed = false }.onFailure { failed = true } }

    editing?.let { id ->
        PackEditor(id, list?.quota, onChanged = { tick++ }, onBack = { editing = null })
        return
    }

    val quota = list?.quota
    val mine = list?.items.orEmpty().filter { it.scope == "user" && it.ownerId == userId }
    val added = list?.items.orEmpty().filter { it.scope == "user" && it.ownerId != userId }
    val problem = StickerUpload.createProblem(quota)

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (quota != null) Text(
            t("Packs: {packs} of {maxPacks} \u00b7 Storage: {used} of {max}")
                .replace("{packs}", quota.ownedPacks.toString()).replace("{maxPacks}", quota.maxPacks.toString())
                .replace("{used}", ltr(StickerUpload.megabytes(quota.usedStorageBytes))).replace("{max}", ltr(StickerUpload.megabytes(quota.maxStorageBytes))),
            color = c.textMuted, style = CoveType.caption
        )
        CoveButton("New pack", { name = ""; creating = true }, Modifier.fillMaxWidth(), enabled = list != null && problem == null, size = ButtonSize.Lg)
        if (problem != null) Text(problem, color = c.textMuted, fontSize = CoveType.label.fontSize)

        if (list == null) Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
            if (failed) Text("Stickers are not available on this server.", color = c.textMuted, fontSize = CoveType.label.fontSize)
            else CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
        } else {
            FieldLabel("My packs")
            if (mine.isEmpty()) Text("You have not made any packs yet", color = c.textMuted, fontSize = CoveType.label.fontSize)
            mine.forEach { pack ->
                PackRow(pack, userId, onOpen = { editing = pack.id }) {
                    CoveButton("Edit", { editing = pack.id }, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
                }
            }
            if (added.isNotEmpty()) FieldLabel("Added from others")
            added.forEach { pack ->
                PackRow(pack, userId, onOpen = { scope.launch { preview = PackCache.detail(pack.id, force = true) } }) {
                    CoveButton("Remove", {
                        busy = true
                        scope.launch {
                            api.uninstallPack(pack.id).onFailure { toast(context, packError(it)) }
                            busy = false
                            tick++
                        }
                    }, variant = ButtonVariant.Outline, size = ButtonSize.Sm, enabled = !busy)
                }
            }
        }
    }

    if (creating) {
        fun create() {
            val trimmed = name.trim()
            if (trimmed.isEmpty() || busy) return
            busy = true
            scope.launch {
                api.createPack(trimmed)
                    .onSuccess { creating = false; editing = it.id }
                    .onFailure { toast(context, packError(it)) }
                busy = false
            }
        }
        NameDialog("New pack", "Create", name, busy, { name = it }, ::create) { creating = false }
    }
    preview?.let { p -> PackDetailDialog(p, onDismiss = { preview = null }, onChanged = { tick++ }) }
}

@Composable
private fun NameDialog(title: String, confirm: String, name: String, busy: Boolean, onChange: (String) -> Unit, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    CoveDialog(
        onDismiss = onDismiss, title = title, size = DialogSize.Sm,
        footer = {
            CoveButton("Cancel", onDismiss, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            CoveButton(confirm, onConfirm, size = ButtonSize.Sm, enabled = name.isNotBlank(), loading = busy)
        }
    ) {
        CoveTextField(name, { onChange(it.take(StickerUpload.MAX_PACK_NAME)) }, Modifier.padding(16.dp), placeholder = t("Pack name"))
    }
}

@Composable
private fun PackRow(pack: Pack, userId: String?, onOpen: () -> Unit, action: @Composable () -> Unit) {
    val c = CoveTheme.extendedColors
    Row(
        Modifier.fillMaxWidth().clip(CoveShapes.md).border(1.dp, c.border, CoveShapes.md).clickable(onClick = onOpen).padding(10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
            val cover = pack.coverUrl
            if (cover != null) ServerImage(cover, null, Modifier.size(40.dp))
            else Icon(CoveStyledIcons.StickyNote, null, tint = c.textMuted, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
            Text(pack.name, color = c.textPrimary, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val owner = pack.ownerName?.takeIf { pack.ownerId != userId }?.let { " \u00b7 ${isolate(it)}" }.orEmpty()
            Text(t("Stickers: {count}").replace("{count}", pack.itemCount.toString()) + owner, color = c.textMuted, style = CoveType.caption, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        action()
    }
}

/** A file ready to upload, with what the preview draws. */
private class Staged(val bytes: ByteArray, val mime: String, val preview: Bitmap?)

private fun readPicked(context: android.content.Context, uri: Uri): Triple<String, Long, ByteArray> {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri).orEmpty()
    val declared = resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)
        ?.use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }
    // Never more than one byte over the limit, whatever the file says it is.
    val out = ByteArrayOutputStream()
    resolver.openInputStream(uri)?.use { input ->
        val buf = ByteArray(64 * 1024)
        while (out.size() <= StickerUpload.MAX_UPLOAD_BYTES) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
        }
    } ?: error("no stream")
    return Triple(mime, maxOf(declared ?: 0L, out.size().toLong()), out.toByteArray())
}

private fun stickerPreview(bytes: ByteArray): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 512) sample *= 2
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
}

/** A cropped picture as a WebP no larger than [side] px, keeping transparency. */
private fun stickerWebp(source: Bitmap, side: Int): ByteArray {
    val (w, h) = StickerUpload.fitWithin(source.width, source.height, side)
    val scaled = if (w == source.width && h == source.height) source else Bitmap.createScaledBitmap(source, w, h, true)
    val out = ByteArrayOutputStream()
    val format = if (android.os.Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY else @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP
    scaled.compress(format, 90, out)
    return out.toByteArray()
}

/** One of your own packs: rename, add stickers, reorder, delete a sticker, share the pack, delete it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PackEditor(packId: String, quota: com.cove.chat.data.model.PackQuota?, onChanged: () -> Unit, onBack: () -> Unit) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val api = CoveApp.instance.apiClient
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    var pack by remember(packId) { mutableStateOf<Pack?>(null) }
    var tick by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }
    var share by remember { mutableStateOf(false) }
    var cropping by remember { mutableStateOf<Uri?>(null) }
    var staged by remember { mutableStateOf<Staged?>(null) }
    BackHandler(onBack = onBack)
    LaunchedEffect(packId, tick) { PackCache.detail(packId, force = true)?.let { pack = it } }

    /** Runs one change on the server, shows why it failed, and reads the pack again. */
    fun change(run: suspend () -> Result<Any?>) {
        busy = true
        scope.launch {
            run().onFailure { toast(context, packError(it)) }
            PackCache.forget(packId)
            busy = false
            tick++
            onChanged()
        }
    }

    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val read = withContext(Dispatchers.IO) { runCatching { readPicked(context, uri) }.getOrNull() }
            if (read == null) return@launch toast(context, "That image could not be read.")
            val (mime, size, bytes) = read
            val problem = StickerUpload.check(mime, size, quota, pack?.items?.size ?: 0)
            when {
                problem != null -> toast(context, problem.message)
                StickerUpload.isAnimated(bytes, mime) -> staged = Staged(bytes, mime, withContext(Dispatchers.Default) { stickerPreview(bytes) })
                else -> cropping = uri
            }
        }
    }

    val p = pack
    if (p == null) {
        Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) }
        return
    }
    val items = p.items.orEmpty()

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            CoveIconButton(if (rtl) CoveStyledIcons.ArrowRight else CoveStyledIcons.ArrowLeft, "Back", onBack, size = 44.dp)
            Text(p.name, color = c.textPrimary, style = CoveType.title, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = 8.dp))
            CoveIconButton(CoveStyledIcons.Edit, "Rename pack", { newName = p.name }, size = 44.dp)
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CoveButton("Add sticker", { pick.launch("image/*") }, size = ButtonSize.Sm, enabled = !busy)
            CoveButton("Share to chat", { share = true }, variant = ButtonVariant.Outline, size = ButtonSize.Sm, enabled = items.isNotEmpty())
            CoveButton("Delete pack", { confirmDelete = true }, variant = ButtonVariant.Destructive, size = ButtonSize.Sm)
        }
        if (quota != null) Text(
            t("Stickers: {count} of {max}").replace("{count}", items.size.toString()).replace("{max}", quota.maxStickersPerPack.toString()),
            color = c.textMuted, style = CoveType.caption
        )
        if (items.isEmpty()) Text("This pack is empty. Add your first sticker.", color = c.textMuted, fontSize = CoveType.label.fontSize)
        fun move(from: Int, to: Int) = change { api.reorderStickers(p.id, StickerUpload.moved(items.map { it.id }, from, to)) }
        items.chunked(2).forEachIndexed { row, pair ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                pair.forEachIndexed { col, item ->
                    val i = row * 2 + col
                    Column(Modifier.weight(1f).clip(CoveShapes.md).border(1.dp, c.border, CoveShapes.md).padding(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        StickerImage(item, Modifier.size(80.dp))
                        Box(Modifier.heightIn(min = 24.dp), contentAlignment = Alignment.Center) { item.emoji?.let { EmojiView(it, 18.dp) } }
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            CoveIconButton(if (rtl) CoveStyledIcons.ChevronRight else CoveStyledIcons.ChevronLeft, "Move earlier", { move(i, i - 1) }, size = 40.dp, enabled = i > 0 && !busy)
                            CoveIconButton(CoveStyledIcons.Trash, "Delete sticker", { change { api.deleteSticker(p.id, item.id) } }, size = 40.dp, enabled = !busy, tint = MaterialTheme.colorScheme.error)
                            CoveIconButton(if (rtl) CoveStyledIcons.ChevronLeft else CoveStyledIcons.ChevronRight, "Move later", { move(i, i + 1) }, size = 40.dp, enabled = i < items.lastIndex && !busy)
                        }
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }

    newName?.let { current ->
        NameDialog("Rename pack", "Save", current, false, { newName = it }, {
            val next = current.trim()
            newName = null
            if (next.isNotEmpty() && next != p.name) change { api.renamePack(p.id, next) }
        }) { newName = null }
    }
    if (confirmDelete) CoveConfirmDialog(
        title = "Delete pack",
        message = t("Delete \"{name}\" and all its stickers? This cannot be undone.").replace("{name}", isolate(p.name)),
        confirmLabel = "Delete", destructive = true,
        onConfirm = {
            confirmDelete = false
            scope.launch {
                api.deletePack(p.id).onSuccess { PackCache.forget(p.id); onChanged(); onBack() }.onFailure { toast(context, packError(it)) }
            }
        },
        onDismiss = { confirmDelete = false }
    )
    if (share) ForwardDialog("", onDismiss = { share = false }, onPick = { target ->
        share = false
        scope.launch {
            val ok = CoveApp.instance.webSocketManager.sendChatMessage(target, StickerLogic.encodeShare(p.id))
            toast(context, if (ok) "Shared in 1 chat" else "Could not share the pack.")
        }
    }, title = "Share to chat")
    cropping?.let { uri ->
        PhotoEditorDialog(uri, square = true, onCancel = { cropping = null }, onDone = { bitmap ->
            cropping = null
            if (bitmap != null) scope.launch {
                val bytes = withContext(Dispatchers.Default) { stickerWebp(bitmap, quota?.stickerMaxSide ?: 512) }
                staged = Staged(bytes, "image/webp", withContext(Dispatchers.Default) { stickerPreview(bytes) })
            }
        })
    }
    staged?.let { s -> AddStickerDialog(s, busy, onDismiss = { if (!busy) staged = null }) { emoji ->
        busy = true
        scope.launch {
            api.uploadSticker(p.id, s.bytes, s.mime, emoji)
                .onSuccess { staged = null }
                .onFailure { toast(context, packError(it)) }
            PackCache.forget(p.id)
            busy = false
            tick++
            onChanged()
        }
    } }
}

/** The preview and the emoji a new sticker stands for. */
@Composable
private fun AddStickerDialog(staged: Staged, busy: Boolean, onDismiss: () -> Unit, onUpload: (String?) -> Unit) {
    val c = CoveTheme.extendedColors
    var emoji by remember(staged) { mutableStateOf("") }
    var picker by remember(staged) { mutableStateOf(false) }
    CoveDialog(
        onDismiss = onDismiss, title = "Add sticker", size = DialogSize.Sm,
        footer = {
            CoveButton("Cancel", onDismiss, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy)
            CoveButton("Add", { onUpload(EmojiText.firstEmoji(emoji).ifEmpty { null }) }, size = ButtonSize.Sm, loading = busy)
        }
    ) {
        Column(Modifier.fillMaxWidth().heightIn(max = 460.dp).verticalScroll(rememberScrollState()).padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            staged.preview?.let { Image(it.asImageBitmap(), null, Modifier.size(if (picker) 80.dp else 160.dp)) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                CoveTextField(emoji, { emoji = it.take(16) }, Modifier.weight(1f), placeholder = t("Emoji (optional)"))
                Spacer(Modifier.width(8.dp))
                CoveIconButton(CoveStyledIcons.Smile, "Pick an emoji", { picker = !picker }, size = 48.dp, selected = picker)
            }
            if (picker) EmojiStickerPanel(260.dp, onEmoji = { emoji = EmojiText.firstEmoji(it); picker = false }, onSticker = null, onDismiss = { picker = false })
            Text("The emoji helps people find the sticker. It cannot be changed later.", color = c.textMuted, style = CoveType.caption)
        }
    }
}
