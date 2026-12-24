package com.cove.chat.data.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SearchNavLogicTest {
    @Test fun onlyTheNewestRequestIsTheLatest() {
        val jumps = LatestRequest()
        val first = jumps.begin()
        assertEquals(true, jumps.isLatest(first))
        val second = jumps.begin()
        assertEquals(false, jumps.isLatest(first))
        assertEquals(true, jumps.isLatest(second))
    }

    @Test fun theFirstStepLandsOnTheCurrentHit() {
        assertEquals(0, SearchNavLogic.step(0, false, 1, 12))
        assertEquals(1, SearchNavLogic.step(0, true, 1, 12))
    }

    @Test fun arrowsWrapAtTheEnds() {
        assertEquals(0, SearchNavLogic.step(11, true, 1, 12))
        assertEquals(11, SearchNavLogic.step(0, true, -1, 12))
        // A position past the end (results shrank) counts as the oldest hit.
        assertEquals(0, SearchNavLogic.step(9, true, 1, 3))
    }

    @Test fun nothingToStepThroughWithoutHits() {
        assertNull(SearchNavLogic.step(0, false, 1, 0))
        assertEquals(0, SearchNavLogic.clamp(3, 0))
    }

    @Test fun statusPicksTheRightState() {
        assertEquals(SearchNavLogic.Status.Idle, SearchNavLogic.Status.valueOf(SearchNavLogic.status(false, 0, true).name))
        assertEquals(SearchNavLogic.Status.Searching, SearchNavLogic.status(true, 0, true))
        assertEquals(SearchNavLogic.Status.Empty, SearchNavLogic.status(true, 0, false))
        // Hits show at once while the scan is still going.
        assertEquals(SearchNavLogic.Status.Results, SearchNavLogic.status(true, 4, true))
    }

    @Test fun positionFollowsTheMessageNotTheIndex() {
        assertEquals(2, SearchNavLogic.indexOfOrZero(listOf("a", "b", "c"), "c"))
        assertEquals(0, SearchNavLogic.indexOfOrZero(listOf("a", "b", "c"), "gone"))
        assertEquals(0, SearchNavLogic.indexOfOrZero(listOf("a"), null))
    }
}
