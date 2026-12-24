package com.cove.chat.data.remote

import kotlinx.serialization.Serializable

/** `sign_in` of `GET /api/version`; a server that leaves it out has passwords only. */
@Serializable
data class SignInMethods(val password: Boolean = true, val sso: List<SsoProvider> = emptyList())

@Serializable
data class SsoProvider(val id: String, val name: String = "")

private val LINE_BREAKERS = Regex("[\\p{Cc}\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]+")

/** The admin's name for a provider as one line of plain text, whatever was typed into it. */
fun providerName(name: String): String = isolateName(name.replace(LINE_BREAKERS, " ").trim().take(80))

/** Keeps the name in its own direction, and out of the translation tables. */
private fun isolateName(name: String): String = "${Char(0x2068)}$name${Char(0x2069)}"

/** What the login screen shows above, or in place of, the username and password form. */
data class LoginLayout(
    val providers: List<SsoProvider> = emptyList(),
    /** With providers the form waits behind a link. */
    val formBehindLink: Boolean = false,
    /** Only the server owner can use a password, and nobody can sign up with one. */
    val passwordsOff: Boolean = false
)

/** [server] is the address the app talks to; a provider is offered only when the app may open it in the browser. */
fun loginLayout(signIn: SignInMethods?, server: String): LoginLayout {
    val providers = signIn?.sso.orEmpty().filter { ssoStartUrl(server, it.id) != null }
    return LoginLayout(providers, providers.isNotEmpty(), signIn?.password == false)
}

/** Where settings that need the browser live: the web client, or else the server's own address. */
fun webClientAddress(signInUrl: String, server: String): String? = webOrigin(signInUrl) ?: webOrigin(server)
