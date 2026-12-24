package com.cove.chat.ui.components

import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.cove.chat.ui.theme.Motion
import com.cove.chat.ui.theme.rememberReducedMotion
import kotlinx.coroutines.delay

/** Changes that just happened live, so what composes for them may move; anything composed later stays still. */
object LiveMotion {
    private val marks = HashMap<String, Long>()

    fun mark(key: String) {
        val now = SystemClock.uptimeMillis()
        marks.values.removeAll { now - it > 1000 }
        marks[key] = now
    }

    fun fresh(key: String): Boolean = marks[key]?.let { SystemClock.uptimeMillis() - it <= 1000 } == true
}

/** A button dips a little while pressed. */
fun Modifier.pressDip(source: InteractionSource): Modifier = composed {
    val pressed by source.collectIsPressedAsState()
    val reduced = rememberReducedMotion()
    val scale = animateFloatAsState(if (pressed && !reduced) 0.96f else 1f, tween(Motion.QUICK, easing = Motion.Out), label = "pressDip")
    graphicsLayer { scaleX = scale.value; scaleY = scale.value }
}

/**
 * Enters once, from [dx] / [dy] away and [from] scale, when [active] as it first composes. [origin] is where the scale
 * grows from.
 */
fun Modifier.enterFrom(
    active: Boolean,
    dx: Dp = 0.dp,
    dy: Dp = 0.dp,
    from: Float = 1f,
    ms: Int = Motion.MEDIUM,
    origin: TransformOrigin = TransformOrigin.Center
): Modifier = composed {
    val reduced = rememberReducedMotion()
    val run = remember { active && !reduced }
    if (!run) return@composed Modifier
    val p = remember { Animatable(0f) }
    LaunchedEffect(Unit) { p.animateTo(1f, tween(ms, easing = Motion.Out)) }
    graphicsLayer {
        val left = 1f - p.value
        alpha = p.value.coerceIn(0f, 1f)
        translationX = dx.toPx() * left
        translationY = dy.toPx() * left
        scaleX = 1f - (1f - from) * left
        scaleY = scaleX
        transformOrigin = origin
    }
}

/** The number's little jump when [count] goes up. Remember it where the badge's row lives, so 0 to 1 counts too. */
@Composable
fun rememberBump(count: Int): Modifier {
    val reduced = rememberReducedMotion()
    val scale = remember { Animatable(1f) }
    val seen = remember { intArrayOf(count) }
    LaunchedEffect(count) {
        val up = count > seen[0]
        seen[0] = count
        if (up && !reduced) {
            scale.snapTo(0.4f)
            scale.animateTo(1f, keyframes { durationMillis = Motion.REORDER; 1.18f at Motion.REORDER * 6 / 10 using Motion.Out })
        } else scale.snapTo(1f)
    }
    return Modifier.graphicsLayer { scaleX = scale.value; scaleY = scale.value }
}

/** Content comes a short way from the side of the tab just picked; not on first paint. */
@Composable
fun rememberTabEnter(index: Int, rtl: Boolean): Modifier {
    val reduced = rememberReducedMotion()
    val p = remember { Animatable(1f) }
    var shown by remember { mutableStateOf(index) }
    var side by remember { mutableStateOf(1) }
    LaunchedEffect(index) {
        if (shown == index) return@LaunchedEffect
        side = if (index > shown) 1 else -1
        p.snapTo(if (reduced) 1f else 0f)
        shown = index
        p.animateTo(1f, tween(Motion.MEDIUM, easing = Motion.Out))
    }
    return Modifier.graphicsLayer {
        // Until the effect has run, the new page's first frame stays hidden instead of flashing in place.
        val v = if (shown != index && !reduced) 0f else p.value
        alpha = v
        translationX = 28.dp.toPx() * (1f - v) * side * (if (rtl) -1 else 1)
    }
}

/**
 * The line under the chosen item of a tab row, sliding to the next one. Drawn from the list's own layout, so it stays
 * on its tab while the row scrolls.
 */
fun Modifier.slidingMarker(state: LazyListState, index: Int, color: Color, height: Dp = 2.dp): Modifier = composed {
    val reduced = rememberReducedMotion()
    val p = remember { Animatable(1f) }
    var from by remember { mutableStateOf(index) }
    var to by remember { mutableStateOf(index) }
    LaunchedEffect(index) {
        if (to == index) return@LaunchedEffect
        p.snapTo(if (reduced) 1f else 0f)
        from = to
        to = index
        p.animateTo(1f, tween(Motion.MARKER, easing = Motion.Out))
    }
    drawWithContent {
        drawContent()
        val items = state.layoutInfo.visibleItemsInfo
        val end = items.firstOrNull { it.index == to } ?: return@drawWithContent
        val start = items.firstOrNull { it.index == from } ?: end
        val t = p.value
        val width = start.size + (end.size - start.size) * t
        val offset = start.offset + (end.offset - start.offset) * t
        val x = if (layoutDirection == LayoutDirection.Rtl) size.width - offset - width else offset
        drawRect(color, Offset(x, size.height - height.toPx()), Size(width, height.toPx()))
    }
}

/** A Copy button's "done": true for a moment after [mark]. */
class CopiedState {
    var copied by mutableStateOf(false)
        private set
    var times by mutableStateOf(0)
        private set

    fun mark() { copied = true; times++ }
    internal fun clear() { copied = false }
}

@Composable
fun rememberCopied(): CopiedState {
    val state = remember { CopiedState() }
    LaunchedEffect(state.times) {
        if (state.times > 0) {
            delay(Motion.COPIED_MS)
            state.clear()
        }
    }
    return state
}
