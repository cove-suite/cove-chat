package com.cove.chat.ui.components

import com.cove.chat.emoji.StickerUpload
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Test

class WebParityStringsTest {
    @After fun resetLanguage() {
        AppLanguage.code = "en"
    }

    @Test fun everyNewStringIsTranslatedIntoEveryLanguage() {
        val strings = listOf(
            "Select text", "Copy link", "Copied", "Custom emoji matching :{query}", "Edit {name}", "Edit photo", "Zoom",
            "Drag the corners to crop. Drag and pinch to move and zoom.", "Rotate 90 degrees", "Cancel", "Apply photo",
            "My stickers", "New pack", "Stickers are not available on this server.", "My packs", "You have not made any packs yet",
            "Edit", "Added from others", "Remove", "Create", "Pack name", "Packs: {packs} of {maxPacks} \u00b7 Storage: {used} of {max}",
            "Stickers: {count}", "Back", "Rename pack", "Save", "Add sticker", "Share to chat", "Delete pack",
            "Stickers: {count} of {max}", "This pack is empty. Add your first sticker.", "Move earlier", "Delete sticker", "Move later",
            "Delete \"{name}\" and all its stickers? This cannot be undone.", "Delete", "Shared in 1 chat", "Could not share the pack.",
            "Pick an emoji", "Emoji (optional)", "Add", "The emoji helps people find the sticker. It cannot be changed later.",
            "Images", "Videos", "Voice Notes", "Other Files", "Cached Messages", "items cached", "Clear All Cache", "Categories", "Clear",
            "Are you sure you want to clear all locally cached media and messages? Files will be re-downloaded from the server when opened.",
            "Opened attachments are decrypted into a private cache on this device.", "That image could not be read.",
            "You have reached the limit of sticker packs.", "Something went wrong. Please try again.",
        ) + StickerUpload.Problem.entries.map { it.message } +
            listOf("pack_not_found", "pack_limit_reached", "emoji_name_taken", "pack_uploads_disabled", "image_invalid", "sticker_invalid",
                "payload_too_large", "rate_limited", "service_unavailable", "forbidden", "unauthorized").map { StickerUpload.errorText(it, 400, null) }
        for (lang in listOf("fa", "ar", "ru", "tr")) {
            AppLanguage.code = lang
            val missing = strings.filter { AppLanguage.translate(it) == it }
            assertTrue("$lang is missing $missing", missing.isEmpty())
        }
    }
}
