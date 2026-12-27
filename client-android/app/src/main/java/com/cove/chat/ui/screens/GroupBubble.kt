package com.cove.chat.ui.screens

import dev.cove.kit.icons.CoveStyledIcons
import android.graphics.Bitmap
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.FileMeta
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.albumLayout
import com.cove.chat.data.model.fileMeta
import com.cove.chat.data.outbox.OutBatch
import com.cove.chat.data.outbox.Picked
import com.cove.chat.data.outbox.SendStatus
import com.cove.chat.data.outbox.isMedia
import com.cove.chat.ui.components.*
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.Motion
import com.cove.chat.ui.theme.rememberReducedMotion
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import com.cove.chat.ui.theme.CoveTextStyle

/** One file of a grouped bubble: a message that is here, or a file still on its way. */
data class AlbumTile(
    val pos: Int,
    val meta: FileMeta?,
    val message: Message? = null,
    val picked: Picked? = null,
    val status: SendStatus? = null
) {
    val name: String get() = meta?.name ?: picked?.name.orEmpty()
    val size: Long get() = meta?.size ?: picked?.size ?: 0
    val mime: String get() = meta?.mime ?: picked?.mime.orEmpty()
    val media: Boolean get() = meta?.let { it.asDocument != true && (it.mime.startsWith("image/") && !it.mime.contains("svg") || it.mime.startsWith("video/")) }
        ?: (picked?.isMedia == true)
    val ratio: Float get() {
        val w = meta?.width ?: picked?.width ?: 0
        val h = meta?.height ?: picked?.height ?: 0
        return if (w > 0 && h > 0) w.toFloat() / h else 1f
    }
}

/** The files of one row of the chat, delivered and on their way, in their places. */
fun albumTiles(parts: List<Message>, batch: OutBatch?): List<AlbumTile> {
    val here = parts.map { m ->
        AlbumTile(m.groupPos, m.fileMeta()?.let { it.copy(mime = resolveMime(it.mime, it.name)) }, message = m)
    }
    val coming = batch?.items.orEmpty().map { AlbumTile(it.pos, it.meta, picked = it.picked, status = it.status) }
    return (here + coming).sortedBy { it.pos }
}

/** The caption shown under a group: that of its lowest file (or the one typed, while sending). */
fun albumCaption(tiles: List<AlbumTile>, batch: OutBatch?): String =
    tiles.firstOrNull { it.message != null }?.meta?.caption.orEmpty().ifBlank { batch?.caption.orEmpty() }

/** How wide the grid of a grouped bubble is. */
@Composable
fun albumWidth(): Dp = minOf(340.dp, (androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp * 0.85f - 52f).dp)

private fun tileKey(tile: AlbumTile) = tile.pos

private const val AUTO_LOAD_BYTES = 8L * 1024 * 1024

internal fun loadsByItself(mime: String, size: Long): Boolean = mime.startsWith("image/") && size <= AUTO_LOAD_BYTES

@Composable
private fun tileBitmap(channelId: String, tile: AlbumTile, keyVersion: Int): Bitmap? {
    val meta = tile.meta
    val key = meta?.fileId ?: tile.picked?.uri.orEmpty()
    var bitmap by remember(key) { mutableStateOf(tileCache.get(key) ?: tile.picked?.let { tileCache.get(it.uri) }) }
    LaunchedEffect(key, keyVersion) {
        if (bitmap != null || meta == null) return@LaunchedEffect
        val still = withContext(Dispatchers.Default) { decryptPreview(channelId, meta)?.let(::decodeTile) }
        if (still != null) bitmap = still
        // A group's pictures load by themselves once their box is on screen; a video shows its still only.
        if (!loadsByItself(meta.mime, meta.size)) return@LaunchedEffect
        val full = loadAttachment(channelId, meta)?.let { withContext(Dispatchers.Default) { decodeTile(it) } } ?: return@LaunchedEffect
        tileCache.put(key, full)
        bitmap = full
    }
    return bitmap
}

/** The ring of a file that is going up, or the button to send it again. */
@Composable
private fun TileStatus(tile: AlbumTile, onRetry: (String) -> Unit, modifier: Modifier = Modifier) {
    val item = tile.picked ?: return
    val reduced = rememberReducedMotion()
    val shown = remember(item.id) { MutableTransitionState(false) }
    shown.targetState = tile.status == SendStatus.Uploading
    AnimatedVisibility(
        shown, modifier,
        enter = fadeIn(tween(160, delayMillis = if (reduced) 0 else 200)),
        exit = fadeOut(tween(if (reduced) Motion.QUICK else Motion.FAST)) + if (reduced) androidx.compose.animation.ExitTransition.None else scaleOut(tween(Motion.FAST), targetScale = 0.7f)
    ) {
        val progress by remember(item.id) { CoveApp.instance.outbox.progress.map { it[item.id] ?: 0f }.distinctUntilChanged() }.collectAsState(0f)
        val label = named("Sending {name}", item.name)
        Box(Modifier.size(40.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)).semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(28.dp)) {
                val stroke = Stroke(3.dp.toPx(), cap = StrokeCap.Round)
                drawArc(Color.White.copy(alpha = 0.3f), 0f, 360f, false, style = stroke)
                drawArc(Color.White, -90f, 360f * progress.coerceIn(0.03f, 1f), false, style = stroke)
            }
        }
    }
    if (tile.status == SendStatus.Failed) CoveIconButton(
        CoveStyledIcons.RotateCcw, named("Retry {name}", item.name), { onRetry(item.id) }, modifier, variant = IconButtonVariant.Scrim, size = 44.dp
    )
}

internal fun named(text: String, name: String): String = t(text).replace("{name}", isolate(name))

/**
 * The grid of pictures and videos. Boxes move and resize when a file arrives or goes, not when the chat is opened.
 * [onBounds] reports where a file on its way sits, for the move from the send window.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun AlbumGridView(
    channelId: String,
    tiles: List<AlbumTile>,
    width: Dp,
    keyVersion: Int,
    onOpen: (AlbumTile) -> Unit,
    onLongPress: (AlbumTile) -> Unit,
    onRetry: (String) -> Unit,
    hidden: Set<String> = emptySet(),
    onBounds: (itemId: String, Rect) -> Unit = { _, _ -> },
    /** Drawn over the last box (the time, when there is no caption to carry it). */
    overlay: (@Composable BoxScope.() -> Unit)? = null
) {
    val reduced = rememberReducedMotion()
    val spec = Motion.move<Dp>(reduced, Motion.MEDIUM, Motion.Out)
    val grid = albumLayout(width.value, tiles.map { it.ratio })
    val height by animateDpAsState(grid.height.dp, spec, label = "albumHeight")
    Box(Modifier.width(width).height(height)) {
        tiles.forEachIndexed { i, tile ->
            val box = grid.boxes.getOrNull(i) ?: return@forEachIndexed
            key(tileKey(tile)) {
                val x by animateDpAsState(box.x.dp, spec, label = "tileX")
                val y by animateDpAsState(box.y.dp, spec, label = "tileY")
                val w by animateDpAsState(box.w.dp, spec, label = "tileW")
                val h by animateDpAsState(box.h.dp, spec, label = "tileH")
                val video = tile.mime.startsWith("video/")
                val label = named(if (video) "Play {name}" else "Open {name}", tile.name)
                val item = tile.picked?.id
                Box(
                    Modifier.offset(x, y).size(w, h).clip(RoundedCornerShape(3.dp)).background(CoveTheme.extendedColors.card)
                        .then(if (item == null) Modifier else Modifier.onGloballyPositioned { onBounds(item, it.boundsInRoot()) })
                        .alpha(if (item != null && item in hidden) 0f else 1f)
                        .combinedClickable(onClick = { onOpen(tile) }, onLongClick = { onLongPress(tile) })
                        .semantics { contentDescription = label }
                ) {
                    tileBitmap(channelId, tile, keyVersion)?.let {
                        Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    }
                    if (video && tile.status == null) Box(
                        Modifier.align(Alignment.Center).size(40.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)),
                        contentAlignment = Alignment.Center
                    ) { Icon(CoveStyledIcons.PlayFilled, null, tint = Color.White, modifier = Modifier.size(20.dp)) }
                    val seconds = tile.meta?.duration
                    if (video && seconds != null) Box(Modifier.align(Alignment.BottomStart).padding(4.dp).clip(RoundedCornerShape(4.dp)).background(Color.Black.copy(alpha = 0.55f)).padding(horizontal = 5.dp, vertical = 1.dp)) {
                        Text(ltr("%d:%02d".format(seconds / 60, seconds % 60)), color = Color.White, fontSize = 11.sp)
                    }
                    TileStatus(tile, onRetry, Modifier.align(Alignment.Center))
                    if (i == tiles.lastIndex) overlay?.invoke(this)
                }
            }
        }
    }
}

/** Documents and audio of a group: one row each with the type icon, name and size. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun AlbumRows(
    tiles: List<AlbumTile>,
    onOpen: (AlbumTile) -> Unit,
    onLongPress: (AlbumTile) -> Unit,
    onRetry: (String) -> Unit,
    textColor: Color,
    metaColor: Color,
    modifier: Modifier = Modifier,
    hidden: Set<String> = emptySet(),
    onBounds: (itemId: String, Rect) -> Unit = { _, _ -> }
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        tiles.forEach { tile ->
            key(tileKey(tile)) {
                val item = tile.picked?.id
                val label = named("Open {name}", tile.name)
                Row(
                    Modifier
                        .then(if (item == null) Modifier else Modifier.onGloballyPositioned { onBounds(item, it.boundsInRoot()) })
                        .alpha(if (item != null && item in hidden) 0f else 1f)
                        .combinedClickable(onClick = { onOpen(tile) }, onLongClick = { onLongPress(tile) })
                        .semantics(mergeDescendants = true) { contentDescription = label },
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                        DocumentIcon(tile.name, Modifier.size(40.dp))
                        TileStatus(tile, onRetry)
                    }
                    Column(Modifier.padding(start = 10.dp).widthIn(max = 220.dp)) {
                        Text(tile.name, color = textColor, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            style = CoveTextStyle.copy(textDirection = TextDirection.Content))
                        Text(ltr(UploadLogic.sizeLabel(tile.size)), color = metaColor, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}
