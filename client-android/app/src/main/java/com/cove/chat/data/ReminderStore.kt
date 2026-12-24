package com.cove.chat.data

import com.cove.chat.data.model.Reminder
import com.cove.chat.data.model.ReminderLogic
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/** My waiting reminders, soonest first: loaded on connect and again after every `reminder_update`. */
object ReminderStore {
    private val _items = MutableStateFlow<List<Reminder>>(emptyList())
    val items: StateFlow<List<Reminder>> = _items.asStateFlow()

    @Volatile private var session = 0

    suspend fun refresh(load: suspend () -> Result<List<Reminder>>) {
        val mine = session
        load().onSuccess { if (mine == session) _items.value = ReminderLogic.sorted(it) }
    }

    fun put(r: Reminder) = _items.update { ReminderLogic.upsert(it, r) }

    fun remove(id: String) = _items.update { list -> list.filterNot { it.id == id } }

    /** Signing out, switching server, or a server without reminders. */
    fun reset() {
        session++
        _items.value = emptyList()
    }
}
