// Map pin, locate crosshair and navigation arrow as Compose ImageVectors: the same 24-unit stroke shapes as the web
// client's local icons (client-web/src/components/icons/cove-extra-icons.tsx). Hand-kept next to the icon kit until the
// icon kit (cove-suite/cove-kit, packages/icons) ships `map-pin`, `locate` and `navigation`.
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

object CoveLocationIcons {
    private fun icon(name: String, build: ImageVector.Builder.() -> Unit): ImageVector =
        ImageVector.Builder(name = "Cove.$name", defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
            .apply(build).build()

    private fun ImageVector.Builder.stroke(block: PathBuilder.() -> Unit) = path(
        stroke = SolidColor(Color.Black), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round, pathBuilder = block
    )

    private fun PathBuilder.circle(cx: Float, cy: Float, r: Float) {
        moveTo(cx - r, cy)
        arcToRelative(r, r, 0f, true, true, 2 * r, 0f)
        arcToRelative(r, r, 0f, true, true, -2 * r, 0f)
        close()
    }

    /** A place on a map. */
    val MapPin: ImageVector by lazy {
        icon("MapPin") {
            stroke {
                moveTo(12f, 21.2f)
                curveToRelative(-0.4f, 0f, -6.6f, -6.4f, -6.6f, -11.3f)
                arcTo(6.6f, 6.6f, 0f, false, true, 12f, 3.3f)
                arcToRelative(6.6f, 6.6f, 0f, false, true, 6.7f, 6.6f)
                curveToRelative(0f, 4.9f, -6.3f, 11.3f, -6.7f, 11.3f)
                close()
            }
            stroke { circle(12f, 9.9f, 2.4f) }
        }
    }

    /** Crosshair: use my position. */
    val Locate: ImageVector by lazy {
        icon("Locate") {
            stroke { circle(12f, 12f, 6.6f) }
            path(fill = SolidColor(Color.Black)) { circle(12f, 12f, 2f) }
            stroke {
                moveTo(12f, 2.6f); verticalLineToRelative(2.8f)
                moveTo(12f, 18.6f); verticalLineToRelative(2.8f)
                moveTo(2.6f, 12f); horizontalLineToRelative(2.8f)
                moveTo(18.6f, 12f); horizontalLineToRelative(2.8f)
            }
        }
    }

    /** Arrow: live position. */
    val Navigation: ImageVector by lazy {
        icon("Navigation") {
            stroke {
                moveTo(3.6f, 11.2f)
                lineTo(20.4f, 3.6f)
                lineToRelative(-7.6f, 16.8f)
                lineToRelative(-1.8f, -7f)
                close()
            }
        }
    }

    /** Zoom out. */
    val Minus: ImageVector by lazy {
        icon("Minus") { stroke { moveTo(5f, 12f); horizontalLineToRelative(14f) } }
    }
}
