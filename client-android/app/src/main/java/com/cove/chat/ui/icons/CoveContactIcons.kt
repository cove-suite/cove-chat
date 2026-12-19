// The contact-card icon as a Compose ImageVector: the same 24-unit stroke shape as the web client's local icon
// (client-web/src/components/icons/cove-extra-icons.tsx, `IconContact`). Hand-kept until the icon kit ships it.
@file:Suppress("ktlint", "MagicNumber")

package com.cove.chat.ui.icons

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathBuilder
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

object CoveContactIcons {
    private fun ImageVector.Builder.stroke(block: PathBuilder.() -> Unit) = path(
        stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round, pathBuilder = block
    )

    /** A contact card: a rounded card with a head and shoulders and two text lines. */
    val Contact: ImageVector by lazy {
        ImageVector.Builder(name = "Cove.Contact", defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f).apply {
            stroke {
                // rect x=3 y=4.6 width=18 height=14.8 rx=2.6
                moveTo(5.6f, 4.6f)
                horizontalLineTo(18.4f)
                arcToRelative(2.6f, 2.6f, 0f, false, true, 2.6f, 2.6f)
                verticalLineTo(16.8f)
                arcToRelative(2.6f, 2.6f, 0f, false, true, -2.6f, 2.6f)
                horizontalLineTo(5.6f)
                arcToRelative(2.6f, 2.6f, 0f, false, true, -2.6f, -2.6f)
                verticalLineTo(7.2f)
                arcToRelative(2.6f, 2.6f, 0f, false, true, 2.6f, -2.6f)
                close()
            }
            stroke {
                // circle cx=8.8 cy=10.6 r=2.1
                moveTo(6.7f, 10.6f)
                arcToRelative(2.1f, 2.1f, 0f, true, true, 4.2f, 0f)
                arcToRelative(2.1f, 2.1f, 0f, true, true, -4.2f, 0f)
                close()
            }
            stroke {
                moveTo(5.6f, 16.4f)
                curveToRelative(0.6f, -1.8f, 1.8f, -2.7f, 3.2f, -2.7f)
                reflectiveCurveToRelative(2.6f, 0.9f, 3.2f, 2.7f)
                moveTo(14.6f, 9.6f)
                horizontalLineToRelative(3.4f)
                moveTo(14.6f, 13f)
                horizontalLineToRelative(2.6f)
            }
        }.build()
    }
}
