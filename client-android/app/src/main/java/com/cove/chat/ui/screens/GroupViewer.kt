package com.cove.chat.ui.screens

import dev.cove.kit.icons.CoveStyledIcons
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.cove.chat.data.model.FileMeta
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.fileMeta
import com.cove.chat.ui.components.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The viewer of a group's pictures and videos: it pages through them, and each can be saved, forwarded or deleted alone. */
@Composable
fun GroupViewer(
    channelId: String,
    items: List<Message>,
    startId: String,
    keyVersion: Int,
    canForward: (Message) -> Boolean,
    canDelete: (Message) -> Boolean,
    onForward: (Message) -> Unit,
    onDelete: (Message) -> Unit,
    onDismiss: () -> Unit
) {
    if (items.isEmpty()) {
        LaunchedEffect(Unit) { onDismiss() }
        return
    }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val pager = rememberPagerState(initialPage = items.indexOfFirst { it.id == startId }.coerceAtLeast(0)) { items.size }
    val current = items[pager.currentPage.coerceIn(0, items.lastIndex)]
    val meta = current.fileMeta()?.let { it.copy(mime = resolveMime(it.mime, it.name)) }
    var confirmDelete by remember { mutableStateOf<Message?>(null) }
    // Where the chosen place is written once the system's file picker answers.
    var saving by remember { mutableStateOf<FileMeta?>(null) }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(meta?.mime ?: "application/octet-stream")) { uri ->
        val what = saving
        saving = null
        if (uri != null && what != null) scope.launch {
            val data = loadAttachment(channelId, what)
            val ok = data != null && withContext(Dispatchers.IO) {
                runCatching { context.contentResolver.openOutputStream(uri)!!.use { it.write(data) } }.isSuccess
            }
            I18nToast.make(context, if (ok) "File saved" else "Couldn't save the file.", Toast.LENGTH_SHORT).show()
        }
    }
    CoveDialog(onDismiss, title = if (items.size > 1) ltr("${pager.currentPage + 1} / ${items.size}") else null, size = DialogSize.Media) {
        val height = (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp * 0.62f).dp
        HorizontalPager(pager, Modifier.fillMaxWidth().height(height), key = { items[it].id }) { page ->
            val m = items[page]
            val fm = remember(m.id, m.ciphertext, keyVersion) { m.fileMeta()?.let { it.copy(mime = resolveMime(it.mime, it.name)) } }
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                when {
                    fm == null -> Text("This video can't be played.")
                    fm.mime.startsWith("video/") -> VideoBubble(channelId, fm, keyVersion)
                    com.cove.chat.emoji.GifLogic.opensAsGif(fm.gif, fm.mime, fm.size, fm.asDocument) -> GifBubble(channelId, fm, keyVersion)
                    else -> ViewerPicture(channelId, fm, keyVersion)
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End)) {
            if (meta != null) CoveIconButton(CoveStyledIcons.FileDownload, "Save", { saving = meta; save.launch(meta.name) })
            if (canForward(current)) CoveIconButton(CoveStyledIcons.Forward, "Forward", { onForward(current) }, mirrorInRtl = true)
            if (canDelete(current)) CoveIconButton(CoveStyledIcons.Trash, "Delete", { confirmDelete = current })
        }
    }
    confirmDelete?.let { victim ->
        CoveConfirmDialog(
            title = "Delete", message = "Delete this file?", confirmLabel = "Delete", destructive = true,
            onConfirm = { confirmDelete = null; onDelete(victim) },
            onDismiss = { confirmDelete = null }
        )
    }
}

@Composable
private fun ViewerPicture(channelId: String, meta: FileMeta, keyVersion: Int) {
    var bitmap by remember(meta.fileId) { mutableStateOf<Bitmap?>(null) }
    var failed by remember(meta.fileId) { mutableStateOf(false) }
    LaunchedEffect(meta.fileId, keyVersion) {
        val data = loadAttachment(channelId, meta)
        bitmap = data?.let {
            withContext(Dispatchers.Default) {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(it, 0, it.size, bounds)
                var sample = 1
                while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 2560) sample *= 2
                BitmapFactory.decodeByteArray(it, 0, it.size, BitmapFactory.Options().apply { inSampleSize = sample })
            }
        }
        failed = bitmap == null
    }
    val shown = bitmap ?: tileCache.get(meta.fileId)
    if (shown != null) Image(shown.asImageBitmap(), meta.name, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
    else if (failed) Text("Couldn't load image")
    else CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
}
