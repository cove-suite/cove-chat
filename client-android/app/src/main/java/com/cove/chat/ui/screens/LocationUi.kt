package com.cove.chat.ui.screens

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.Settings
import android.util.LruCache
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.location.DeviceLocation
import com.cove.chat.location.LiveShareManager
import com.cove.chat.location.LiveView
import com.cove.chat.location.LiveState
import com.cove.chat.location.LocationBody
import com.cove.chat.location.LocationLogic
import com.cove.chat.location.MapPlace
import com.cove.chat.ui.components.BubbleScope
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveConfirmDialog
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.LocalBubble
import com.cove.chat.ui.components.LocalBubbleMeta
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.bubblePalette
import com.cove.chat.ui.components.t
import com.cove.chat.ui.icons.CoveLocationIcons
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

// ── The map ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Dark theme treatment for the map tiles only (never the pin or the controls): the same as the web client's
 * `invert(1) hue-rotate(180deg) brightness(.9) contrast(.9)`, folded into one colour matrix.
 */
private val DarkTileFilter = androidx.compose.ui.graphics.ColorFilter.colorMatrix(
    androidx.compose.ui.graphics.ColorMatrix(
        floatArrayOf(
            0.465f, -1.158f, -0.117f, 0f, 219.3f,
            -0.345f, -0.348f, -0.117f, 0f, 219.3f,
            -0.345f, -1.158f, 0.693f, 0f, 219.3f,
            0f, 0f, 0f, 1f, 0f
        )
    )
)

/** A point drawn on the map: a place (pin), a live position (dot with an accuracy circle) or a share that ended (grey dot). */
internal data class MapMarker(val lat: Double, val lng: Double, val kind: Kind, val accuracyM: Double = 0.0) {
    enum class Kind { Pin, Dot, Ghost }
}

/**
 * A small slippy map of 256 dp tiles from the server's map proxy. Drag and pinch move and zoom it when [onMove] is
 * given (whole zoom levels); without it the map is a static preview whose [zoom] may be fractional (the tiles of
 * `floor(zoom)` drawn scaled up). It prefetches a ring of neighbours and the same view one and two levels up while it
 * is composed, and draws a lower-zoom tile in place of one still loading, so there is no blank grid. The credit line is
 * always drawn. It is always left-to-right. [sharedPlace] marks a shared place or SOS (see [AreaKeeper]).
 */
@Composable
internal fun TileMapView(
    centerLat: Double,
    centerLng: Double,
    zoom: Float,
    attribution: String,
    modifier: Modifier = Modifier,
    markers: List<MapMarker> = emptyList(),
    centerPin: Boolean = false,
    sharedPlace: Boolean = false,
    onMove: ((lat: Double, lng: Double, zoom: Int) -> Unit)? = null,
    overlay: @Composable BoxScope.() -> Unit = {}
) {
    val c = CoveTheme.extendedColors
    val dens = LocalDensity.current
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        BoxWithConstraints(modifier.clipToBounds().background(c.card)) {
            val w = maxWidth.value.roundToInt().coerceAtLeast(1)
            val h = maxHeight.value.roundToInt().coerceAtLeast(1)
            val zf = if (onMove != null) zoom.roundToInt().toDouble().coerceIn(LocationLogic.MIN_ZOOM.toDouble(), LocationLogic.MAX_ZOOM.toDouble())
                else zoom.toDouble().coerceIn(LocationLogic.MIN_ZOOM.toDouble(), LocationLogic.MAX_ZOOM.toDouble())
            val z = zf.roundToInt()
            val tiles = remember(centerLat, centerLng, zf, w, h) { LocationLogic.tilePlacements(centerLat, centerLng, zf, w, h) }
            val version = TileBitmaps.version.intValue
            LaunchedEffect(tiles) {
                val loads = tiles.map { t -> launch { TileBitmaps.load(LocationLogic.tilePath(t.z, t.x, t.y)) } }
                loads.forEach { it.join() }
                // After the visible tiles: a ring of neighbours and the same view one and two levels up, a few at a time.
                LocationLogic.prefetchTiles(centerLat, centerLng, zf, w, h).forEach { t -> launch { TileBitmaps.prefetch(LocationLogic.tilePath(t.z, t.x, t.y)) } }
            }
            if (sharedPlace) LaunchedEffect(centerLat, centerLng) { AreaKeeper.note(centerLat, centerLng) }
            val latest by rememberUpdatedState(Triple(centerLat, centerLng, z))
            var zoomAcc by remember { mutableFloatStateOf(1f) }
            val gestures = if (onMove == null) Modifier else Modifier.pointerInput(Unit) {
                detectTransformGestures { _, pan, zoomChange, _ ->
                    val (lat, lng, cz) = latest
                    val (px, py) = LocationLogic.project(lat, lng, cz)
                    var nz = cz
                    zoomAcc *= zoomChange
                    if (zoomAcc >= 2f) { nz = min(LocationLogic.MAX_ZOOM, cz + 1); zoomAcc = 1f }
                    else if (zoomAcc <= 0.5f) { nz = max(LocationLogic.MIN_ZOOM, cz - 1); zoomAcc = 1f }
                    val (nlat, nlng) = LocationLogic.unproject(px - pan.x / dens.density, py - pan.y / dens.density, cz)
                    onMove(nlat.coerceIn(-85.0, 85.0), nlng, nz)
                }
            }
            Canvas(Modifier.fillMaxSize().then(gestures)) {
                @Suppress("UNUSED_EXPRESSION") version // redraw when a tile lands in memory
                tiles.forEach { t ->
                    val dst = IntOffset((t.left * dens.density).roundToInt(), (t.top * dens.density).roundToInt())
                    val dstSize = IntSize((t.size * dens.density).roundToInt(), (t.size * dens.density).roundToInt())
                    val bmp = TileBitmaps.peek(LocationLogic.tilePath(t.z, t.x, t.y))
                    if (bmp != null) {
                        drawImage(bmp, srcSize = IntSize(bmp.width, bmp.height), dstOffset = dst, dstSize = dstSize, colorFilter = if (c.dark) DarkTileFilter else null)
                    } else {
                        // Still loading: the same square cut out of a lower-zoom tile and scaled up, never an empty hole.
                        val parent = LocationLogic.parentFallback(t) { TileBitmaps.has(it) } ?: return@forEach
                        val pb = TileBitmaps.peek(LocationLogic.tilePath(parent.z, parent.x, parent.y)) ?: return@forEach
                        val piece = pb.width shr parent.up
                        drawImage(
                            pb, srcOffset = IntOffset(parent.subX * piece, parent.subY * piece), srcSize = IntSize(piece, piece),
                            dstOffset = dst, dstSize = dstSize, colorFilter = if (c.dark) DarkTileFilter else null
                        )
                    }
                }
            }
            val (cx, cy) = LocationLogic.project(centerLat, centerLng, zf)
            val metersPerDp = 156543.03392 * kotlin.math.cos(Math.toRadians(centerLat)) / 2.0.pow(zf)
            markers.forEach { m ->
                val (mx, my) = LocationLogic.project(m.lat, m.lng, zf)
                val x = (w / 2.0 + (mx - cx)).toFloat()
                val y = (h / 2.0 + (my - cy)).toFloat()
                if (x < -80 || y < -80 || x > w + 80 || y > h + 80) return@forEach
                when (m.kind) {
                    MapMarker.Kind.Pin -> Icon(
                        CoveLocationIcons.MapPin, null, tint = MaterialTheme.colorScheme.error,
                        modifier = Modifier.offset(x = x.dp - 16.dp, y = y.dp - 30.dp).size(32.dp)
                    )
                    else -> {
                        val dot = if (m.kind == MapMarker.Kind.Dot) MaterialTheme.colorScheme.primary else c.textMuted
                        if (m.kind == MapMarker.Kind.Dot && m.accuracyM > 0) {
                            val r = (m.accuracyM / metersPerDp).toFloat().coerceIn(10f, 120f)
                            Box(Modifier.offset(x = x.dp - r.dp, y = y.dp - r.dp).size((r * 2).dp).clip(CircleShape).background(dot.copy(alpha = 0.2f)))
                        }
                        Box(Modifier.offset(x = x.dp - 8.dp, y = y.dp - 8.dp).size(16.dp).clip(CircleShape).background(Color.White).padding(2.dp).clip(CircleShape).background(dot))
                    }
                }
            }
            if (centerPin) {
                Icon(
                    CoveLocationIcons.MapPin, null, tint = MaterialTheme.colorScheme.error,
                    modifier = Modifier.align(Alignment.Center).offset(y = (-17).dp).size(36.dp)
                )
            }
            overlay()
            Text(
                attribution, color = c.textMuted, fontSize = 10.sp,
                modifier = Modifier.align(Alignment.BottomEnd).padding(4.dp).clip(RoundedCornerShape(4.dp)).background(c.card.copy(alpha = 0.85f)).padding(horizontal = 5.dp, vertical = 2.dp)
            )
        }
    }
}

// ── The bubble ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Opens a position in whatever maps app the phone has, falling back to OpenStreetMap in the browser. */
internal fun openInMaps(context: android.content.Context, lat: Double, lng: Double, name: String) {
    val geo = Intent(Intent.ACTION_VIEW, Uri.parse(LocationLogic.geoUri(lat, lng, name)))
    try {
        context.startActivity(Intent.createChooser(geo, t("Open in maps")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(LocationLogic.osmUrl(lat, lng))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .onFailure { I18nToast.make(context, "Couldn't open the link.", Toast.LENGTH_SHORT).show() }
    }
}

/**
 * A `location` message: a place (map with a pin, name, address and "Open in maps"), a live location (moving dot, time
 * left, updated ago, "Stop sharing" for the sender), or an ended one (greyed, last seen). With maps off on the server
 * the map is replaced by the coordinates.
 */
@Composable
internal fun LocationBubble(
    body: LocationBody?,
    state: LiveState?,
    sentAtMs: Long,
    own: Boolean,
    mapsOn: Boolean,
    attribution: String,
    onStop: () -> Unit,
    modifier: Modifier = Modifier
) {
    val c = CoveTheme.extendedColors
    val pal = bubblePalette()
    val bubble = LocalBubble.current
    if (body == null) {
        Text("This location can't be shown.", color = c.textMuted, fontSize = CoveType.label.fontSize, modifier = modifier.padding(12.dp))
        return
    }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val running = body.liveUntil != null
    LaunchedEffect(running) { while (running) { delay(15_000); now = System.currentTimeMillis() } }
    val view = LocationLogic.view(body, state, sentAtMs, now)
    val lat: Double; val lng: Double
    when (view) {
        is LiveView.Place -> { lat = body.lat; lng = body.lng }
        is LiveView.Live -> { lat = view.lat; lng = view.lng }
        is LiveView.Ended -> { lat = view.lat; lng = view.lng }
    }
    val marker = when (view) {
        is LiveView.Place -> MapMarker(lat, lng, MapMarker.Kind.Pin)
        is LiveView.Live -> MapMarker(lat, lng, MapMarker.Kind.Dot, view.acc)
        is LiveView.Ended -> MapMarker(lat, lng, MapMarker.Kind.Ghost)
    }
    val context = LocalContext.current
    val sharingHere = LiveShareManager.shares.collectAsStateValue().isNotEmpty()
    val textColor = if (bubble != null) pal.text else c.textPrimary
    val muted = if (bubble != null) pal.muted else c.textMuted
    Column(modifier.width(280.dp)) {
        if (mapsOn) {
            TileMapView(
                lat, lng, if (view is LiveView.Place) LocationLogic.PLACE_PREVIEW_ZOOM else LocationLogic.LIVE_PREVIEW_ZOOM, attribution,
                Modifier.fillMaxWidth().height(110.dp), listOf(marker), sharedPlace = true
            )
        }
        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            when (view) {
                is LiveView.Place -> {
                    // With maps off there is no picture: a pin icon stands in for the map above the name.
                    if (!mapsOn) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(CoveLocationIcons.MapPin, null, tint = textColor, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(body.name.ifBlank { "Location" }, color = textColor, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    } else if (body.name.isNotBlank()) Text(body.name, color = textColor, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (body.address.isNotBlank()) Text(body.address, color = muted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                is LiveView.Live -> {
                    TitleRow("Live location", textColor)
                    Text("${LocationLogic.leftText(view.untilMs, now, com.cove.chat.ui.components.AppLanguage.code)} · ${t(LocationLogic.updatedText(view.updatedAtMs, now))}", color = muted, fontSize = 13.sp)
                }
                is LiveView.Ended -> {
                    TitleRow("Live location ended", textColor)
                    val hhmm = java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(view.lastSeenMs))
                    Text("Last seen here at $hhmm", color = muted, fontSize = 13.sp)
                }
            }
            // Always shown when maps are off, for every kind of location, in a small monospace line.
            if (!mapsOn) Text(LocationLogic.formatCoords(lat, lng), color = muted, fontSize = 12.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace)
            Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (view is LiveView.Live && own) {
                    Box(
                        Modifier.clip(RoundedCornerShape(8.dp)).border(1.dp, MaterialTheme.colorScheme.error, RoundedCornerShape(8.dp))
                            .clickable { onStop() }.padding(horizontal = 12.dp, vertical = 5.dp)
                    ) { Text("Stop sharing", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.SemiBold, fontSize = 13.sp) }
                } else {
                    Row(
                        Modifier.clip(RoundedCornerShape(8.dp)).clickable { openInMaps(context, lat, lng, body.name) }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(CoveStyledIcons.ArrowUpRight, null, tint = if (bubble != null) pal.accent else c.link, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Open in maps", color = if (bubble != null) pal.accent else c.link, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                    }
                }
                Spacer(Modifier.weight(1f))
                if (bubble != null && bubble.overlayTime) {
                    CompositionLocalProvider(LocalBubbleMeta provides pal.muted) { bubble.time() }
                }
            }
            if (view is LiveView.Live && own && sharingHere) {
                Text("Keep Cove open or in the background to keep sharing.", color = muted, fontSize = 12.sp, modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
}

@Composable
private fun TitleRow(text: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(CoveLocationIcons.Navigation, null, tint = color, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, color = color, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
    }
}

@Composable
private fun <T> kotlinx.coroutines.flow.StateFlow<T>.collectAsStateValue(): T {
    val s by this.collectAsState()
    return s
}

// ── The bar above the chat while sharing ────────────────────────────────────────────────────────────────────────

/** "Sharing your live location · 42 min left · Stop", shown at the top of a chat while a share of this chat is running. */
@Composable
internal fun LiveShareBar(channelId: String, modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val shares = LiveShareManager.shares.collectAsStateValue().values.filter { it.channelId == channelId }
    if (shares.isEmpty()) return
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { delay(15_000); now = System.currentTimeMillis() } }
    val next = shares.maxBy { it.untilMs }
    Row(
        modifier.fillMaxWidth().background(c.card).border(width = 1.dp, color = c.border).padding(horizontal = Spacing.md, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(CoveLocationIcons.Navigation, null, tint = c.success, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text("Sharing your live location", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            Text(LocationLogic.leftText(next.untilMs, now, com.cove.chat.ui.components.AppLanguage.code), color = c.textMuted, fontSize = 13.sp)
        }
        Box(
            Modifier.clip(RoundedCornerShape(8.dp)).border(1.dp, MaterialTheme.colorScheme.error, RoundedCornerShape(8.dp))
                .clickable { shares.forEach { LiveShareManager.stop(context, it.messageId, notify = true) } }
                .padding(horizontal = 14.dp, vertical = 6.dp)
        ) { Text("Stop", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) }
    }
}

// ── Asking for permission and a position ────────────────────────────────────────────────────────────────────────

/**
 * Runs [action] with the permission and a position, asking only now (after a tap). Handles the rationale (the system
 * dialog), a refusal (a dialog that opens the phone's app settings when asking again no longer works) and location
 * being switched off. [toast] reports plain failures.
 */
internal class LocationGate(
    val request: (action: suspend (com.cove.chat.location.Fix) -> Unit) -> Unit,
    val deniedDialog: @Composable () -> Unit
)

@Composable
internal fun rememberLocationGate(): LocationGate {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var pending by remember { mutableStateOf<(suspend (com.cove.chat.location.Fix) -> Unit)?>(null) }
    var denied by remember { mutableStateOf(false) }
    fun toast(text: String) = I18nToast.make(context, text, Toast.LENGTH_SHORT).show()
    fun run(action: suspend (com.cove.chat.location.Fix) -> Unit) {
        if (!DeviceLocation.providerEnabled(context)) { toast("Turn on location in your phone's settings."); return }
        scope.launch {
            toast("Finding your position…")
            val fix = DeviceLocation.currentFix(context)
            if (fix == null) toast("Your position is not available right now.") else action(fix)
        }
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val granted = result.values.any { it }
        val action = pending
        pending = null
        if (granted && action != null) run(action) else if (!granted) denied = true
    }
    return LocationGate(
        request = { action ->
            if (DeviceLocation.hasPermission(context)) run(action)
            else { pending = action; launcher.launch(DeviceLocation.PERMISSIONS) }
        },
        deniedDialog = {
            if (denied) {
                CoveConfirmDialog(
                    title = "Location access is off",
                    message = "Cove needs your location to send where you are. You can allow it in your phone's settings.",
                    confirmLabel = "Open settings",
                    onConfirm = {
                        denied = false
                        runCatching {
                            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                    },
                    onDismiss = { denied = false }
                )
            }
        }
    )
}

// ── The picker ──────────────────────────────────────────────────────────────────────────────────────────────────

/** What the picker hands back: a position, an optional name and address, and a live length when sharing live. */
internal data class LocationChoice(val lat: Double, val lng: Double, val acc: Double = 0.0, val name: String = "", val address: String = "", val liveMs: Long? = null)

/**
 * "Share a location": a map with a pin and search, then three ways to send: my current position, my live position
 * (15 min, 1 hour or 8 hours), or the pinned place. Nothing asks for permission before one of the first two is tapped.
 * With maps off on the server only the first two remain.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun LocationPickerSheet(mapsOn: Boolean, attribution: String, onSend: (LocationChoice) -> Unit, onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val api = CoveApp.instance.apiClient
    var lat by remember { mutableStateOf(30.0) }
    var lng by remember { mutableStateOf(15.0) }
    var zoom by remember { mutableStateOf(3) }
    var fixAcc by remember { mutableStateOf(0.0) }
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<MapPlace>?>(null) }
    var searchOff by remember { mutableStateOf(false) }
    var picked by remember { mutableStateOf<MapPlace?>(null) }
    var named by remember { mutableStateOf<MapPlace?>(null) }
    var liveOpen by remember { mutableStateOf(false) }
    val gate = rememberLocationGate()

    LaunchedEffect(query, mapsOn, searchOff) {
        val q = query.trim()
        if (!mapsOn || searchOff || q.length < 2) { results = null; return@LaunchedEffect }
        delay(400)
        api.searchPlaces(q, lat, lng).onSuccess { results = it }.onFailure { e ->
            if ((e as? com.cove.chat.data.remote.ApiException)?.status == 404) searchOff = true else results = emptyList()
        }
    }
    LaunchedEffect(lat, lng, picked, mapsOn, searchOff) {
        if (!mapsOn || searchOff || picked != null) return@LaunchedEffect
        delay(600)
        api.reversePlace(lat, lng).onSuccess { named = it.copy(lat = lat, lng = lng) }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = c.popover, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Spacing.md)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.lg), verticalAlignment = Alignment.CenterVertically) {
                Text("Share a location", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, modifier = Modifier.weight(1f))
                CoveIconButton(CoveStyledIcons.Close, "Close", onDismiss, size = 36.dp, iconSize = 20.dp)
            }
            if (mapsOn && !searchOff) {
                Box(Modifier.padding(horizontal = Spacing.lg, vertical = 8.dp)) {
                    CoveTextField(
                        query, { query = it }, Modifier.fillMaxWidth(), placeholder = "Search for a place",
                        leading = { Icon(CoveStyledIcons.Search, null, tint = c.textMuted, modifier = Modifier.size(18.dp)) }
                    )
                }
                results?.let { list ->
                    LazyColumn(Modifier.padding(horizontal = Spacing.lg).height(min(list.size.coerceAtLeast(1) * 52, 208).dp)) {
                        if (list.isEmpty()) item { Text("No places found", color = c.textMuted, modifier = Modifier.padding(12.dp)) }
                        items(list) { p ->
                            Column(Modifier.fillMaxWidth().clickable {
                                lat = p.lat; lng = p.lng; zoom = 16; picked = p; results = null; query = ""
                            }.padding(vertical = 8.dp, horizontal = 4.dp)) {
                                Text(p.name, color = c.textPrimary, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                if (p.address.isNotBlank()) Text(p.address, color = c.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
            if (mapsOn) {
                TileMapView(
                    lat, lng, zoom.toFloat(), attribution, Modifier.fillMaxWidth().height(220.dp), centerPin = true,
                    onMove = { la, lo, z -> lat = la; lng = lo; zoom = z; picked = null }
                ) {
                    Column(Modifier.align(Alignment.TopEnd).padding(12.dp).clip(RoundedCornerShape(10.dp)).background(c.card).border(1.dp, c.border, RoundedCornerShape(10.dp))) {
                        CoveIconButton(CoveStyledIcons.Plus, "Zoom in", { zoom = min(LocationLogic.MAX_ZOOM, zoom + 1); picked = null }, size = 36.dp, iconSize = 18.dp)
                        CoveIconButton(CoveLocationIcons.Minus, "Zoom out", { zoom = max(LocationLogic.MIN_ZOOM, zoom - 1); picked = null }, size = 36.dp, iconSize = 18.dp)
                    }
                    CoveIconButton(
                        CoveLocationIcons.Locate, "Use my position",
                        { gate.request { f -> lat = f.lat; lng = f.lng; zoom = 16; fixAcc = f.acc; picked = null } },
                        Modifier.align(Alignment.BottomEnd).padding(12.dp, 12.dp, 12.dp, 28.dp).clip(RoundedCornerShape(10.dp)).background(c.card),
                        size = 36.dp, iconSize = 18.dp
                    )
                }
            } else {
                Text(
                    "Maps are turned off on this server. You can still send where you are, as coordinates.", color = c.textMuted, fontSize = 14.sp,
                    modifier = Modifier.padding(horizontal = Spacing.lg, vertical = 8.dp)
                )
            }
            Spacer(Modifier.height(4.dp))
            PickerRow(
                CoveLocationIcons.Locate, c.accent.copy(alpha = 0.2f), "Send my current location",
                if (fixAcc > 0) "Accurate to about ${fixAcc.roundToInt()} m" else "Uses your phone's position"
            ) { gate.request { f -> fixAcc = f.acc; onSend(LocationChoice(f.lat, f.lng, f.acc)) } }
            PickerRow(CoveLocationIcons.Navigation, c.success.copy(alpha = 0.25f), "Share my live location", "15 min, 1 hour or 8 hours", chevron = true) { liveOpen = !liveOpen }
            if (liveOpen) {
                Row(Modifier.fillMaxWidth().padding(start = 76.dp, end = Spacing.lg, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("15 min" to LocationLogic.LIVE_DURATIONS_MS[0], "1 hour" to LocationLogic.LIVE_DURATIONS_MS[1], "8 hours" to LocationLogic.LIVE_DURATIONS_MS[2]).forEach { (label, ms) ->
                        CoveButton(label, { gate.request { f -> onSend(LocationChoice(f.lat, f.lng, f.acc, liveMs = ms)) } }, Modifier.weight(1f), variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                    }
                }
            }
            if (mapsOn) {
                val pin = picked ?: named
                val line = listOfNotNull(pin?.name?.takeIf { it.isNotBlank() }, LocationLogic.shortAddress(pin?.name, pin?.address).takeIf { it.isNotBlank() }).joinToString(" · ")
                PickerRow(CoveLocationIcons.MapPin, c.border, "Send the pinned place", line.ifBlank { LocationLogic.formatCoords(lat, lng) }) {
                    onSend(LocationChoice(lat, lng, name = pin?.name.orEmpty(), address = LocationLogic.shortAddress(pin?.name, pin?.address)))
                }
            }
            Row(Modifier.padding(horizontal = Spacing.lg, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(CoveStyledIcons.Lock, null, tint = c.textMuted, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(8.dp))
                Text("Only the people in this chat see it. Your phone asks for permission the first time.", color = c.textMuted, fontSize = 12.sp)
            }
        }
    }
    gate.deniedDialog()
}

@Composable
private fun PickerRow(icon: ImageVector, tint: Color, title: String, subtitle: String, chevron: Boolean = false, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = Spacing.lg, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(44.dp).clip(CircleShape).background(tint), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = c.textPrimary, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Text(subtitle, color = c.textMuted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (chevron) Icon(CoveStyledIcons.ChevronRight, null, tint = c.textMuted, modifier = Modifier.size(20.dp))
    }
}

// ── A bot asks for the location ─────────────────────────────────────────────────────────────────────────────────

/**
 * "Share your location with {bot}?": nothing is read until "Send my current location" is tapped, and what is sent is
 * an ordinary, visible location message in the chat. Cancel sends nothing.
 */
@Composable
internal fun BotLocationConsentDialog(botName: String, onSend: (LocationChoice) -> Unit, onDismiss: () -> Unit) {
    val gate = rememberLocationGate()
    CoveDialog(
        onDismiss = onDismiss, title = "Share your location with $botName?", size = DialogSize.Sm, showClose = false,
        footer = {
            CoveButton("Cancel", onDismiss, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            CoveButton("Send my current location", { gate.request { f -> onSend(LocationChoice(f.lat, f.lng, f.acc)) } }, size = ButtonSize.Sm)
        }
    ) {
        Text(
            "$botName gets the position you send. It is posted in this chat, so you can always see what you shared.",
            color = CoveTheme.extendedColors.textMuted, fontSize = 14.sp, modifier = Modifier.padding(horizontal = Spacing.lg, vertical = Spacing.sm)
        )
    }
    gate.deniedDialog()
}
