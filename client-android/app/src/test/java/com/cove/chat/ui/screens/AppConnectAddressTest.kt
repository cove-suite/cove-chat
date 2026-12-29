package com.cove.chat.ui.screens

import org.junit.Assert.assertEquals
import org.junit.Test

class AppConnectAddressTest {
    private fun address(typed: String, path: String = "/cove/connect") =
        MarketplaceLogic.connectAddress(typed, path, "https://chat.example.com/")

    private fun opened(origin: String) = AppAddress.Open("$origin/cove/connect?server=https%3A%2F%2Fchat.example.com")

    @Test
    fun acceptedAddresses() {
        listOf(
            "boards.example.com" to "https://boards.example.com",
            "  HTTPS://Boards.Example.com/ " to "https://boards.example.com",
            "boards.example.com:8443" to "https://boards.example.com:8443",
            "http://localhost:3000" to "http://localhost:3000",
        ).forEach { (typed, origin) -> assertEquals(typed, opened(origin), address(typed)) }
    }

    @Test
    fun refusedAddresses() {
        listOf(
            "" to "address_required",
            "http://boards.example.com" to "needs_https",
            "http://localhost.example.com" to "needs_https",
            "ftp://boards.example.com" to "bad_address",
            "boards.example.com/x" to "bad_address",
            "boards.example.com?a=1" to "bad_address",
            "user@boards.example.com" to "bad_address",
            "boards.example.com\\@evil.com" to "bad_address",
            "boards example.com" to "bad_address",
            "boards.example.com:0" to "bad_address",
            "https://" to "bad_address",
        ).forEach { (typed, reason) -> assertEquals(typed, AppAddress.Problem(reason), address(typed)) }
        listOf("", "x", "//evil.com", "/a/../b", "/a?b=1", "/a@b").forEach {
            assertEquals(it, AppAddress.Problem("bad_address"), address("boards.example.com", it))
        }
    }
}
