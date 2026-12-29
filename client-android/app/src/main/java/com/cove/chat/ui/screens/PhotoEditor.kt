package com.cove.chat.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.*
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Slider
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.IconButtonVariant
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveType
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The longest side a picture is edited at: enough to send, and about 26 MB in memory at most. */
private const val MAX_EDIT_SIDE = 2560

/** Decodes [uri] upright and no larger than [MAX_EDIT_SIDE]. */
private fun decodeForEdit(context: Context, uri: Uri): Bitmap? = runCatching {
    if (Build.VERSION.SDK_INT >= 28) {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val longest = maxOf(info.size.width, info.size.height)
            if (longest > MAX_EDIT_SIDE) {
                val s = MAX_EDIT_SIDE.toFloat() / longest
                decoder.setTargetSize(maxOf(1, (info.size.width * s).toInt()), maxOf(1, (info.size.height * s).toInt()))
            }
        }
    } else {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_EDIT_SIDE) sample *= 2
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
            ?.let { turn(context, uri, it) }
    }
}.getOrNull()

/**
 * Full-screen photo editor: drag the corners to crop, drag or pinch the picture to move and zoom, and turn it in quarter
 * steps. With [square] the box stays square (stickers).
 *
 * @param onDone the edited picture, or null when nothing was changed (the original file is kept).
 */
@Composable
internal fun PhotoEditorDialog(uri: Uri, square: Boolean = false, onCancel: () -> Unit, onDone: (Bitmap?) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var bitmap by remember(uri) { mutableStateOf<Bitmap?>(null) }
    var failed by remember(uri) { mutableStateOf(false) }
    var degrees by remember(uri) { mutableIntStateOf(0) }
    var zoom by remember(uri) { mutableFloatStateOf(1f) }
    var offset by remember(uri) { mutableStateOf(Offset.Zero) }
    var area by remember { mutableStateOf(IntSize.Zero) }
    var box by remember(uri) { mutableStateOf<EditBox?>(null) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(uri) {
        val decoded = withContext(Dispatchers.IO) { decodeForEdit(context, uri) }
        if (decoded == null) failed = true else bitmap = decoded
    }

    val bmp = bitmap
    val turned = degrees % 180 != 0
    val w = bmp?.let { if (turned) it.height else it.width } ?: 1
    val h = bmp?.let { if (turned) it.width else it.height } ?: 1
    fun imageBox() = PhotoEditLogic.imageBox(area.width.toFloat(), area.height.toFloat(), w, h, zoom, offset.x, offset.y)
    // A new picture, turn or screen size starts over with the whole picture (or its middle square).
    LaunchedEffect(bmp, degrees, area) {
        if (bmp == null || area == IntSize.Zero) return@LaunchedEffect
        zoom = 1f
        offset = Offset.Zero
        box = PhotoEditLogic.startBox(imageBox(), square)
    }

    Dialog(onDismissRequest = onCancel, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(Modifier.fillMaxSize().background(Color.Black).systemBarsPadding()) {
            Text("Edit photo", color = Color.White, style = CoveType.title, modifier = Modifier.padding(16.dp))
            val hint = t("Drag the corners to crop. Drag and pinch to move and zoom.")
            // The picture does not mirror in right-to-left layouts.
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Box(Modifier.weight(1f).fillMaxWidth().padding(20.dp).onSizeChanged { area = it }, contentAlignment = Alignment.Center) {
                    if (failed) Text("That image could not be read.", color = Color.White)
                    else if (bmp == null) CircularProgressIndicator(color = Color.White)
                    else {
                        val image = remember(bmp) { bmp.asImageBitmap() }
                        Canvas(
                            Modifier.fillMaxSize().semantics { contentDescription = hint }.pointerInput(bmp, degrees, area) {
                                val grab = 36.dp.toPx()
                                val minSide = 56.dp.toPx()
                                awaitEachGesture {
                                    val down = awaitFirstDown()
                                    val start = box ?: return@awaitEachGesture
                                    val left = kotlin.math.abs(down.position.x - start.left) <= grab
                                    val right = kotlin.math.abs(down.position.x - start.right) <= grab
                                    val top = kotlin.math.abs(down.position.y - start.top) <= grab
                                    val bottom = kotlin.math.abs(down.position.y - start.bottom) <= grab
                                    val corner = (left || right) && (top || bottom)
                                    do {
                                        val event = awaitPointerEvent()
                                        val pan = event.calculatePan()
                                        if (corner && event.changes.size == 1) {
                                            box = PhotoEditLogic.dragCorner(box ?: start, left, top, pan.x, pan.y, size.width.toFloat(), size.height.toFloat(), minSide, square)
                                        } else {
                                            zoom = (zoom * event.calculateZoom()).coerceIn(1f, PhotoEditLogic.MAX_ZOOM)
                                            offset += pan
                                        }
                                        event.changes.forEach { if (it.positionChanged()) it.consume() }
                                    } while (event.changes.any { it.pressed })
                                }
                            }
                        ) {
                            val img = imageBox()
                            val centre = Offset((img.left + img.right) / 2f, (img.top + img.bottom) / 2f)
                            val drawW = if (turned) img.height else img.width
                            val drawH = if (turned) img.width else img.height
                            clipRect(-20.dp.toPx(), -20.dp.toPx(), size.width + 20.dp.toPx(), size.height + 20.dp.toPx()) {
                                withTransform({ rotate(degrees.toFloat(), centre) }) {
                                    drawImage(
                                        image,
                                        dstOffset = IntOffset((centre.x - drawW / 2).toInt(), (centre.y - drawH / 2).toInt()),
                                        dstSize = IntSize(drawW.toInt(), drawH.toInt())
                                    )
                                }
                            }
                            val b = box ?: return@Canvas
                            val dim = Color.Black.copy(alpha = 0.6f)
                            drawRect(dim, Offset.Zero, Size(size.width, b.top.coerceAtLeast(0f)))
                            drawRect(dim, Offset(0f, b.bottom), Size(size.width, (size.height - b.bottom).coerceAtLeast(0f)))
                            drawRect(dim, Offset(0f, b.top), Size(b.left.coerceAtLeast(0f), b.height))
                            drawRect(dim, Offset(b.right, b.top), Size((size.width - b.right).coerceAtLeast(0f), b.height))
                            drawRect(Color.White, Offset(b.left, b.top), Size(b.width, b.height), style = Stroke(1.dp.toPx()))
                            val arm = 18.dp.toPx()
                            val thick = 4.dp.toPx()
                            listOf(b.left to 1f, b.right to -1f).forEach { (x, sx) ->
                                listOf(b.top to 1f, b.bottom to -1f).forEach { (y, sy) ->
                                    drawLine(Color.White, Offset(x, y), Offset(x + arm * sx, y), thick)
                                    drawLine(Color.White, Offset(x, y), Offset(x, y + arm * sy), thick)
                                }
                            }
                        }
                    }
                }
            }
            val zoomLabel = t("Zoom")
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Slider(zoom, { zoom = it }, valueRange = 1f..PhotoEditLogic.MAX_ZOOM, enabled = bmp != null, modifier = Modifier.weight(1f).semantics { contentDescription = zoomLabel })
                Spacer(Modifier.width(8.dp))
                CoveIconButton(CoveStyledIcons.RotateCcw, "Rotate 90 degrees", { degrees = (degrees + 270) % 360 }, variant = IconButtonVariant.Scrim, size = 48.dp, iconSize = 24.dp, enabled = bmp != null)
            }
            Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                CoveButton("Cancel", onCancel, variant = ButtonVariant.Secondary, size = ButtonSize.Lg)
                CoveButton("Apply photo", {
                    val source = bmp ?: return@CoveButton
                    val crop = box ?: return@CoveButton
                    val img = imageBox()
                    val rect = PhotoEditLogic.sourceRect(crop, img, w, h) ?: return@CoveButton
                    if (!square && degrees == 0 && rect == PixelRect(0, 0, w, h)) {
                        onDone(null)
                        return@CoveButton
                    }
                    busy = true
                    scope.launch {
                        val out = withContext(Dispatchers.Default) {
                            runCatching {
                                val r = PhotoEditLogic.unrotate(rect, degrees, source.width, source.height)
                                val turn = android.graphics.Matrix().apply { postRotate(degrees.toFloat()) }
                                Bitmap.createBitmap(source, r.x, r.y, r.width, r.height, turn, true)
                            }.getOrNull()
                        }
                        busy = false
                        if (out == null) failed = true else onDone(out)
                    }
                }, enabled = bmp != null && !failed, loading = busy, size = ButtonSize.Lg)
            }
        }
    }
}
