package com.cove.chat.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

/**
 * Syntax colours for code blocks, the same values as the web `--code-*` tokens (client-web `index.css`). The code
 * surface is a fixed panel per mode, so every theme gets readable colours; each is at least 4.5:1 on [bg].
 */
@Immutable
data class CodeColors(
    val bg: Color,
    val keyword: Color,
    val string: Color,
    val comment: Color,
    val number: Color,
    val type: Color,
    val function: Color,
)

val DarkCodeColors = CodeColors(
    bg = Color(0xFF0A1017),
    keyword = Color(0xFFC9A3F2),
    string = Color(0xFF9FD3A6),
    comment = Color(0xFF8793A5),
    number = Color(0xFFF2B880),
    type = Color(0xFF8EC5F0),
    function = Color(0xFFF0D48A),
)

val LightCodeColors = CodeColors(
    bg = Color(0xFFEFE8DB),
    keyword = Color(0xFF7A3E9D),
    string = Color(0xFF2F6B3A),
    comment = Color(0xFF675F53),
    number = Color(0xFF9A4A0B),
    type = Color(0xFF1F5D8C),
    function = Color(0xFF7A5A00),
)

/** The code colours for the current light or dark palette. */
@Composable
fun codeColors(): CodeColors = if (CoveTheme.extendedColors.dark) DarkCodeColors else LightCodeColors
