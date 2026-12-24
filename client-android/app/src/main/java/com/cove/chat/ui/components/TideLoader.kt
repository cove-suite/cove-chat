package com.cove.chat.ui.components

import android.provider.Settings
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.ui.theme.CoveTheme

private const val BUBBLE =
    "M22 6H42C54 6 60 12 60 22V32C60 43 54 49 42 49H30L16 59V48.5C9 46 4 40 4 32V22C4 12 10 6 22 6z"

// One wave is 16 units wide, so sliding the water by 16 loops without a jump.
private val WATER = "M-32 30q4-5 8 0" + "t8 0".repeat(13) + "V80H-32z"

/**
 * The Cove chat bubble slowly filling and emptying with moving water (the web client's `TideLoader`), in the colour of
 * the active theme. It stands still when the system's animations are turned off.
 */
@Composable
fun TideLoader(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val still = remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    val level: State<Float>
    val flow: State<Float>
    if (still) {
        level = remember { mutableFloatStateOf(0f) }
        flow = remember { mutableFloatStateOf(0f) }
    } else {
        val tide = rememberInfiniteTransition(label = "tide")
        level = tide.animateFloat(
            17f, -9f, infiniteRepeatable(tween(1800, easing = CubicBezierEasing(0.42f, 0f, 0.58f, 1f)), RepeatMode.Reverse), label = "level"
        )
        flow = tide.animateFloat(0f, 16f, infiniteRepeatable(tween(1800, easing = LinearEasing)), label = "flow")
    }
    val bubble = remember { PathParser().parsePathString(BUBBLE).toPath() }
    val water = remember { PathParser().parsePathString(WATER).toPath() }
    val color = MaterialTheme.colorScheme.primary
    val label = t("Loading…")
    // The animated values are read while drawing only, so a frame never recomposes anything.
    Canvas(modifier.size(96.dp).semantics { contentDescription = label }) {
        scale(size.width / 64f, pivot = androidx.compose.ui.geometry.Offset.Zero) {
            drawPath(bubble, color, alpha = 0.22f)
            clipPath(bubble) {
                translate(left = flow.value, top = level.value) { drawPath(water, color) }
            }
            drawPath(bubble, color, style = Stroke(width = 3.5f, join = StrokeJoin.Round))
        }
    }
}

/** What shows while the app is still connecting and has nothing to draw yet: the tide and two short lines. */
@Composable
fun ConnectingPlaceholder(modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    Column(modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        TideLoader()
        Spacer(Modifier.height(24.dp))
        Text("Connecting to Cove", color = c.textPrimary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text("Establishing encrypted session...", color = c.textMuted, fontSize = 12.sp, textAlign = TextAlign.Center)
    }
}
