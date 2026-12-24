package com.cove.chat.data.model

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** One chat folder of `GET /api/me/folders`. */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class Folder(
    val id: String,
    val name: String,
    @EncodeDefault val icon: String = FolderRules.DEFAULT_ICON,
    @EncodeDefault @SerialName("channel_ids") val channelIds: List<String> = emptyList()
)

/** The whole ordered list with its version; also the PUT body and the `folders_update` event. */
@Serializable
data class FoldersState(val version: Long, val folders: List<Folder>)

object FolderRules {
    const val MAX_FOLDERS = 20
    const val MAX_CHATS = 200
    const val MAX_NAME = 24
    const val DEFAULT_ICON = "folder"
    val ICONS = listOf("folder", "home", "laptop", "star", "users", "bot", "music", "plane", "dumbbell")

    /** Trimmed, 1 to [MAX_NAME] characters. */
    fun validName(name: String): Boolean = name.trim().let { it.isNotEmpty() && it.codePointCount(0, it.length) <= MAX_NAME }
}

/**
 * One change the person made to their folders. It is kept as a change (not as the resulting list) so that a version
 * conflict can apply it again on top of what another device saved.
 */
sealed interface FolderChange {
    data class Add(val folder: Folder) : FolderChange

    /** Only what the editor really changed: null / empty parts leave the other device's values alone. */
    data class Edit(
        val id: String,
        val name: String? = null,
        val icon: String? = null,
        val added: List<String> = emptyList(),
        val removed: Set<String> = emptySet(),
        /** Places to move the folder, negative = earlier. */
        val move: Int = 0
    ) : FolderChange

    data class SetChat(val id: String, val channelId: String, val member: Boolean) : FolderChange
    data class Move(val id: String, val delta: Int) : FolderChange
    data class Delete(val id: String) : FolderChange

    /** Undo of a delete: the folder comes back at its old place. */
    data class Restore(val folder: Folder, val index: Int) : FolderChange
}

/** Why a change cannot be applied; [text] is the English message shown. */
enum class FolderProblem(val text: String) {
    Gone("That folder was deleted."),
    TooManyFolders("You can have up to 20 folders."),
    TooManyChats("A folder can hold up to 200 chats.")
}

class FolderProblemException(val problem: FolderProblem) : Exception(problem.text)

object FolderMerge {
    private fun moved(list: List<Folder>, id: String, delta: Int): List<Folder> {
        val i = list.indexOfFirst { it.id == id }
        if (i < 0) return list
        val j = (i + delta).coerceIn(0, list.lastIndex)
        return if (i == j) list else list.toMutableList().apply { add(j, removeAt(i)) }
    }

    private fun change(list: List<Folder>, id: String, f: (Folder) -> Folder): List<Folder> {
        if (list.none { it.id == id }) throw FolderProblemException(FolderProblem.Gone)
        return list.map { if (it.id == id) f(it) else it }
    }

    private fun checked(folder: Folder): Folder {
        if (folder.channelIds.size > FolderRules.MAX_CHATS) throw FolderProblemException(FolderProblem.TooManyChats)
        return folder
    }

    private fun insert(list: List<Folder>, folder: Folder, index: Int): List<Folder> {
        if (list.any { it.id == folder.id }) return list
        if (list.size >= FolderRules.MAX_FOLDERS) throw FolderProblemException(FolderProblem.TooManyFolders)
        return list.toMutableList().apply { add(index.coerceIn(0, size), checked(folder)) }
    }

    /** [list] with [c] applied; throws [FolderProblemException] when that is no longer possible. */
    fun apply(list: List<Folder>, c: FolderChange): List<Folder> = when (c) {
        is FolderChange.Add -> insert(list, c.folder, list.size)
        is FolderChange.Restore -> insert(list, c.folder, c.index)
        is FolderChange.Delete -> list.filter { it.id != c.id }
        is FolderChange.Move -> moved(list, c.id, c.delta)
        is FolderChange.SetChat -> change(list, c.id) { f ->
            val has = c.channelId in f.channelIds
            when {
                has == c.member -> f
                c.member -> checked(f.copy(channelIds = f.channelIds + c.channelId))
                else -> f.copy(channelIds = f.channelIds - c.channelId)
            }
        }
        is FolderChange.Edit -> moved(change(list, c.id) { f ->
            val kept = f.channelIds.filter { it !in c.removed }
            val ids = kept + c.added.filter { it !in kept }
            val next = f.copy(name = c.name ?: f.name, icon = c.icon ?: f.icon, channelIds = ids)
            if (ids.size > f.channelIds.size) checked(next) else next
        }, c.id, c.move)
    }
}
