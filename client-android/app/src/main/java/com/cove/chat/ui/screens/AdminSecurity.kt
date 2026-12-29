package com.cove.chat.ui.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.cove.chat.CoveApp
import com.cove.chat.data.model.AuditVerifyResult
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

object AdminSecurityLogic {
    /** Web `canResetProtection`: the owner for anyone, an admin for anyone who is not the owner or an admin. */
    fun canResetProtection(viewer: String?, target: String?): Boolean =
        viewer == "owner" || (viewer == "admin" && target != "owner" && target != "admin")

    fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xff) }

    /** `sha256sum` format, so `sha256sum -c` accepts the file. */
    fun sha256sumLine(hash: String, fileName: String): String = "$hash  $fileName\n"

    /** A server that sends no checksum is not held against the file. */
    fun checksumMatches(local: String, server: String): Boolean = server.isEmpty() || local.equals(server, ignoreCase = true)

    /** The name from a `Content-Disposition` header, without any folder part. */
    fun exportName(disposition: String?): String =
        Regex("filename=\"?([^\";]+)\"?").find(disposition.orEmpty())?.groupValues?.get(1)
            ?.substringAfterLast('/')?.substringAfterLast('\\')?.takeIf { it.isNotBlank() } ?: "cove-audit.jsonl"

    fun verifyMessage(result: AuditVerifyResult): String = when {
        result.ok && result.entries == 1L -> adm("admin.audit.verify_ok_one")
        result.ok -> adm("admin.audit.verify_ok", "count" to result.entries.toString())
        result.reason == "head" -> adm("admin.audit.verify_broken_head")
        else -> adm("admin.audit.verify_broken", "id" to result.firstBrokenId.orEmpty())
    }
}

/**
 * Whether the signed-in admin may remove [userId]'s two-step sign-in and passkeys. Other people's roles are only in
 * the team list, so nothing is offered until it has arrived (never guessed). The server checks again.
 */
@Composable
internal fun rememberCanResetProtection(userId: String): Boolean {
    val app = CoveApp.instance
    var allowed by remember(userId) { mutableStateOf(false) }
    LaunchedEffect(userId) {
        val viewer = app.preferencesManager.serverRole
        if ((viewer != "owner" && viewer != "admin") || userId == app.preferencesManager.userId) return@LaunchedEffect
        if (app.apiClient.getVersion().getOrNull()?.capabilities?.contains("two_factor") != true) return@LaunchedEffect
        app.apiClient.adminAdmins().onSuccess { team ->
            allowed = AdminSecurityLogic.canResetProtection(viewer, team.firstOrNull { it.id == userId }?.role)
        }
    }
    return allowed
}

/** Confirms with the admin's own password (or sign-in provider) before removing someone's protection. */
@Composable
internal fun ResetProtectionDialog(userId: String, username: String, onDismiss: () -> Unit) {
    val context = LocalContext.current
    StepUpDialog(
        t("Reset sign-in protection for {username}?").replace("{username}", username),
        t("This turns off their two-step sign-in and removes their passkeys. Their password stays the same, and the change is written to the audit log."),
        t("Reset"),
        onDismiss = onDismiss, destructive = true
    ) { password, _ ->
        CoveApp.instance.apiClient.adminResetProtection(userId, password).onSuccess {
            toast(context, t("Sign-in protection for {username} was reset").replace("{username}", username))
        }
    }
}

/** "Verify chain" and "Export" for the audit log. The export is saved with a `.sha256` file computed on the phone. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AuditIntegrity() {
    val api = CoveApp.instance.apiClient
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf<String?>(null) }
    var result by remember { mutableStateOf<AuditVerifyResult?>(null) }
    // The file and its checksum waiting to be written, one save screen after the other.
    var export by remember { mutableStateOf<Triple<String, ByteArray, String>?>(null) }

    fun write(uri: Uri, bytes: ByteArray, then: () -> Unit) {
        scope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching { context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("no stream") }.isSuccess
            }
            if (ok) then() else {
                export = null
                toast(context, adm("admin.audit.export_failed"))
            }
        }
    }

    val saveSum = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri: Uri? ->
        val file = export
        export = null
        if (uri != null && file != null) {
            write(uri, AdminSecurityLogic.sha256sumLine(file.third, file.first).toByteArray()) { toast(context, adm("admin.audit.export_done")) }
        }
    }
    val saveLog = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri: Uri? ->
        val file = export
        if (uri == null || file == null) export = null
        else write(uri, file.second) { saveSum.launch("${file.first}.sha256") }
    }

    FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        CoveButton(
            adm("admin.audit.verify"),
            {
                busy = "verify"
                scope.launch {
                    api.adminAuditVerify().fold({ result = it }, { toast(context, adm("admin.audit.verify_failed")) })
                    busy = null
                }
            },
            variant = ButtonVariant.Outline, size = ButtonSize.Sm, enabled = busy == null, loading = busy == "verify"
        )
        CoveButton(
            adm("admin.audit.export"),
            {
                busy = "export"
                scope.launch {
                    api.adminAuditExport().fold(
                        { file ->
                            val local = withContext(Dispatchers.Default) { AdminSecurityLogic.sha256Hex(file.bytes) }
                            if (!AdminSecurityLogic.checksumMatches(local, file.serverSha256)) toast(context, adm("admin.audit.export_mismatch"))
                            else {
                                export = Triple(file.fileName, file.bytes, local)
                                saveLog.launch(file.fileName)
                            }
                        },
                        { toast(context, adm("admin.audit.export_failed")) }
                    )
                    busy = null
                }
            },
            variant = ButtonVariant.Outline, size = ButtonSize.Sm, enabled = busy == null, loading = busy == "export"
        )
    }
    result?.let {
        Column {
            Text(
                AdminSecurityLogic.verifyMessage(it),
                color = if (it.ok) CoveTheme.extendedColors.textMuted else MaterialTheme.colorScheme.error,
                style = CoveType.label
            )
        }
    }
}
