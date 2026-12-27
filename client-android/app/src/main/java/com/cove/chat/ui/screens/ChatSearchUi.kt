package com.cove.chat.ui.screens

import androidx.compose.foundation.background
import dev.cove.kit.icons.CoveStyledIcons
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.HasKind
import com.cove.chat.data.model.IndexedMessage
import com.cove.chat.data.model.SearchFilters
import com.cove.chat.data.model.SearchNavLogic
import com.cove.chat.ui.components.BadgeBox
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDatePickerDialog
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.ltr
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import com.cove.chat.ui.theme.ThemeSettings
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.withStyle
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.doodles.Doodle
import com.cove.chat.ui.doodles.DoodleImage
import com.cove.chat.ui.theme.CoveTextStyle

/*
 * In-chat search, matching the web client at phone width: the search takes over the chat header (a borderless field, a
 * "3 of 12" counter, up and down arrows and a close button), a row of tabs for the kind of message sits under it with
 * the sender and date filters behind one button, and the matches cover the chat as a list until one is picked.
 */

private val dateFormat: java.time.format.DateTimeFormatter = java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.MEDIUM)

private val searchTextStyle = CoveTextStyle.copy(
    fontSize = 16.sp, lineHeight = 22.sp, textDirection = TextDirection.Content,
    lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)
)

/** Filters set in the sheet (sender and the two dates); the kind of message is shown by the tabs instead. */
private val SearchFilters.sheetCount: Int get() = count - (if (has != null) 1 else 0)

/** The chat's header while searching. [onStep] gets 1 for the next older match and -1 for the next newer one. */
@Composable
fun ChatSearchTopBar(
    filters: SearchFilters, total: Int, position: Int, scanning: Boolean,
    onQuery: (String) -> Unit, onStep: (Int) -> Unit, onClose: () -> Unit
) {
    val c = CoveTheme.extendedColors
    val focus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    LaunchedEffect(Unit) { focus.requestFocus() }
    Row(Modifier.fillMaxWidth().height(56.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(CoveStyledIcons.Search, null, tint = c.textMuted, modifier = Modifier.size(20.dp))
        Box(Modifier.weight(1f).heightIn(min = 44.dp).padding(horizontal = 12.dp), contentAlignment = Alignment.CenterStart) {
            if (filters.query.isEmpty()) {
                Text("Search...", color = c.textMuted, style = searchTextStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            BasicTextField(
                value = filters.query, onValueChange = onQuery, singleLine = true,
                textStyle = searchTextStyle.copy(color = c.textPrimary),
                cursorBrush = SolidColor(c.link),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus(); onStep(1) }),
                modifier = Modifier.fillMaxWidth().focusRequester(focus)
            )
        }
        when (SearchNavLogic.status(filters.isActive, total, scanning)) {
            SearchNavLogic.Status.Idle -> {}
            SearchNavLogic.Status.Searching -> {
                val label = t("Searching…")
                CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.padding(horizontal = 6.dp).size(14.dp).semantics { contentDescription = label })
            }
            SearchNavLogic.Status.Empty -> CounterText(t("No results"))
            SearchNavLogic.Status.Results -> CounterText(t("%1\$d of %2\$d").format(SearchNavLogic.clamp(position, total) + 1, total))
        }
        CoveIconButton(CoveStyledIcons.ChevronUp, "Previous match", { onStep(1) }, size = 44.dp, iconSize = 22.dp, enabled = total > 0)
        CoveIconButton(CoveStyledIcons.ChevronDown, "Next match", { onStep(-1) }, size = 44.dp, iconSize = 22.dp, enabled = total > 0)
        Box(Modifier.padding(horizontal = 4.dp).width(1.dp).height(20.dp).background(c.border))
        CoveIconButton(CoveStyledIcons.Close, "Close", onClose, size = 44.dp, iconSize = 20.dp)
    }
}

@Composable
private fun CounterText(text: String) {
    androidx.compose.material3.Text(
        text, color = CoveTheme.extendedColors.textMuted, fontSize = 13.sp, maxLines = 1,
        modifier = Modifier.padding(horizontal = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }
    )
}

/** The row under the search header: one tab per kind of message, then the button for the sender and date filters. */
@Composable
fun ChatSearchFilterRow(filters: SearchFilters, onChange: (SearchFilters) -> Unit, onOpenFilters: () -> Unit) {
    val c = CoveTheme.extendedColors
    val tabs = listOf<Pair<HasKind?, String>>(
        null to "All", HasKind.Media to "Media", HasKind.Link to "Links", HasKind.File to "Files", HasKind.Voice to "Voice"
    )
    Column(Modifier.fillMaxWidth().background(c.chatCanvas)) {
        Row(Modifier.fillMaxWidth().height(44.dp).padding(start = 8.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState())) {
                tabs.forEach { (kind, label) ->
                    val on = filters.has == kind
                    val line = c.link
                    Box(
                        Modifier.height(44.dp).widthIn(min = 44.dp)
                            .selectable(selected = on, role = Role.Tab) { onChange(filters.copy(has = kind)) }
                            .drawBehind {
                                if (on) {
                                    val h = 2.dp.toPx()
                                    val inset = 8.dp.toPx()
                                    drawRect(line, Offset(inset, size.height - h), Size(size.width - inset * 2, h))
                                }
                            }
                            .padding(horizontal = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(label, color = if (on) c.textPrimary else c.textMuted, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                    }
                }
            }
            val count = filters.sheetCount
            Box(contentAlignment = Alignment.Center) {
                CoveIconButton(
                    CoveStyledIcons.Filter, "Search filters", onOpenFilters, size = 44.dp, iconSize = 20.dp,
                    tint = if (count > 0) c.textPrimary else c.textMuted
                )
                if (count > 0) BadgeBox(
                    count.toString(), MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.onPrimary,
                    Modifier.align(Alignment.TopEnd).padding(top = 4.dp)
                )
            }
        }
        com.cove.chat.ui.components.SectionDivider()
    }
}

/**
 * The matches over the chat, newest first: avatar, name and date, then a line of the message with the match marked.
 * The row of the match the user is on ([currentId]) is washed; a tap picks a row ([onPick] gets its index).
 */
@Composable
fun ChatSearchResultList(
    results: List<IndexedMessage>, currentId: String?, filters: SearchFilters, scanning: Boolean, complete: Boolean, failed: Boolean,
    nameOf: (String) -> String, avatarOf: (String) -> String?, onPick: (Int) -> Unit, onScanOlder: () -> Unit, modifier: Modifier = Modifier
) {
    val c = CoveTheme.extendedColors
    var limit by remember(filters) { mutableStateOf(100) }
    val active = filters.isActive
    val locale = java.util.Locale.forLanguageTag(AppLanguage.code)
    val zone = java.time.ZoneId.systemDefault()
    val today = java.time.LocalDate.now(zone)
    val yesterday = t("Yesterday")
    val todayAt = t("Today, %s")
    val markBack = if (ThemeSettings.dark) MaterialTheme.colorScheme.primary else c.messageOwn
    val markText = if (ThemeSettings.dark) MaterialTheme.colorScheme.onPrimary else c.messageOwnForeground
    LazyColumn(modifier.background(c.chatCanvas), contentPadding = PaddingValues(8.dp)) {
        if (!active) item(key = "start") {
            SearchNote(Doodle.SearchStart, "Search this chat", "Type a word or pick a filter.", Modifier.fillParentMaxHeight())
        }
        if (active && results.isEmpty()) {
            if (scanning) items(4) { SkeletonRow() }
            else item(key = "none") {
                SearchNote(Doodle.NoSearchResults, "No messages match", "Try another word or filter.", Modifier.fillParentMaxHeight(0.8f))
            }
        }
        items(results.take(limit).size, key = { results[it].id }) { i ->
            val m = results[i]
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                    .background(if (m.id == currentId) c.accent else androidx.compose.ui.graphics.Color.Transparent)
                    .clickable { onPick(i) }.padding(horizontal = 10.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                UserAvatar(m.senderId, size = 36.dp, avatarId = avatarOf(m.senderId))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        // The box takes the free width, so a Latin name stays beside the picture in a right-to-left layout.
                        Box(Modifier.weight(1f)) {
                            androidx.compose.material3.Text(
                                nameOf(m.senderId), color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                                style = contentDirectionStyle(), maxLines = 1, overflow = TextOverflow.Ellipsis
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        androidx.compose.material3.Text(
                            searchRowDate(m.sentAt, today, zone, locale, yesterday, todayAt),
                            color = c.textMuted, fontSize = 12.sp, style = contentDirectionStyle(), maxLines = 1
                        )
                    }
                    val line = if (m.text.isBlank()) null else snippetAround(com.cove.chat.ui.components.plainPreview(m.text), filters.query)
                    val shown = buildAnnotatedString {
                        if (line == null) append(t(HasKind.entries.firstOrNull { m.has(it) }?.let { kindLabel(it) } ?: "File"))
                        else {
                            append(line.before)
                            withStyle(SpanStyle(background = markBack, color = markText)) { append(line.match) }
                            append(line.after)
                        }
                    }
                    androidx.compose.material3.Text(
                        shown, color = c.textMuted, fontSize = 14.sp, style = contentDirectionStyle(), maxLines = 1, overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
        if (results.size > limit) item(key = "more") {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                CoveButton("Load more", { limit += 100 }, modifier = Modifier.heightIn(min = 44.dp), variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
        }
        if (active && scanning && results.isNotEmpty()) item(key = "scanning") {
            Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(12.dp))
                Spacer(Modifier.width(8.dp))
                Text("Searching…", color = c.textMuted, fontSize = 12.sp)
            }
        }
        if (active && !scanning && !complete && !failed) item(key = "older") {
            Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                CoveButton("Search older messages", onScanOlder, modifier = Modifier.heightIn(min = 44.dp), variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
            }
        }
    }
}

@Composable
private fun SearchNote(doodle: Doodle, title: String, hint: String, modifier: Modifier) {
    val c = CoveTheme.extendedColors
    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center
    ) {
        DoodleImage(doodle)
        Spacer(Modifier.height(12.dp))
        Text(title, color = c.textPrimary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(4.dp))
        Text(hint, color = c.textMuted, fontSize = 14.sp, textAlign = TextAlign.Center)
    }
}

@Composable
private fun SkeletonRow() {
    val block = CoveTheme.extendedColors.accent
    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(36.dp).clip(CircleShape).background(block))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Box(Modifier.fillMaxWidth(0.33f).height(12.dp).clip(RoundedCornerShape(4.dp)).background(block))
            Spacer(Modifier.height(6.dp))
            Box(Modifier.fillMaxWidth(0.75f).height(12.dp).clip(RoundedCornerShape(4.dp)).background(block))
        }
    }
}

/**
 * Sender and date range, in a bottom sheet behind the filter button of the tab row (the kind of message is the tabs). The date fields open
 * [CoveDatePickerDialog]; the text query lives in the top bar and is left alone.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatSearchFilterSheet(
    channel: Channel?, nameOf: (String) -> String, avatarOf: (String) -> String?, filters: SearchFilters,
    onChange: (SearchFilters) -> Unit, onDismiss: () -> Unit
) {
    val c = CoveTheme.extendedColors
    var senderOpen by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf<String?>(null) } // "from" or "to"
    val senders = remember(channel?.members, channel?.memberNames) {
        (channel?.members.orEmpty() + channel?.memberNames?.keys.orEmpty()).distinct().sortedBy { nameOf(it).lowercase() }
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss, containerColor = c.card,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Spacing.md)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.xl, vertical = Spacing.xs), verticalAlignment = Alignment.CenterVertically) {
                Text("Search filters", color = c.textPrimary, style = CoveType.title, modifier = Modifier.weight(1f))
                if (filters.sheetCount > 0) CoveButton("Clear filters", { onChange(SearchFilters(query = filters.query)) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
            SheetLabel("Sender")
            FilterRow(filters.senderId?.let { nameOf(it) } ?: "Anyone", expanded = senderOpen, set = filters.senderId != null) { senderOpen = !senderOpen }
            if (senderOpen) Column(Modifier.heightIn(max = 232.dp).verticalScroll(rememberScrollState())) {
                (listOf<String?>(null) + senders).forEach { id ->
                    val on = filters.senderId == id
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { senderOpen = false; onChange(filters.copy(senderId = id)) }.padding(horizontal = Spacing.xl),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (id != null) { UserAvatar(id, size = 28.dp, avatarId = avatarOf(id)); Spacer(Modifier.width(12.dp)) }
                        androidx.compose.material3.Text(
                            if (id == null) t("Anyone") else nameOf(id), color = c.textPrimary, fontSize = 15.sp, maxLines = 1,
                            overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f)
                        )
                        if (on) Icon(CoveStyledIcons.Check, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    }
                }
            }
            SheetLabel("Date")
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.xl), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                DateField("From", filters.from?.format(dateFormat), Modifier.weight(1f)) { picking = "from" }
                DateField("To", filters.to?.format(dateFormat), Modifier.weight(1f)) { picking = "to" }
            }
            Spacer(Modifier.height(Spacing.lg))
            CoveButton("Done", onDismiss, modifier = Modifier.fillMaxWidth().padding(horizontal = Spacing.xl), size = ButtonSize.Lg)
        }
    }

    picking?.let { which ->
        val current = if (which == "from") filters.from else filters.to
        CoveDatePickerDialog(
            title = if (which == "from") t("From") else t("To"),
            value = current,
            onDismiss = { picking = null },
            onPick = { day ->
                picking = null
                onChange(if (which == "from") filters.copy(from = day) else filters.copy(to = day))
            },
            onClear = {
                picking = null
                onChange(if (which == "from") filters.copy(from = null) else filters.copy(to = null))
            },
            min = if (which == "to") filters.from else null,
            max = if (which == "from") filters.to else null
        )
    }
}

@Composable
private fun SheetLabel(text: String) {
    Text(
        com.cove.chat.ui.components.AppLanguage.uppercase(t(text)), color = CoveTheme.extendedColors.textMuted, fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold, letterSpacing = 0.4.sp,
        modifier = Modifier.fillMaxWidth().padding(start = Spacing.xl, end = Spacing.xl, top = Spacing.lg, bottom = Spacing.xs)
    )
}

@Composable
private fun FilterRow(value: String, expanded: Boolean, set: Boolean, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).padding(horizontal = Spacing.xl),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(value, color = if (set) MaterialTheme.colorScheme.primary else c.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Icon(CoveStyledIcons.ChevronDown, null, tint = c.textMuted, modifier = Modifier.size(22.dp).alpha(if (expanded) 0.5f else 1f))
    }
}

@Composable
private fun DateField(label: String, value: String?, modifier: Modifier, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    Column(
        modifier.clip(CoveShapes.inset).background(c.chatCanvas).clickable(onClick = onClick).heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text(label, color = c.textMuted, fontSize = 11.sp, maxLines = 1)
        androidx.compose.material3.Text(
            value?.let { ltr(it) } ?: "—", color = if (value != null) MaterialTheme.colorScheme.primary else c.textMuted,
            fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis
        )
    }
}
