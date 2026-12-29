package com.cove.chat.data

import com.cove.chat.data.local.StorageCategory
import com.cove.chat.data.local.StorageStats
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class StorageStatsTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun put(path: String, size: Int) = File(tmp.root, path).apply { parentFile!!.mkdirs(); writeBytes(ByteArray(size)) }

    @Test fun filesAreSortedByWhereTheyAreAndWhatTheyAre() {
        assertEquals(StorageCategory.Images, StorageStats.categoryOf("attachments/a.JPG"))
        assertEquals(StorageCategory.Images, StorageStats.categoryOf("media/0f3a"))
        assertEquals(StorageCategory.Videos, StorageStats.categoryOf("video/vid_1.mp4"))
        assertEquals(StorageCategory.Voices, StorageStats.categoryOf("voice_12.m4a"))
        assertEquals(StorageCategory.Voices, StorageStats.categoryOf("attachments/voice_9.webm"))
        assertEquals(StorageCategory.Files, StorageStats.categoryOf("attachments/notes.pdf"))
        assertEquals(StorageCategory.Messages, StorageStats.categoryOf("cove/m-1.json"))
        assertNull(StorageStats.categoryOf("maps/1.png"))
        assertNull(StorageStats.categoryOf("updates/app.apk"))
    }

    @Test fun clearingOneKindLeavesTheRest() {
        val picture = put("attachments/a.png", 10)
        val doc = put("attachments/a.pdf", 20)
        val map = put("maps/1.png", 30)
        put("cove/m-1.json", 5)
        val read = StorageStats.read(tmp.root) { 7 }
        assertEquals(1, read.getValue(StorageCategory.Images).count)
        assertEquals(20L, read.getValue(StorageCategory.Files).bytes)
        assertEquals(7, read.getValue(StorageCategory.Messages).count)
        StorageStats.clear(tmp.root, setOf(StorageCategory.Images))
        assertFalse(picture.exists())
        assertTrue(doc.exists())
        StorageStats.clear(tmp.root, StorageCategory.entries.toSet())
        assertTrue(map.exists())
        assertTrue(File(tmp.root, "cove").isDirectory)
    }

    @Test fun countsReadNaturally() {
        assertEquals("1 file", StorageStats.countLabel(StorageCategory.Images, 1, "en"))
        assertEquals("2 voice notes", StorageStats.countLabel(StorageCategory.Voices, 2, "en"))
        assertEquals("5 файлов", StorageStats.countLabel(StorageCategory.Files, 5, "ru"))
    }
}
