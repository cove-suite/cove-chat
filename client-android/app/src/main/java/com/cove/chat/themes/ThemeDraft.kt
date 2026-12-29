package com.cove.chat.themes

/** A text and surface pair under the recommended contrast, with a replacement for the text colour. */
data class ContrastIssue(
    val foreground: String,
    val surface: String,
    val ratio: Double,
    /** Below the hard floor: the theme cannot be saved. */
    val blocking: Boolean,
    val fix: String,
)

/** A section of the editor's colour list. */
data class TokenGroup(val title: String, val tokens: List<String>)

/**
 * A theme being edited (port of `themes/utils/theme-draft.ts`). The colour sets are always complete, so every picker
 * has a value, and the background picture is held next to the settings that describe it.
 */
data class ThemeDraft(
    val id: String,
    val name: LocalizedName,
    val author: String,
    val license: String,
    val base: ThemeMode,
    val tokens: Map<String, String>,
    /** The light variant; only a dark theme can have one. */
    val light: Map<String, String>?,
    val background: ChatBackground,
    val image: ThemeAsset?,
) {
    fun tokensOf(lightVariant: Boolean): Map<String, String> = if (lightVariant) light ?: tokens else tokens

    /** An invalid value leaves the draft as it was, so no pasted text can reach a colour. */
    fun setToken(lightVariant: Boolean, name: String, value: String): ThemeDraft {
        val parsed = ThemeColor.parse(value)?.value ?: return this
        return replaceTokens(lightVariant, LinkedHashMap(tokensOf(lightVariant)).apply { put(name, parsed) })
    }

    fun replaceTokens(lightVariant: Boolean, next: Map<String, String>): ThemeDraft =
        if (lightVariant && light != null) copy(light = next) else copy(tokens = next)

    fun addLightVariant(): ThemeDraft =
        if (base != ThemeMode.Dark || light != null) this else copy(light = LinkedHashMap(BuiltinThemes.COVE_LIGHT))

    fun removeLightVariant(): ThemeDraft = copy(light = null)

    /** Sets the picture and switches the background to it, keeping how an earlier one was shown; null removes it. */
    fun setImage(next: ThemeAsset?): ThemeDraft {
        if (next == null) return copy(image = null, background = if (background is ChatBackground.Image) ChatBackground.None else background)
        val path = assetPath(next.mime)
        val before = background as? ChatBackground.Image
        return copy(image = next, background = before?.copy(asset = path) ?: ChatBackground.Image(path, 1f, 0f, ImageFit.Cover))
    }

    fun assets(): Map<String, ThemeAsset> =
        image?.takeIf { background is ChatBackground.Image }?.let { mapOf(assetPath(it.mime) to it) }.orEmpty()

    fun toTheme(): ThemeDefinition {
        fun text(v: String?) = v?.trim()?.takeIf { it.isNotEmpty() }
        val bg = when {
            background == ChatBackground.None -> null
            background is ChatBackground.Image -> image?.let { background.copy(asset = assetPath(it.mime)) }
            else -> background
        }
        return ThemeDefinition(
            id = id,
            name = LocalizedName(name.en.trim(), text(name.fa), text(name.ar), text(name.ru), text(name.tr)),
            base = base,
            tokens = tokens,
            light = light?.takeIf { base == ThemeMode.Dark },
            author = text(author),
            license = text(license),
            chat = bg?.let { ThemeChat(it) },
        )
    }

    /** What would stop the theme being saved: the same validation a received file gets. */
    fun errors(): List<ThemeIssue> =
        when (val r = CoveThemeParser.validateJson(CoveThemeParser.toJson(toTheme()), assets())) {
            is CoveThemeParser.ValidateResult.Ok -> emptyList()
            is CoveThemeParser.ValidateResult.Fail -> r.errors
        }

    fun build(): ByteArray = CoveThemeParser.build(toTheme(), assets())

    val fileName: String get() = "$id${CoveThemeParser.EXTENSION}"

    companion object {
        /** A slug of the name and a random suffix, so two themes of one name never collide. */
        fun newId(name: String, random: Double = Math.random()): String {
            val slug = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFKD).lowercase()
                .replace(Regex("[^a-z0-9]+"), "-").trim('-').take(40).trimEnd('-')
            val suffix = (random * 60466176).toLong().toString(36).padStart(4, '0')
            return "${if (slug.length >= 2) slug else "theme"}-$suffix"
        }

        fun assetPath(mime: String): String = "assets/background." + when (mime) { "image/png" -> "png"; "image/webp" -> "webp"; else -> "jpg" }

        private fun cove(mode: ThemeMode) = if (mode == ThemeMode.Dark) BuiltinThemes.COVE_DARK else BuiltinThemes.COVE_LIGHT

        /** [asCopy] gives the draft a new id (always so for built-in themes, whose ids are reserved). */
        fun from(theme: ThemeDefinition, assets: Map<String, ThemeAsset>, asCopy: Boolean, random: Double = Math.random()): ThemeDraft {
            val bg = theme.chat?.background
            return ThemeDraft(
                id = if (asCopy) newId(theme.id, random) else theme.id,
                name = theme.name,
                author = theme.author.orEmpty(),
                license = theme.license.orEmpty(),
                base = theme.base,
                tokens = ThemeTokens.complete(theme.tokens, cove(theme.base)),
                light = theme.light?.takeIf { theme.base == ThemeMode.Dark }?.let { ThemeTokens.complete(it, BuiltinThemes.COVE_LIGHT) },
                background = bg ?: ChatBackground.None,
                image = (bg as? ChatBackground.Image)?.let { assets[it.asset] },
            )
        }

        fun contrastIssues(tokens: Map<String, String>): List<ContrastIssue> = ThemeTokens.READABILITY_PAIRS.mapNotNull { (fg, bg) ->
            val a = tokens[fg] ?: return@mapNotNull null
            val b = tokens[bg] ?: return@mapNotNull null
            val ratio = ThemeColor.contrast(a, b)
            if (ratio >= ThemeTokens.MIN_CONTRAST_AA) null
            else ContrastIssue(fg, bg, ratio, ratio < ThemeTokens.MIN_CONTRAST_HARD, ThemeColor.suggestForeground(a, b))
        }

        /** Applies every suggested fix. Surfaces are the author's choice and never change. */
        fun autoFix(tokens: Map<String, String>): Map<String, String> {
            val out = LinkedHashMap(tokens)
            // A fix for one surface can affect another pair, so repeat until stable.
            repeat(4) {
                val issues = contrastIssues(out)
                if (issues.isEmpty()) return out
                issues.forEach { out[it.foreground] = it.fix }
            }
            return out
        }

        val GROUPS = listOf(
            TokenGroup("Surfaces", listOf("background", "card", "popover", "secondary", "muted", "accent")),
            TokenGroup("Text", listOf("foreground", "card-foreground", "popover-foreground", "secondary-foreground", "muted-foreground", "accent-foreground")),
            TokenGroup("Accent", listOf("primary", "primary-foreground", "ring")),
            TokenGroup("Status", listOf("destructive", "destructive-foreground", "success", "success-foreground", "warning", "warning-foreground")),
            TokenGroup("Lines", listOf("border", "input")),
            TokenGroup("Mentions and media", listOf("mention-background", "mention-foreground", "mention-border", "overlay", "overlay-foreground", "link", "message-own", "message-own-foreground", "message-incoming", "message-incoming-foreground", "tick")),
        )

        /** The web's names for the colours, by token. */
        val LABELS = mapOf(
            "background" to "Background", "foreground" to "Text", "card" to "Panels", "card-foreground" to "Panel text",
            "popover" to "Menus and dialogs", "popover-foreground" to "Menu and dialog text", "primary" to "Accent",
            "primary-foreground" to "Text on accent", "secondary" to "Secondary surface", "secondary-foreground" to "Secondary text",
            "muted" to "Muted surface", "muted-foreground" to "Muted text", "accent" to "Hover and selection",
            "accent-foreground" to "Hover and selection text", "destructive" to "Danger", "destructive-foreground" to "Text on danger",
            "border" to "Borders", "input" to "Input borders", "ring" to "Focus ring", "mention-background" to "Mention background",
            "mention-foreground" to "Mention text", "mention-border" to "Mention border", "success" to "Success",
            "success-foreground" to "Text on success", "warning" to "Warning", "warning-foreground" to "Text on warning",
            "overlay" to "Media overlay", "overlay-foreground" to "Media overlay text", "link" to "Links",
            "message-own" to "Own message tint", "message-own-foreground" to "Text on own message",
            "message-incoming" to "Incoming message", "message-incoming-foreground" to "Text on incoming message",
            "message-incoming-border" to "Incoming message outline", "message-own-border" to "Own message outline",
            "tick" to "Read ticks",
        )
    }
}
