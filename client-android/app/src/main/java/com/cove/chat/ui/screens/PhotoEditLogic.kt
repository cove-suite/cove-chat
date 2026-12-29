package com.cove.chat.ui.screens

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A rectangle in the editor's own pixels. */
data class EditBox(val left: Float, val top: Float, val right: Float, val bottom: Float) {
    val width get() = right - left
    val height get() = bottom - top
}

/** A rectangle in picture pixels. */
data class PixelRect(val x: Int, val y: Int, val width: Int, val height: Int)

/** The maths of the photo editor: where the picture sits, how the crop box is dragged and what it cuts out. */
object PhotoEditLogic {
    const val MAX_ZOOM = 3f

    /** Where a picture of [w] x [h] sits in an area: fitted, centred, scaled by [zoom] and shifted by the offsets. */
    fun imageBox(areaW: Float, areaH: Float, w: Int, h: Int, zoom: Float, offsetX: Float, offsetY: Float): EditBox {
        val s = min(areaW / w, areaH / h) * zoom.coerceIn(1f, MAX_ZOOM)
        val left = (areaW - w * s) / 2f + offsetX
        val top = (areaH - h * s) / 2f + offsetY
        return EditBox(left, top, left + w * s, top + h * s)
    }

    /** The first crop box: the whole fitted picture, or its largest centred square. */
    fun startBox(image: EditBox, square: Boolean): EditBox {
        if (!square) return image
        val side = min(image.width, image.height)
        val left = image.left + (image.width - side) / 2f
        val top = image.top + (image.height - side) / 2f
        return EditBox(left, top, left + side, top + side)
    }

    /**
     * [box] with one corner moved by ([dx], [dy]), kept inside the area and at least [minSide] wide and tall.
     * [left] and [top] say which corner. A [square] box stays square.
     */
    fun dragCorner(box: EditBox, left: Boolean, top: Boolean, dx: Float, dy: Float, areaW: Float, areaH: Float, minSide: Float, square: Boolean): EditBox {
        // The corner opposite the dragged one stays where it is.
        val fixedX = if (left) box.right else box.left
        val fixedY = if (top) box.bottom else box.top
        val roomX = if (left) fixedX else areaW - fixedX
        val roomY = if (top) fixedY else areaH - fixedY
        var w = (box.width + if (left) -dx else dx).coerceIn(min(minSide, roomX), roomX)
        var h = (box.height + if (top) -dy else dy).coerceIn(min(minSide, roomY), roomY)
        if (square) {
            val side = min(min(max(w, h), roomX), roomY)
            w = side
            h = side
        }
        val x = if (left) fixedX - w else fixedX
        val y = if (top) fixedY - h else fixedY
        return EditBox(x, y, x + w, y + h)
    }

    /** The part of the [w] x [h] picture drawn at [image] that lies inside [crop]; null when they do not meet. */
    fun sourceRect(crop: EditBox, image: EditBox, w: Int, h: Int): PixelRect? {
        val s = image.width / w
        val x = ((max(crop.left, image.left) - image.left) / s).roundToInt().coerceIn(0, w)
        val y = ((max(crop.top, image.top) - image.top) / s).roundToInt().coerceIn(0, h)
        val r = ((min(crop.right, image.right) - image.left) / s).roundToInt().coerceIn(0, w)
        val b = ((min(crop.bottom, image.bottom) - image.top) / s).roundToInt().coerceIn(0, h)
        return if (r - x < 1 || b - y < 1) null else PixelRect(x, y, r - x, b - y)
    }

    /**
     * A rectangle of the picture as turned clockwise by [degrees], given back in the pixels of the unturned
     * [w] x [h] picture, so the turn and the cut are one step.
     */
    fun unrotate(rect: PixelRect, degrees: Int, w: Int, h: Int): PixelRect = when (((degrees % 360) + 360) % 360) {
        90 -> PixelRect(rect.y, h - (rect.x + rect.width), rect.height, rect.width)
        180 -> PixelRect(w - (rect.x + rect.width), h - (rect.y + rect.height), rect.width, rect.height)
        270 -> PixelRect(w - (rect.y + rect.height), rect.x, rect.height, rect.width)
        else -> rect
    }

    /** Which pictures the send window can edit: not animations or vector art, which editing would flatten. */
    fun editable(mime: String): Boolean = mime.startsWith("image/") && mime != "image/gif" && !mime.contains("svg")

    /** The name of the edited file: the same, unless its type had to change. */
    fun editedName(name: String, mime: String): Pair<String, String> {
        val (outMime, ext) = when (mime) {
            "image/png" -> "image/png" to "png"
            "image/webp" -> "image/webp" to "webp"
            "image/jpeg" -> return name to mime
            else -> "image/jpeg" to "jpg"
        }
        return (if (outMime == mime) name else name.substringBeforeLast('.') + "." + ext) to outMime
    }
}
