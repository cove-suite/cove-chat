package com.cove.chat.ui.screens

import com.cove.chat.ui.components.selectableText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoEditLogicTest {
    private val image = PhotoEditLogic.imageBox(200f, 200f, 400, 200, 1f, 0f, 0f)

    @Test fun thePictureIsFittedAndCentred() {
        assertEquals(EditBox(0f, 50f, 200f, 150f), image)
        assertEquals(EditBox(50f, 50f, 150f, 150f), PhotoEditLogic.startBox(image, square = true))
    }

    @Test fun theBoxCutsItsShareOfThePicture() {
        assertEquals(PixelRect(0, 0, 400, 200), PhotoEditLogic.sourceRect(image, image, 400, 200))
        assertEquals(PixelRect(100, 0, 200, 200), PhotoEditLogic.sourceRect(EditBox(50f, 50f, 150f, 150f), image, 400, 200))
        // Outside the picture there is nothing to cut.
        assertNull(PhotoEditLogic.sourceRect(EditBox(0f, 0f, 200f, 40f), image, 400, 200))
    }

    @Test fun aDraggedCornerStaysInTheAreaAndASquareStaysSquare() {
        val box = EditBox(50f, 50f, 150f, 150f)
        assertEquals(EditBox(0f, 0f, 150f, 150f), PhotoEditLogic.dragCorner(box, left = true, top = true, dx = -500f, dy = -500f, areaW = 200f, areaH = 200f, minSide = 20f, square = false))
        assertEquals(EditBox(50f, 50f, 70f, 70f), PhotoEditLogic.dragCorner(box, left = false, top = false, dx = -500f, dy = -500f, areaW = 200f, areaH = 200f, minSide = 20f, square = false))
        val sq = PhotoEditLogic.dragCorner(box, left = false, top = false, dx = 30f, dy = 5f, areaW = 200f, areaH = 200f, minSide = 20f, square = true)
        assertEquals(sq.width, sq.height, 0.01f)
    }

    @Test fun aTurnedCutMapsBackToThePicture() {
        val rect = PixelRect(10, 20, 30, 40) // in the 100 x 200 picture as turned from 200 x 100
        assertEquals(PixelRect(20, 60, 40, 30), PhotoEditLogic.unrotate(rect, 90, 200, 100))
        assertEquals(PixelRect(140, 10, 40, 30), PhotoEditLogic.unrotate(rect, 270, 200, 100))
        assertEquals(PixelRect(160, 40, 30, 40), PhotoEditLogic.unrotate(rect, 180, 200, 100))
    }

    @Test fun animationsAndVectorArtAreNotEdited() {
        assertTrue(PhotoEditLogic.editable("image/heic"))
        assertFalse(PhotoEditLogic.editable("image/gif"))
        assertFalse(PhotoEditLogic.editable("image/svg+xml"))
        assertEquals("a.jpg" to "image/jpeg", PhotoEditLogic.editedName("a.heic", "image/heic"))
        assertEquals("b.png" to "image/png", PhotoEditLogic.editedName("b.png", "image/png"))
    }

    @Test fun selectableTextKeepsLinesAndNeverHiddenWords() {
        val text = selectableText("**bold** ||secret||\nsecond line", hidden = "Hidden")
        assertFalse(text.contains("secret"))
        assertFalse(text.contains("**"))
        assertTrue(text.contains("\n") && text.endsWith("second line"))
    }
}
