package com.cove.chat.notify

/** One notification per group of files, also when its parts arrive one by one. */
class GroupNotices {
    enum class Action { New, Update, Skip }

    private val shown = LinkedHashSet<String>()

    /**
     * What a part of the group [key] does. [lineShown]: its line is still in the chat's notification. A group whose
     * notification was read or swiped away is not announced again by a later part.
     */
    fun decide(key: String, lineShown: Boolean): Action = when {
        lineShown -> Action.Update
        !shown.add(key) -> Action.Skip
        else -> {
            if (shown.size > 200) shown.remove(shown.first())
            Action.New
        }
    }
}
