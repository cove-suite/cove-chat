package com.cove.chat.ui.theme

import android.provider.Settings
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.material3.MotionScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

/**
 * Every duration and easing of the app's motion. The dialog window animation is XML
 * (res/anim/cove_dialog_*.xml) and a unit test keeps it in step with these.
 */
object Motion {
    /** Closing menus and tooltips, pressed state. */
    const val QUICK = 120
    /** Opening menus, small fades, colour changes. */
    const val FAST = 180
    /** Dialogs, new messages, sections, tab content, switches. */
    const val MEDIUM = 260
    /** A chat moving to its new place in the list. */
    const val REORDER = 320
    /** Pictures moving from the send window into the chat. */
    const val FLY = 380
    /** Short notices. */
    const val SLOW = 350

    const val MARKER = 250
    const val DIM = 200
    const val DIALOG_CLOSE = 150
    const val REACTION_POP = 420
    const val ROLL_OUT = 90
    const val COPIED_MS = 1500L

    /** Everything that moves. */
    val Out = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
    /** Switch thumb, check marks. */
    val Pop = CubicBezierEasing(0.34f, 1.36f, 0.64f, 1f)

    /** True when the system's "remove animations" setting is on (animator duration scale 0). */
    fun reduced(animatorScale: Float): Boolean = animatorScale == 0f

    /** Something that moves or scales: not at all with motion reduced. */
    fun <T> move(reduced: Boolean, ms: Int = MEDIUM, easing: androidx.compose.animation.core.Easing = Out): FiniteAnimationSpec<T> =
        if (reduced) snap() else tween(ms, easing = easing)

    /** A plain fade may stay with motion reduced, but short. */
    fun fadeMs(reduced: Boolean, ms: Int): Int = if (reduced) minOf(ms, QUICK) else ms

    /** A page sliding in over another (forward) or back out, mirrored in right-to-left. */
    fun page(forward: Boolean, rtl: Boolean): ContentTransform {
        val spec = tween<androidx.compose.ui.unit.IntOffset>(MEDIUM, easing = Out)
        val side = if (rtl) -1 else 1
        return if (forward) slideInHorizontally(spec) { it * side } togetherWith slideOutHorizontally(spec) { -it / 4 * side }
        else slideInHorizontally(spec) { -it / 4 * side } togetherWith slideOutHorizontally(spec) { it * side }
    }
}

/** What Material's own menus, sheets and snackbars animate with. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)
object CoveMotionScheme : MotionScheme {
    override fun <T> defaultSpatialSpec(): FiniteAnimationSpec<T> = tween(Motion.MEDIUM, easing = Motion.Out)
    override fun <T> fastSpatialSpec(): FiniteAnimationSpec<T> = tween(Motion.FAST, easing = Motion.Out)
    override fun <T> slowSpatialSpec(): FiniteAnimationSpec<T> = tween(Motion.SLOW, easing = Motion.Out)
    override fun <T> defaultEffectsSpec(): FiniteAnimationSpec<T> = tween(Motion.FAST, easing = Motion.Out)
    override fun <T> fastEffectsSpec(): FiniteAnimationSpec<T> = tween(Motion.QUICK, easing = Motion.Out)
    override fun <T> slowEffectsSpec(): FiniteAnimationSpec<T> = tween(Motion.MEDIUM, easing = Motion.Out)
}

/** The same scheme with a switch's thumb: medium, with a little overshoot. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)
object CoveSwitchMotionScheme : MotionScheme by CoveMotionScheme {
    override fun <T> fastSpatialSpec(): FiniteAnimationSpec<T> = tween(Motion.MEDIUM, easing = Motion.Pop)
}

@Composable
fun rememberReducedMotion(): Boolean {
    val context = LocalContext.current
    return remember {
        Motion.reduced(runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) }.getOrDefault(1f))
    }
}
