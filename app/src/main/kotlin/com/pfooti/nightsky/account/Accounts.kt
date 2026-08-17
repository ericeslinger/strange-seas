package com.pfooti.nightsky.account

import android.app.Activity
import kotlinx.coroutines.flow.StateFlow

/** Who is signed in. Null everywhere means nobody is. */
data class Account(
    val uid: String,
    val email: String?,
    val displayName: String?,
) {
    /** Something to show a person. Falls back through what Google actually gave us. */
    val label: String get() = displayName?.takeIf { it.isNotBlank() } ?: email ?: uid.take(8)
}

/** What went wrong, in words worth showing. */
sealed interface SignInResult {
    data class Success(val account: Account) : SignInResult
    data object Cancelled : SignInResult
    data class Failed(val message: String) : SignInResult
}

/**
 * Sign-in, behind an interface.
 *
 * An interface for two reasons that are not "testing" in the abstract. Journey tests must not need
 * a real Google account or a network, and the emulator path and the production path are genuinely
 * different flows — the Firebase Auth emulator cannot do Google OAuth at all, so a development run
 * signs in a different way from a phone. Both are real implementations of the same idea.
 */
interface Accounts {

    /** Current account, or null. Emits on sign-in and sign-out. */
    val current: StateFlow<Account?>

    /**
     * Signs in, showing whatever UI the implementation needs.
     *
     * Takes an Activity because Credential Manager puts a system sheet on screen, and that needs
     * something to attach to — the same constraint Spotify's consent screen has.
     */
    suspend fun signIn(activity: Activity): SignInResult

    suspend fun signOut()
}
