package com.cove.chat.ui.screens

import com.cove.chat.data.FolderStore
import com.cove.chat.data.FoldersPut
import com.cove.chat.data.FoldersTransport
import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.ChannelPrefs
import com.cove.chat.data.model.Folder
import com.cove.chat.data.model.FolderChange
import com.cove.chat.data.model.FolderMerge
import com.cove.chat.data.model.FolderProblem
import com.cove.chat.data.model.FolderProblemException
import com.cove.chat.data.model.FolderRules
import com.cove.chat.data.model.FoldersState
import com.cove.chat.data.model.prefsPatchBody
import com.cove.chat.data.model.withPrefs
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FolderLogicTest {
    private fun chat(id: String, unread: Int = 0, dm: Boolean = false, archived: Boolean = false, marked: Boolean = false, muted: Boolean = false, at: String = "") =
        Channel(
            id = id, name = if (dm) "" else id, members = if (dm) listOf("me", id) else listOf("me"),
            unreadCount = unread, archived = archived, markedUnread = marked,
            mutedUntil = if (muted) ChatListLogic.MUTED_ALWAYS else null, lastMessageAt = at
        )

    private val work = Folder("w", "Work", "laptop", listOf("a", "gone", "c"))
    private val channels = listOf(
        chat("a", unread = 3, at = "1"), chat("b", unread = 1, dm = true, muted = true, at = "2"),
        chat("c", archived = true, marked = true, at = "3"), chat("d", at = "4")
    )

    @Test fun tabsShowTheirChatsAndFoldersKeepArchivedOnes() {
        fun ids(tab: String) = FolderLogic.tabChats(channels, tab, listOf(work)).map { it.id }
        assertEquals(listOf("d", "b", "a"), ids(FolderLogic.ALL))
        assertEquals(listOf("b"), ids(FolderLogic.DIRECT))
        assertEquals(listOf("d", "a"), ids(FolderLogic.GROUPS))
        assertEquals(listOf("c", "a"), ids("w"))
        assertTrue(FolderLogic.tabChats(channels, "w", listOf(work)).first().archived)
    }

    @Test fun badgeCountsUnmutedChatsWithUnreadMessagesOnly() {
        assertEquals(1, FolderLogic.badge(channels, 0))
        assertEquals(3, FolderLogic.unreadTotal(channels))
    }

    @Test fun unreadFilterKeepsMarkedAndTheOpenChat() {
        assertEquals(listOf("a", "b", "c"), FolderLogic.filtered(channels, true, null).map { it.id })
        assertEquals(listOf("a", "b", "c", "d"), FolderLogic.filtered(channels, true, "d").map { it.id })
        assertEquals(channels, FolderLogic.filtered(channels, false, null))
    }

    @Test fun menuAndDot() {
        assertTrue(FolderLogic.offersMarkRead(chat("x", unread = 1)))
        assertTrue(FolderLogic.offersMarkRead(chat("x", marked = true)))
        assertFalse(FolderLogic.offersMarkRead(chat("x")))
        assertTrue(FolderLogic.showsDot(chat("x", marked = true)))
        assertFalse(FolderLogic.showsDot(chat("x", unread = 2, marked = true)))
    }

    @Test fun markedUnreadTravelsInPrefs() {
        assertEquals("""{"marked_unread":true}""", prefsPatchBody(markedUnread = true).toString())
        val ch = chat("x", unread = 2).withPrefs(ChannelPrefs("x", markedUnread = true))
        assertTrue(ch.markedUnread)
        assertEquals(2, ch.unreadCount)
    }

    @Test fun swipeFollowsTheLayoutDirection() {
        val keys = listOf("all", "direct", "groups")
        assertEquals("groups", FolderLogic.swipeTarget(keys, "direct", -100f, 50f, false))
        assertEquals("all", FolderLogic.swipeTarget(keys, "direct", -100f, 50f, true))
        assertEquals("direct", FolderLogic.swipeTarget(keys, "direct", -10f, 50f, false))
        assertEquals("all", FolderLogic.swipeTarget(keys, "all", 100f, 50f, false))
    }

    @Test fun editKeepsWhatAnotherDeviceChanged() {
        val theirs = listOf(Folder("w", "Renamed there", "star", listOf("a", "z")), Folder("h", "Home"))
        val merged = FolderMerge.apply(theirs, FolderChange.Edit("w", added = listOf("b"), removed = setOf("a"), move = 1))
        assertEquals(listOf("h", "w"), merged.map { it.id })
        assertEquals(Folder("w", "Renamed there", "star", listOf("z", "b")), merged[1])
    }

    @Test fun changesThatCannotApplyAreRefused() {
        fun problem(list: List<Folder>, c: FolderChange) = (runCatching { FolderMerge.apply(list, c) }.exceptionOrNull() as? FolderProblemException)?.problem
        val full = (1..FolderRules.MAX_FOLDERS).map { Folder("$it", "f") }
        assertEquals(FolderProblem.TooManyFolders, problem(full, FolderChange.Add(Folder("n", "n"))))
        assertEquals(FolderProblem.Gone, problem(emptyList(), FolderChange.SetChat("w", "a", true)))
        val packed = listOf(Folder("w", "w", channelIds = (1..FolderRules.MAX_CHATS).map { "$it" }))
        assertEquals(FolderProblem.TooManyChats, problem(packed, FolderChange.SetChat("w", "x", true)))
        assertNull(problem(packed, FolderChange.SetChat("w", "1", false)))
        assertFalse(FolderRules.validName("   "))
        assertFalse(FolderRules.validName("x".repeat(25)))
        assertTrue(FolderRules.validName(" " + "x".repeat(24) + " "))
    }

    @Test fun undoPutsTheFolderBackInItsPlace() {
        val list = listOf(Folder("a", "a"), Folder("b", "b"), Folder("c", "c"))
        val without = FolderMerge.apply(list, FolderChange.Delete("b"))
        assertEquals(list, FolderMerge.apply(without, FolderChange.Restore(list[1], 1)))
    }

    private class Server(var state: FoldersState) : FoldersTransport {
        var fail = false
        var alwaysConflict = false
        var puts = 0
        override suspend fun get() = Result.success(state)
        override suspend fun put(state: FoldersState): Result<FoldersPut> {
            puts++
            if (fail) return Result.failure(Exception("offline"))
            if (alwaysConflict || state.version != this.state.version) return Result.success(FoldersPut.Conflict(this.state))
            this.state = state.copy(version = state.version + 1)
            return Result.success(FoldersPut.Saved(this.state))
        }
    }

    private fun run(server: Server, between: () -> Unit, change: FolderChange): Pair<FoldersState?, List<String>> = runBlocking {
        val store = FolderStore(server, this)
        store.refresh().join()
        between()
        val errors = mutableListOf<String>()
        store.change(change) { errors += it }.join()
        store.state.value to errors
    }

    @Test fun conflictMergesTheChangeAndSavesOnceMore() {
        val server = Server(FoldersState(1, listOf(Folder("w", "Work"))))
        val (state, errors) = run(server, { server.state = FoldersState(2, listOf(Folder("w", "Job"), Folder("h", "Home"))) }, FolderChange.SetChat("w", "a", true))
        assertTrue(errors.isEmpty())
        assertEquals(2, server.puts)
        assertEquals(FoldersState(3, listOf(Folder("w", "Job", channelIds = listOf("a")), Folder("h", "Home"))), state)
    }

    @Test fun failureAndASecondConflictRollBack() {
        val start = FoldersState(1, listOf(Folder("w", "Work")))
        val offline = Server(start).apply { fail = true }
        val (afterFailure, errors) = run(offline, {}, FolderChange.Delete("w"))
        assertEquals(start, afterFailure)
        assertEquals(listOf("offline"), errors)

        val busy = Server(start).apply { alwaysConflict = true }
        val (afterConflict, conflictErrors) = run(busy, {}, FolderChange.Delete("w"))
        assertEquals(start, afterConflict)
        assertEquals(2, busy.puts)
        assertEquals(1, conflictErrors.size)
    }
}
