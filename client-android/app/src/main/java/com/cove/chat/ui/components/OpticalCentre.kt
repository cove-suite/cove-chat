package com.cove.chat.ui.components

import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import kotlin.math.roundToInt

/** How far the baseline sits below the middle of the letters, in em: half a capital, or half of a line of Persian or Arabic. */
internal fun baselineBelowCentre(text: String): Float = if (startsRightToLeft(text)) 0.22f else 0.355f

/** The direction of the first letter that has one, like `dir="auto"` on the web. */
internal fun startsRightToLeft(text: String): Boolean {
    for (ch in text) when (Character.getDirectionality(ch)) {
        Character.DIRECTIONALITY_LEFT_TO_RIGHT -> return false
        Character.DIRECTIONALITY_RIGHT_TO_LEFT, Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC -> return true
    }
    return false
}

/**
 * Centres the letters of [text] in a line [height] tall. Vazirmatn leaves far more room under a line than over it, so
 * centring the text's own box puts the letters too high. Further lines grow downwards and keep the first line in place.
 *
 * @param text what is shown; its script decides where the middle of the letters is
 * @param fontSize the size of [text]
 */
fun Modifier.centreLetters(text: String, fontSize: TextUnit, height: Dp): Modifier = layout { measurable, constraints ->
    val line = height.roundToPx()
    val em = fontSize.toPx()
    // The room left above and below a line of text, kept under the last line too.
    val room = ((line - em * 1.5f) / 2f).roundToInt().coerceAtLeast(0)
    val maxText = if (constraints.hasBoundedHeight) (constraints.maxHeight - 2 * room).coerceAtLeast(0) else constraints.maxHeight
    val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = maxText))
    val baseline = placeable[FirstBaseline]
    val y = if (baseline == AlignmentLine.Unspecified) (line - placeable.height) / 2
    else (line / 2f + em * baselineBelowCentre(text) - baseline).roundToInt()
    val oneLine = placeable.height < em * 2.4f
    layout(placeable.width, if (oneLine) line else (y + placeable.height + room).coerceAtLeast(line)) { placeable.place(0, y) }
}
