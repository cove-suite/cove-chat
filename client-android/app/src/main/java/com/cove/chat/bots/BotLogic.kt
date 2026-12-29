package com.cove.chat.bots

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import java.net.URI
import java.text.Normalizer

/**
 * Pure logic of the Bot API on Android (mirrors client-web `domains/bots/utils`): parsing `bot` message bodies,
 * slash-command autocomplete and parsing, and the action-menu state rules. No Android classes, so it runs on the JVM.
 */
object BotLogic {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    private val styles = setOf("primary", "secondary", "danger")

    // ── Bot messages ─────────────────────────────────────────────────────────────────────────────────────────────

    /** Only http(s) links are ever opened from a button; anything else (javascript:, data:) is refused. */
    fun isSafeButtonUrl(raw: String): Boolean {
        if (raw.isBlank() || raw.length > 2048) return false
        val uri = runCatching { URI(raw.trim()) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase()
        return (scheme == "https" || scheme == "http") && !uri.host.isNullOrEmpty() && uri.userInfo == null
    }

    /** What a request button may ask for. */
    val REQUESTS = setOf("location", "contact")

    private fun parseButton(e: JsonElement): BotButton? {
        val o = e as? JsonObject ?: return null
        val label = (o["label"] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty()
        if (label.isEmpty()) return null
        val customId = (o["custom_id"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }
        val url = (o["url"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }
        val rawRequest = (o["request"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }
        // An unknown request (from a newer server) drops the button; exactly one of callback, link or request is allowed.
        if (rawRequest != null && rawRequest !in REQUESTS) return null
        if (listOfNotNull(customId, url, rawRequest).size != 1) return null
        if (url != null && !isSafeButtonUrl(url)) return null
        val style = (o["style"] as? JsonPrimitive)?.contentOrNull?.takeIf { it in styles } ?: "secondary"
        val disabled = (o["disabled"] as? JsonPrimitive)?.booleanOrNull == true
        return BotButton(label, style, customId, url, disabled, rawRequest)
    }

    /**
     * Parses the decrypted body of a `bot` message. This is the trust boundary on the client: unknown fields are
     * ignored, malformed buttons dropped, unsafe links removed, and the grid capped at 5x5 like the server.
     * Returns null when the text is not a bot message body at all.
     */
    fun parseBotMessage(text: String?): BotMessageBody? {
        if (text.isNullOrBlank()) return null
        val root = runCatching { json.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return null
        val body = (root["text"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        val rows = ((root["buttons"] as? JsonArray) ?: JsonArray(emptyList())).take(5).mapNotNull { row ->
            (row as? JsonArray)?.take(5)?.mapNotNull(::parseButton)?.takeIf { it.isNotEmpty() }
        }
        val plain = (root["format"] as? JsonPrimitive)?.takeIf { it.isString }?.content == "plain"
        return BotMessageBody(body, rows, plain)
    }

    /** Plain text of a bot message for previews and quotes; [keepHidden] is for the owner's export. */
    fun preview(text: String?, keepHidden: Boolean = false): String {
        val body = parseBotMessage(text) ?: return ""
        return if (body.plain || (keepHidden && "||" in body.text)) body.text else com.cove.chat.ui.components.plainPreview(body.text)
    }

    private val botName = Regex("^[a-z0-9][a-z0-9_.-]{1,31}$")

    /** Mirrors the server rule for bot names (the server is the authority; this only saves a round trip). */
    fun isValidBotName(name: String): Boolean = botName.matches(name)

    // ── Slash commands ───────────────────────────────────────────────────────────────────────────────────────────

    const val MAX_SUGGESTIONS = 8

    private const val ZWNJ = "\u200C"

    /** How command names are compared: lower case, NFC, no ZWNJ, Arabic yeh and kaf as the Persian letters. */
    fun foldCommand(value: String): String {
        // The dotted capital I of Turkish lowers to a plain i, as the server does it.
        val lower = Normalizer.normalize(value.replace(ZWNJ, ""), Normalizer.Form.NFC).replace('\u0130', 'i').lowercase()
        return Normalizer.normalize(lower.replace('\u064A', '\u06CC').replace('\u0649', '\u06CC').replace('\u0643', '\u06A9'), Normalizer.Form.NFC)
    }

    private val labelChars = Regex("[\\p{L}\\p{M}\\p{N}_-]+(?:\\u200C[\\p{L}\\p{M}\\p{N}_-]+)*")

    /** Invisible characters that Unicode files under letters or marks. */
    private val invisible = Regex("[\\u034F\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u3164\\uFE00-\\uFE0F\\uFFA0\\x{E0000}-\\x{E0FFF}]")

    /** Letters, marks, digits, `_` and `-`, with single ZWNJs only between them; no invisible characters; at most 32. */
    fun isLabelName(value: String): Boolean =
        labelChars.matches(value) && value.codePointCount(0, value.length) <= 32 && !invisible.containsMatchIn(value)

    private fun label(e: JsonElement?, key: String): String? =
        ((e as? JsonObject)?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun labelFor(c: LabelledCommand, lang: String): JsonElement? = (c.labels as? JsonObject)?.get(lang)

    /** The name to show in [lang]: its label, else the a-z name. A missing or malformed label is ignored. */
    fun labelName(c: LabelledCommand, lang: String): String =
        label(labelFor(c, lang), "name")?.takeIf(::isLabelName) ?: c.name

    /** The description to show in [lang]: its label, else the normal one. */
    fun labelDescription(c: LabelledCommand, lang: String): String =
        label(labelFor(c, lang), "description")?.takeIf { it.isNotBlank() } ?: c.description

    private fun allLabelNames(c: LabelledCommand): List<String> =
        (c.labels as? JsonObject)?.values?.mapNotNull { label(it, "name")?.takeIf(::isLabelName) }.orEmpty()

    /** Whether [word] (without the `/`) calls this command: its a-z name or a label in any language. */
    private fun answersTo(c: LabelledCommand, word: String): Boolean {
        val folded = foldCommand(word)
        return c.name == word.lowercase() || allLabelNames(c).any { foldCommand(it) == folded }
    }

    /** The command [word] calls: an exact a-z name wins, then a label of [lang], then a label of any language. */
    private fun findCommand(commands: List<ChannelCommand>, word: String, lang: String): ChannelCommand? {
        val folded = foldCommand(word)
        return commands.firstOrNull { it.name == word.lowercase() }
            ?: commands.firstOrNull { foldCommand(labelName(it, lang)) == folded }
            ?: commands.firstOrNull { answersTo(it, word) }
    }

    /** Commands whose a-z name or a label (any language) starts with, then merely contains, [query], in that order. */
    fun filterCommands(commands: List<ChannelCommand>, query: String, lang: String = ""): List<ChannelCommand> {
        val q = foldCommand(query)
        fun names(c: ChannelCommand) = listOf(c.name) + (listOf(labelName(c, lang)) + allLabelNames(c)).map(::foldCommand)
        val (starts, rest) = commands.partition { c -> names(c).any { it.startsWith(q) } }
        return (starts + rest.filter { c -> names(c).any { it.contains(q) } }).take(MAX_SUGGESTIONS)
    }

    private val slashTyping = Regex("^/([\\p{L}\\p{M}\\p{N}_\\u200C-]*)$")

    /** The name typed after a leading `/` while the user is still typing it (no space yet); null otherwise. */
    fun slashQuery(text: String): String? = slashTyping.matchEntire(text)?.groupValues?.get(1)

    /** Splits on spaces keeping "double" and 'single' quoted parts together. */
    fun tokenizeArgs(rest: String): List<String> {
        val tokens = mutableListOf<String>()
        val cur = StringBuilder()
        var quote: Char? = null
        var started = false
        for (ch in rest) {
            when {
                quote != null -> if (ch == quote) quote = null else cur.append(ch)
                ch == '"' || ch == '\'' -> { quote = ch; started = true }
                ch.isWhitespace() -> { if (started || cur.isNotEmpty()) tokens += cur.toString(); cur.clear(); started = false }
                else -> { cur.append(ch); started = true }
            }
        }
        if (started || cur.isNotEmpty()) tokens += cur.toString()
        return tokens
    }

    /** Result of [parseSlashInput]. */
    sealed interface Parsed {
        /** Not a known command: send the text as an ordinary message. */
        object None : Parsed
        data class Ok(val command: ChannelCommand, val options: Map<String, JsonElement>) : Parsed
        data class Error(val command: ChannelCommand, val reason: Reason, val option: String) : Parsed
    }

    enum class Reason { Missing, Invalid, UnknownOption, NotAChoice }

    private fun coerce(option: CommandOption, raw: String, resolveUser: ((String) -> String?)?): JsonElement? = when (option.type) {
        "integer" -> if (Regex("^-?\\d+$").matches(raw)) JsonPrimitive(raw.toLong()) else null
        "number" -> raw.toDoubleOrNull()?.takeIf { it.isFinite() }?.let { JsonPrimitive(it) }
        "boolean" -> when (raw.lowercase()) {
            "true", "yes", "on", "1" -> JsonPrimitive(true)
            "false", "no", "off", "0" -> JsonPrimitive(false)
            else -> null
        }
        "user" -> (resolveUser?.invoke(raw.removePrefix("@")) ?: if (resolveUser == null) raw else null)?.let { JsonPrimitive(it) }
        else -> JsonPrimitive(raw)
    }

    private fun asText(e: JsonElement): String = (e as? JsonPrimitive)?.let { p ->
        p.longOrNull?.toString() ?: p.doubleOrNull?.let { d -> if (d == Math.floor(d)) d.toLong().toString() else d.toString() } ?: p.content
    } ?: e.toString()

    private val slashCommand = Regex("^/([\\p{L}\\p{M}\\p{N}_\\u200C-]+)(?:@([a-zA-Z0-9_.-]+))?(?:\\s+([\\s\\S]*))?$")

    /**
     * Parses `/name arg arg name:value ...` against the channel's commands: `option:value` pairs or positional values
     * in option order, `/name@bot` to pick a bot when two share a name. Unknown commands are [Parsed.None]. The command
     * may be typed by its a-z name or a label in any language ([lang]'s win); the bot is always sent the a-z name.
     */
    fun parseSlashInput(text: String, commands: List<ChannelCommand>, lang: String = "", resolveUser: ((String) -> String?)? = null): Parsed {
        val m = slashCommand.matchEntire(text.trimEnd()) ?: return Parsed.None
        val name = m.groupValues[1]
        val bot = m.groupValues[2].lowercase()
        val rest = m.groupValues[3]
        val command = findCommand(commands.filter { bot.isEmpty() || it.botUsername == bot }, name, lang) ?: return Parsed.None
        val values = linkedMapOf<String, JsonElement>()
        var positional = 0
        for (token in tokenizeArgs(rest)) {
            val pair = Regex("^([a-zA-Z0-9_-]+):(.*)$").matchEntire(token)
            val named = pair?.let { p -> command.options.firstOrNull { it.name == p.groupValues[1] } }
            val option: CommandOption
            val raw: String
            if (named != null && pair != null) {
                option = named; raw = pair.groupValues[2]
            } else {
                while (positional < command.options.size && command.options[positional].name in values) positional++
                option = command.options.getOrNull(positional) ?: return Parsed.Error(command, Reason.UnknownOption, token)
                raw = token
            }
            val value = coerce(option, raw, resolveUser) ?: return Parsed.Error(command, Reason.Invalid, option.name)
            if (option.choices.isNotEmpty() && option.choices.none { it.value == asText(value) }) {
                return Parsed.Error(command, Reason.NotAChoice, option.name)
            }
            values[option.name] = value
        }
        command.options.firstOrNull { it.required && it.name !in values }?.let { return Parsed.Error(command, Reason.Missing, it.name) }
        return Parsed.Ok(command, values)
    }

    /** One-line usage such as `/roll <sides> [note]`. */
    fun usageLine(c: ChannelCommand, lang: String = ""): String =
        (listOf("/${labelName(c, lang)}") + c.options.map { if (it.required) "<${it.name}>" else "[${it.name}]" }).joinToString(" ")

    /** The text to put in the composer when [c] is picked, with the name as shown; `/name@bot` when two bots offer it. */
    fun commandInsertText(c: ChannelCommand, all: List<ChannelCommand>, lang: String = ""): String {
        val shown = labelName(c, lang)
        // A label that is also the a-z name of another of the bot's commands would call that one.
        val word = if (findCommand(all.filter { it.botId == c.botId }, shown, lang) == c) shown else c.name
        val clash = all.any { it.botId != c.botId && answersTo(it, word) }
        return "/$word${if (clash) "@${c.botUsername}" else ""} "
    }

    // ── Action menu (reply keyboard) ─────────────────────────────────────────────────────────────────────────────

    /** The user's choice for the active menu of a channel. */
    enum class KeyboardMode { Menu, Typing }

    /** What the composer renders: the grid replaces the input ([showMenu]) and/or a small toggle brings it back. */
    data class KeyboardView(val showMenu: Boolean, val showToggle: Boolean)

    /** Identity of a keyboard, so a changed menu is a new menu (it reappears after the user switched to typing). */
    fun keyboardSignature(k: BotKeyboard): String =
        k.botId + "|" + k.rows.joinToString(";") { row -> row.joinToString(",") { "${it.label}:${it.customId}" } }

    /** The first keyboard when several bots set one (the server keeps one per bot, in a stable order). */
    fun pickActiveKeyboard(keyboards: List<BotKeyboard>): BotKeyboard? = keyboards.firstOrNull { it.rows.isNotEmpty() }

    /**
     * A new keyboard opens as the menu; the user can switch to typing; only a persistent keyboard keeps a toggle to
     * bring the menu back, the others stay closed until the bot sends a different one. A one-time keyboard is closed
     * after a press by setting [KeyboardMode.Typing] (see [modeAfterPress]).
     */
    fun keyboardView(keyboard: BotKeyboard?, mode: KeyboardMode?): KeyboardView {
        if (keyboard == null) return KeyboardView(showMenu = false, showToggle = false)
        val open = mode != KeyboardMode.Typing
        return KeyboardView(showMenu = open, showToggle = !open && keyboard.persistent)
    }

    /** The mode after a key press: one-time keyboards close, others stay as they were. */
    fun modeAfterPress(keyboard: BotKeyboard, current: KeyboardMode?): KeyboardMode? =
        if (keyboard.oneTime) KeyboardMode.Typing else current

    /** Applies a `keyboard_update` to the channel's list: replaces that bot's keyboard, or removes it when null. */
    fun applyKeyboardUpdate(current: List<BotKeyboard>, update: KeyboardUpdate): List<BotKeyboard> {
        val others = current.filter { it.botId != update.botId }
        return update.keyboard?.let { others + it } ?: others
    }

    /** `messages.send` -> `messages_send`, for translation keys. */
    fun scopeLabelKey(scope: String): String = scope.replace('.', '_')
}
