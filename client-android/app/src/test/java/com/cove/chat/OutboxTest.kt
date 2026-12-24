package com.cove.chat

import com.cove.chat.data.model.FileMeta
import com.cove.chat.data.model.GroupFields
import com.cove.chat.data.outbox.Outbox
import com.cove.chat.data.outbox.OutboxIo
import com.cove.chat.data.outbox.Picked
import com.cove.chat.data.outbox.SendStatus
import com.cove.chat.ui.screens.MentionExtractor
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class Sent(val meta: FileMeta, val reply: String?, val group: GroupFields?)

private class FakeIo : OutboxIo {
    val uploads = LinkedHashMap<String, CompletableDeferred<Boolean>>()
    var started = mutableListOf<String>()
    val sent = mutableListOf<Sent>()

    override suspend fun upload(channelId: String, picked: Picked, onProgress: (Float) -> Unit): FileMeta {
        started.add(picked.id)
        val done = CompletableDeferred<Boolean>().also { uploads[picked.id] = it }
        if (!done.await()) error("no")
        return FileMeta(fileId = "f-" + picked.id, name = picked.name, mime = picked.mime, size = 1, nonce = "")
    }

    override suspend fun send(channelId: String, meta: FileMeta, replyToId: String?, mentions: MentionExtractor.Result, group: GroupFields?): Boolean {
        sent.add(Sent(meta, replyToId, group))
        return true
    }
}

private fun files(vararg ids: String) = ids.map { Picked(it, "content://x/$it", it, "image/jpeg", 1, false) }

private suspend fun settle() = repeat(50) { yield() }

class OutboxTest {
    private fun run(block: suspend (Outbox, FakeIo) -> Unit) = runBlocking {
        val scope = CoroutineScope(coroutineContext + Job())
        val io = FakeIo()
        block(Outbox(scope, io, echoMs = 60_000, now = { "2026-01-01T10:00:00Z" }), io)
        scope.cancel()
    }

    private fun Outbox.statuses() = batches.value.flatMap { it.items }.map { it.status }

    @Test fun twoAtATimeThenAllInOrder() = run { box, io ->
        box.send("c", files("a", "b", "c"), asOne = true, caption = " Trip ", replyToId = "r")
        settle()
        assertEquals(listOf("a", "b"), io.started)
        io.uploads.getValue("b").complete(true)
        settle()
        assertEquals(listOf("a", "b", "c"), io.started)
        assertTrue(io.sent.isEmpty())
        io.uploads.getValue("c").complete(true)
        io.uploads.getValue("a").complete(true)
        settle()
        assertEquals(listOf("f-a", "f-b", "f-c"), io.sent.map { it.meta.fileId })
        assertEquals(listOf(0, 1, 2), io.sent.map { it.group!!.pos })
        assertEquals(listOf(3, 3, 3), io.sent.map { it.group!!.size })
        assertEquals(listOf("Trip", null, null), io.sent.map { it.meta.caption })
        assertEquals(listOf("r", null, null), io.sent.map { it.reply })
        listOf("a", "b", "c").forEach { box.onEcho("c", "f-$it") }
        assertTrue(box.batches.value.isEmpty())
    }

    @Test fun aFailedFileKeepsItsPlaceAndCanBeSentAgain() = run { box, io ->
        box.send("c", files("a", "b"), asOne = true, caption = "Hi")
        settle()
        io.uploads.getValue("a").complete(false)
        io.uploads.getValue("b").complete(true)
        settle()
        assertEquals(listOf("f-b"), io.sent.map { it.meta.fileId })
        assertEquals("Hi", io.sent[0].meta.caption)
        assertEquals(1, io.sent[0].group!!.pos)
        assertEquals(2, io.sent[0].group!!.size)
        assertEquals(listOf(SendStatus.Failed, SendStatus.Sent), box.statuses())
        box.retry("a")
        settle()
        io.uploads.getValue("a").complete(true)
        settle()
        assertEquals(0, io.sent[1].group!!.pos)
        assertEquals(2, io.sent[1].group!!.size)
    }

    @Test fun refusals() = run { box, io ->
        box.send("c", files("a", "b"), asOne = true)
        settle()
        io.uploads.values.toList().forEach { it.complete(true) }
        settle()
        val id = io.sent[0].group!!.id
        box.onError("c", "group_position_taken", id, 0)
        assertEquals(1, box.batches.value.single().items.size)
        box.onError("c", "group_closed", id, 1)
        settle()
        assertNull(io.sent.last().group)
        box.onError("c", "group_invalid", id, 1)
        assertEquals(listOf(SendStatus.Failed), box.statuses())
        box.discard("b")
        assertTrue(box.batches.value.isEmpty())
    }

    @Test fun separateFilesCarryNoGroup() = run { box, io ->
        box.send("c", files("a", "b"), asOne = false, caption = "x")
        settle()
        io.uploads.values.toList().forEach { it.complete(true) }
        settle()
        assertEquals(listOf(null, null), io.sent.map { it.group })
        assertEquals(listOf("x", null), io.sent.map { it.meta.caption })
    }
}
