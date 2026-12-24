package com.cove.chat.ui.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.cove.chat.data.model.AuthUser
import com.cove.chat.data.remote.AppCodeRequest
import com.cove.chat.data.remote.AppSignIn

/** Signing in through the browser, as the login screen sees it. */
class AppSignInViewModel : ViewModel() {
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var signedIn by mutableStateOf(false)
        private set

    fun clearError() {
        error = null
    }

    /** Opens the browser for a new sign-in; [open] says whether something could show the page. */
    fun start(server: String, signInUrl: String, open: (String) -> Boolean) {
        if (busy) return
        error = null
        val address = AppSignIn.begin(server, signInUrl) ?: return
        if (!open(address)) {
            AppSignIn.cancel()
            error = "No web browser found."
        }
    }

    /** Uses the code a link brought back, if one is waiting. */
    suspend fun exchange(server: String, send: suspend (AppCodeRequest) -> Result<AuthUser>) {
        val request = AppSignIn.take(server) ?: return
        busy = true
        error = null
        val result = send(request)
        if (result.isSuccess) signedIn = true
        else {
            busy = false
            error = signInError(result.exceptionOrNull()?.message)
        }
    }
}
