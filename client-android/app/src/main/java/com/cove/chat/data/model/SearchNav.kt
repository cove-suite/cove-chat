package com.cove.chat.data.model

/** Tells the newest of several overlapping requests from the ones it replaced. */
class LatestRequest {
    private var current = 0

    /** Starts a request, which replaces every earlier one. */
    fun begin(): Int = ++current

    fun isLatest(id: Int): Boolean = id == current
}

/**
 * The position in the in-chat search results, as the search header shows it ("3 of 12"). Results are newest first, so
 * index 0 is the newest hit: the up arrow goes to an older hit (a higher index), the down arrow to a newer one.
 * Pure, so it is unit tested.
 */
object SearchNavLogic {
    /** [index] kept inside the results; 0 when there are none. */
    fun clamp(index: Int, total: Int): Int = if (total <= 0) 0 else index.coerceIn(0, total - 1)

    /**
     * Index after an arrow: [direction] 1 is the next older hit, -1 the next newer one, wrapping at the ends. The first
     * step ([visited] false) lands on the hit already counted as current instead of skipping past it. Null without hits.
     */
    fun step(index: Int, visited: Boolean, direction: Int, total: Int): Int? = when {
        total <= 0 -> null
        !visited -> clamp(index, total)
        else -> (clamp(index, total) + direction + total) % total
    }

    /** What the counter shows. */
    enum class Status { Idle, Searching, Empty, Results }

    /** [active] is whether a query or filter is set; [scanning] whether the history scan is still running. */
    fun status(active: Boolean, total: Int, scanning: Boolean): Status = when {
        !active -> Status.Idle
        total > 0 -> Status.Results
        scanning -> Status.Searching
        else -> Status.Empty
    }

    /** Index of [id] in the results, or 0 when it is gone (a changed query). */
    fun indexOfOrZero(ids: List<String>, id: String?): Int = if (id == null) 0 else ids.indexOf(id).coerceAtLeast(0)
}
