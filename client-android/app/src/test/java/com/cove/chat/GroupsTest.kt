package com.cove.chat

import com.cove.chat.data.model.FileMeta
import com.cove.chat.data.model.GroupMemory
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.albumLayout
import com.cove.chat.data.model.groupKey
import com.cove.chat.data.model.groupPreviewText
import com.cove.chat.data.model.isGrouped
import com.cove.chat.data.model.lastUnits
import com.cove.chat.data.model.moved
import com.cove.chat.data.model.pageKeepingGroups
import com.cove.chat.data.model.regroup
import com.cove.chat.data.outbox.OutBatch
import com.cove.chat.data.outbox.OutItem
import com.cove.chat.data.outbox.Picked
import com.cove.chat.data.outbox.SendStatus
import com.cove.chat.data.outbox.buildFeed
import com.cove.chat.data.outbox.planSend
import com.cove.chat.data.outbox.splitTooLarge
import com.cove.chat.notify.GroupNotices
import com.cove.chat.share.ShareInbox
import com.cove.chat.ui.components.GroupKind
import com.cove.chat.ui.components.groupCount
import com.cove.chat.ui.screens.loadsByItself
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.float
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

private fun msg(id: String, group: String? = null, pos: Int = 0, size: Int = 0, sender: String = "me", sentAt: String = "2026-01-01T10:00:00Z") =
    Message(
        id = id, channelId = "c", senderId = sender, type = "file", ciphertext = "", nonce = "n-$id", sentAt = sentAt,
        groupId = group, groupPos = pos, groupSize = size
    )

private fun picked(id: String, mime: String = "image/jpeg", asDocument: Boolean = false, size: Long = 10) =
    Picked(id, "content://x/$id", "$id.bin", mime, size, asDocument)

class GroupsTest {
    @Test fun layoutMatchesTheSharedCases() {
        val cases = Json.parseToJsonElement(File("../../docs/album-layout-cases.json").readText()).jsonArray
        assertTrue(cases.size > 5)
        for (case in cases) {
            val o = case.jsonObject
            val name = o.getValue("name").jsonPrimitive.content
            val grid = albumLayout(o.getValue("width").jsonPrimitive.float, o.getValue("ratios").jsonArray.map { it.jsonPrimitive.float })
            val boxes = o.getValue("boxes").jsonArray.map { b -> b.jsonArray.map { it.jsonPrimitive.float } }
            assertEquals(name, boxes.size, grid.boxes.size)
            boxes.zip(grid.boxes).forEach { (want, got) ->
                listOf(got.x, got.y, got.w, got.h).forEachIndexed { i, v -> assertEquals(name, want[i], v, 0.02f) }
            }
            assertEquals(name, o.getValue("height").jsonPrimitive.float, grid.height, 0.02f)
        }
    }

    @Test fun aGroupIsOneRowAndKeepsItsKey() {
        val older = msg("t", sender = "you")
        val a = msg("a", "g1234567", 0, 3)
        val b = msg("b", "g1234567", 1, 3)
        val c = msg("c", "g1234567", 2, 3)
        val one = buildFeed(listOf(b, older), emptyList(), "me", { null })
        val all = buildFeed(listOf(c, b, a, older), emptyList(), "me", { null })
        assertEquals(listOf("grp-me-g1234567", "t"), all.map { it.key })
        assertEquals(one[0].key, all[0].key)
        assertEquals(listOf("a", "b", "c"), all[0].parts.map { it.id })
        assertEquals("a", all[0].message.id)
        // The anchor goes: the next one takes over and the row stays.
        val left = buildFeed(listOf(c, b, older), emptyList(), "me", { null })
        assertEquals(all[0].key, left[0].key)
        assertEquals("b", left[0].message.id)
    }

    @Test fun anotherSendersSameGroupIdIsAnotherRow() {
        val rows = buildFeed(listOf(msg("b", "g1234567", 1, 2, "you"), msg("a", "g1234567", 0, 2)), emptyList(), "me", { null })
        assertEquals(2, rows.size)
    }

    @Test fun filesOnTheirWayJoinTheirRow() {
        val a = msg("a", "g1234567", 0, 2)
        val batch = OutBatch(
            "1", "c", "g1234567", "", "2026-01-01T10:00:00Z",
            listOf(OutItem(picked("p0"), 0, SendStatus.Sent, FileMeta(fileId = "f0", name = "a", mime = "image/png", size = 1, nonce = "")), OutItem(picked("p1"), 1))
        )
        val before = buildFeed(emptyList(), listOf(batch), "me", { null })
        assertEquals("grp-me-g1234567", before[0].key)
        assertTrue(before[0].pending)
        val after = buildFeed(listOf(a), listOf(batch), "me", { "f0" })
        assertEquals(1, after.size)
        assertEquals(before[0].key, after[0].key)
        assertEquals(listOf("p1"), after[0].batch!!.items.map { it.id })
    }

    @Test fun planPutsPicturesFirstInTens() {
        val files = (1..12).map { picked("i$it") } + picked("d", "application/pdf") + picked("v", "video/mp4")
        val planned = planSend(files, asOne = true)
        assertEquals(listOf(10, 3, 1), planned.map { it.items.size })
        assertEquals(listOf(true, true, false), planned.map { it.group })
        assertEquals("v", planned[1].items.last().id)
        assertEquals(14, planSend(files, asOne = false).size)
        assertTrue(planSend(files, asOne = false).none { it.group })
    }

    @Test fun tooLargeFilesAreNamed() {
        val (fits, names) = splitTooLarge(listOf(picked("a"), picked("b", size = 100)), 50)
        assertEquals(listOf("a"), fits.map { it.id })
        assertEquals(listOf("b.bin"), names)
    }

    @Test fun unreadCountsAGroupOnce() {
        val list = listOf(msg("t"), msg("a", "g1234567", 0, 2), msg("b", "g1234567", 1, 2), msg("u"))
        assertEquals(listOf("a", "b", "u"), lastUnits(list, 2).map { it.id })
        assertEquals(listOf("u"), lastUnits(list, 1).map { it.id })
        assertEquals(4, lastUnits(list, 9).size)
        assertEquals(0, lastUnits(list, 0).size)
    }

    @Test fun savedPageDoesNotCutAGroup() {
        val newest = listOf(msg("u"), msg("b", "g1234567", 1, 2), msg("a", "g1234567", 0, 2), msg("t"))
        assertEquals(listOf("u", "b", "a"), pageKeepingGroups(newest, 2).map { it.id })
        assertEquals(1, pageKeepingGroups(newest, 1).size)
    }

    @Test fun forwardedGroupsGetANewId() {
        val got = regroup(listOf(msg("a", "g1234567", 0, 3), msg("b", "g1234567", 2, 3), msg("t")), { "fresh123" })
        assertEquals(listOf("fresh123", "fresh123"), got.take(2).map { it!!.id })
        assertEquals(listOf(0, 1), got.take(2).map { it!!.pos })
        assertEquals(2, got[0]!!.size)
        assertNull(got[2])
        assertNull(regroup(listOf(msg("a", "g1234567", 0, 3)))[0])
    }

    @Test fun countsInFiveLanguages() {
        val photo = listOf(GroupKind.Photo)
        val mixed = listOf(GroupKind.Photo, GroupKind.Video)
        assertEquals("1 photo", groupCount(photo, 1, "en"))
        assertEquals("4 photos", groupCount(photo, 4, "en"))
        assertEquals("5 photos and videos", groupCount(mixed, 5, "en"))
        assertEquals("3 files", groupCount(listOf(GroupKind.File), 3, "en"))
        assertEquals("4 عکس", groupCount(photo, 4, "fa"))
        assertEquals("صورتان", groupCount(photo, 2, "ar"))
        assertEquals("4 صور", groupCount(photo, 4, "ar"))
        assertEquals("2 файла", groupCount(listOf(GroupKind.File), 2, "ru"))
        assertEquals("5 файлов", groupCount(listOf(GroupKind.File), 5, "ru"))
        assertEquals("21 файл", groupCount(listOf(GroupKind.File), 21, "ru"))
        assertEquals("4 fotoğraf", groupCount(photo, 4, "tr"))
    }

    @Test fun previewNamesTheGroupAndItsCaption() {
        fun meta(caption: String?) = FileMeta(fileId = "f", name = "a.jpg", mime = "image/jpeg", size = 1, nonce = "", caption = caption)
        val parts = listOf(msg("a", "g1234567", 0, 4), msg("b", "g1234567", 1, 4))
        assertEquals("2 photos", groupPreviewText(parts) { meta(null) })
        assertEquals("4 photos", groupPreviewText(parts.take(1)) { meta(null) })
        assertTrue(groupPreviewText(parts) { meta(if (it.id == "a") "Trip" else null) }.let { it.startsWith("2 photos, ") && "Trip" in it })
    }

    @Test fun memoryKeepsThePartsSeen() {
        GroupMemory.clear()
        GroupMemory.note(msg("b", "g1234567", 1, 2))
        assertEquals(listOf("a", "b"), GroupMemory.parts(msg("a", "g1234567", 0, 2)).map { it.id })
        assertEquals(2, GroupMemory.partsByNonce("c", "n-b")!!.size)
        GroupMemory.remove("b")
        assertNull(GroupMemory.partsByNonce("c", "n-b"))
    }

    @Test fun oneNotificationPerGroup() {
        val notices = GroupNotices()
        val key = msg("a", "g1234567", 0, 2).groupKey!!
        assertEquals(GroupNotices.Action.New, notices.decide(key, lineShown = false))
        assertEquals(GroupNotices.Action.Update, notices.decide(key, lineShown = true))
        // Read or swiped away: a later part stays quiet.
        assertEquals(GroupNotices.Action.Skip, notices.decide(key, lineShown = false))
    }

    @Test fun onlyFileMessagesWithTwoOrMoreAreGroups() {
        assertTrue(msg("a", "g1234567", 0, 2).isGrouped)
        assertFalse(msg("a", "g1234567", 0, 1).isGrouped)
        assertFalse(msg("a").isGrouped)
        assertFalse(msg("a", "g1234567", 0, 2).copy(type = "voice").isGrouped)
    }

    @Test fun groupPicturesLoadByThemselvesUpToEightMegabytes() {
        assertTrue(loadsByItself("image/webp", 8L * 1024 * 1024))
        assertFalse(loadsByItself("image/jpeg", 8L * 1024 * 1024 + 1))
        assertFalse(loadsByItself("video/mp4", 10))
    }

    @Test fun dragMovesOneItem() {
        assertEquals(listOf(2, 3, 1), listOf(1, 2, 3).moved(0, 2))
        assertEquals(listOf(1, 2, 3), listOf(1, 2, 3).moved(5, 0))
    }

    @Test fun sharedFilesMustComeFromAnotherAppsProvider() {
        assertTrue(ShareInbox.allowed("content", "media", "com.cove.chat"))
        assertFalse(ShareInbox.allowed("file", null, "com.cove.chat"))
        assertFalse(ShareInbox.allowed("content", "com.cove.chat.fileprovider", "com.cove.chat"))
        assertFalse(ShareInbox.allowed("content", "10@com.cove.chat.fileprovider", "com.cove.chat"))
    }
}
