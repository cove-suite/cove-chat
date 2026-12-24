package com.cove.chat.data

import com.cove.chat.data.model.FolderChange
import com.cove.chat.data.model.FolderMerge
import com.cove.chat.data.model.FolderProblemException
import com.cove.chat.data.model.FoldersState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Answer of a folders PUT. [Conflict.current] is null when the 409 did not carry the state. */
sealed interface FoldersPut {
    data class Saved(val state: FoldersState) : FoldersPut
    data class Conflict(val current: FoldersState?) : FoldersPut
}

interface FoldersTransport {
    suspend fun get(): Result<FoldersState>
    suspend fun put(state: FoldersState): Result<FoldersPut>
}

/**
 * The person's chat folders for the whole app. A change shows at once and is saved in turn; when saving fails it drops
 * out again (rollback). A 409 applies the one change to the newer state and saves once more. All calls belong on the
 * scope's (main) thread.
 */
class FolderStore(private val transport: FoldersTransport, private val scope: CoroutineScope) {
    private var confirmed: FoldersState? = null
    private val pending = mutableListOf<FolderChange>()
    private val saving = Mutex()
    private var session = 0

    private val _state = MutableStateFlow<FoldersState?>(null)

    /** What to show, pending changes included; null until loaded. */
    val state: StateFlow<FoldersState?> = _state.asStateFlow()

    private fun publish() {
        _state.value = confirmed?.let { base ->
            base.copy(folders = pending.fold(base.folders) { list, c -> runCatching { FolderMerge.apply(list, c) }.getOrDefault(list) })
        }
    }

    /** Takes a state from the server (load or `folders_update`); an older version than the known one is ignored. */
    fun onServerState(s: FoldersState) {
        if (s.version < (confirmed?.version ?: Long.MIN_VALUE)) return
        confirmed = s
        publish()
    }

    fun refresh(): Job = scope.launch {
        val mine = session
        transport.get().onSuccess { if (mine == session) onServerState(it) }
    }

    /** Signing out or switching server. */
    fun reset() {
        session++
        confirmed = null
        pending.clear()
        publish()
    }

    fun change(c: FolderChange, onError: (String) -> Unit): Job {
        val now = _state.value
        val problem = if (now == null) "Couldn't save the folder." else runCatching { FolderMerge.apply(now.folders, c) }.exceptionOrNull()?.message
        if (problem != null) {
            onError(problem)
            return Job().apply { complete() }
        }
        val mine = session
        pending.add(c)
        publish()
        return scope.launch {
            saving.withLock {
                if (mine != session) return@launch
                val error = try {
                    save(c, mine)
                    null
                } catch (e: FolderProblemException) {
                    e.message
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    e.message ?: "Couldn't save the folder."
                }
                if (mine != session) return@launch
                pending.remove(c)
                publish()
                error?.let(onError)
            }
        }
    }

    private suspend fun save(c: FolderChange, mine: Int) {
        repeat(2) {
            val base = confirmed ?: return
            val next = FolderMerge.apply(base.folders, c)
            if (next == base.folders) return
            val answer = transport.put(FoldersState(base.version, next)).getOrThrow()
            if (mine != session) return
            when (answer) {
                is FoldersPut.Saved -> return onServerState(answer.state)
                is FoldersPut.Conflict -> {
                    val current = answer.current ?: transport.get().getOrThrow()
                    if (mine != session) return
                    confirmed = current
                }
            }
        }
        throw IllegalStateException("Couldn't save the folder.")
    }
}
