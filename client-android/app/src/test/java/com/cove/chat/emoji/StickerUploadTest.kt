package com.cove.chat.emoji

import com.cove.chat.data.model.PackQuota
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StickerUploadTest {
    private val quota = PackQuota(maxPacks = 2, maxStickersPerPack = 3, maxStorageBytes = 100, ownedPacks = 1, usedStorageBytes = 10)

    @Test fun filesAreCheckedAgainstTypeSizeAndQuota() {
        assertNull(StickerUpload.check("image/png", 100, quota, 0))
        assertEquals(StickerUpload.Problem.Type, StickerUpload.check("image/bmp", 100, quota, 0))
        assertEquals(StickerUpload.Problem.TooLarge, StickerUpload.check("image/png", 4L * 1024 * 1024 + 1, quota, 0))
        assertEquals(StickerUpload.Problem.PackFull, StickerUpload.check("image/png", 100, quota, 3))
        assertEquals(StickerUpload.Problem.StorageFull, StickerUpload.check("image/png", 100, quota.copy(usedStorageBytes = 100), 0))
        assertEquals(StickerUpload.Problem.UploadsDisabled, StickerUpload.check("image/png", 100, quota.copy(userUploadsEnabled = false), 0))
    }

    @Test fun aNewPackNeedsUploadsOnAndRoomForIt() {
        assertNull(StickerUpload.createProblem(quota))
        assertEquals("You have reached the limit of sticker packs.", StickerUpload.createProblem(quota.copy(ownedPacks = 2)))
        assertEquals("Sticker uploads are turned off on this server.", StickerUpload.createProblem(quota.copy(userUploadsEnabled = false)))
    }

    @Test fun animatedPicturesAreRecognised() {
        fun webp(flags: Int) = "RIFF0000WEBPVP8X".toByteArray() + byteArrayOf(10, 0, 0, 0, flags.toByte(), 0, 0, 0)
        assertTrue(StickerUpload.isAnimated(webp(0x02), "image/webp"))
        assertFalse(StickerUpload.isAnimated(webp(0x10), "image/webp"))
        val frame = byteArrayOf(0x21, 0xF9.toByte(), 0x04, 0, 0, 0, 0, 0)
        val head = ByteArray(13)
        assertTrue(StickerUpload.isAnimated(head + frame + frame, "image/gif"))
        assertFalse(StickerUpload.isAnimated(head + frame, "image/gif"))
        assertFalse(StickerUpload.isAnimated(head, "image/png"))
    }

    @Test fun sizesShrinkIntoTheBoxAndOrderMoves() {
        assertEquals(512 to 256, StickerUpload.fitWithin(1024, 512, 512))
        assertEquals(100 to 40, StickerUpload.fitWithin(100, 40, 512))
        assertEquals(listOf("b", "a", "c"), StickerUpload.moved(listOf("a", "b", "c"), 1, 0))
        assertEquals(listOf("a"), StickerUpload.moved(listOf("a"), 0, 1))
    }

    @Test fun errorsComeFromTheCodeFirst() {
        assertEquals("The file is too large.", StickerUpload.errorText(null, 413, "nope"))
        assertEquals("Owned by a plugin", StickerUpload.errorText("plugin_owned", 409, "Owned by a plugin"))
        assertEquals("Something went wrong. Please try again.", StickerUpload.errorText(null, null, "socket closed"))
    }
}
