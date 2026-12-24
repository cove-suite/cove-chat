package com.cove.chat.ui.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cove.chat.data.model.Message
import com.cove.chat.data.outbox.FeedItem
import com.cove.chat.ui.theme.Motion

/** Where the window's content starts on the screen, to compare places across windows. */
fun android.view.View.originOnScreen(): Offset {
    val at = IntArray(2).also { getLocationOnScreen(it) }
    return Offset(at[0].toFloat(), at[1].toFloat())
}

/** What a message row needs to draw several files as one message. */
class AlbumInfo(
    val tiles: List<AlbumTile>,
    val caption: String,
    val width: Dp,
    /** Ids of files whose picture is still on its way from the send window. */
    val hidden: Set<String>,
    val onOpen: (AlbumTile) -> Unit,
    val onRetry: (itemId: String) -> Unit,
    val onDiscard: (itemId: String) -> Unit,
    val onBounds: (itemId: String, Rect) -> Unit
) {
    val media: Boolean get() = tiles.all { it.media }
}

/** The message a row shows: the anchor, edited or undelivered when any of its files is. */
fun FeedItem.shownMessage(): Message {
    if (parts.size < 2) return message
    val delivery = parts.firstOrNull { it.delivery == "failed" } ?: parts.firstOrNull { it.delivery == "pending" } ?: message
    return message.copy(editedAt = parts.firstNotNullOfOrNull { it.editedAt }, delivery = delivery.delivery, deliveryError = delivery.deliveryError)
}

/** True when the row draws a grid or rows of files instead of one message. */
val FeedItem.isAlbum: Boolean get() = batch != null || parts.size > 1

/** Where one picture moves from (the send window) and to (its box in the chat), in screen coordinates. */
data class Flight(val from: Rect, val to: Rect? = null)

/** The pictures moving from the send window into the chat. */
@Composable
fun FlightLayer(flights: Map<String, Flight>, uriOf: (String) -> String?, onDone: (String) -> Unit) {
    if (flights.isEmpty()) return
    val view = LocalView.current
    val density = LocalDensity.current
    var origin by remember { mutableStateOf(Offset.Zero) }
    Box(
        Modifier.fillMaxSize().onGloballyPositioned {
            val at = IntArray(2).also { a -> view.getLocationOnScreen(a) }
            origin = it.positionInRoot() + Offset(at[0].toFloat(), at[1].toFloat())
        }
    ) {
        flights.forEach { (id, flight) ->
            key(id) {
                val bitmap = uriOf(id)?.let { tileCache.get(it) }
                val progress = remember { Animatable(0f) }
                LaunchedEffect(flight.to != null) {
                    if (flight.to == null || bitmap == null) {
                        // Its box never showed (left the chat, scrolled away): let it go.
                        kotlinx.coroutines.delay(if (bitmap == null) 0L else 700L)
                    } else progress.animateTo(1f, tween(Motion.FLY, easing = Motion.Out))
                    onDone(id)
                }
                // Stays where it was until its box in the chat is known.
                val to = flight.to ?: flight.from
                if (bitmap != null && to.width > 0f && to.height > 0f) Image(
                    bitmap.asImageBitmap(), null,
                    Modifier.align(AbsoluteAlignment.TopLeft)
                        .absoluteOffset { androidx.compose.ui.unit.IntOffset((to.left - origin.x).toInt(), (to.top - origin.y).toInt()) }
                        .size(with(density) { to.width.toDp() }, with(density) { to.height.toDp() })
                        .graphicsLayer {
                            val rest = 1f - progress.value
                            transformOrigin = TransformOrigin(0f, 0f)
                            translationX = (flight.from.left - to.left) * rest
                            translationY = (flight.from.top - to.top) * rest
                            scaleX = 1f + (flight.from.width / to.width - 1f) * rest
                            scaleY = 1f + (flight.from.height / to.height - 1f) * rest
                        }
                        .clip(androidx.compose.foundation.shape.RoundedCornerShape(3.dp)),
                    contentScale = ContentScale.Crop
                )
            }
        }
    }
}
