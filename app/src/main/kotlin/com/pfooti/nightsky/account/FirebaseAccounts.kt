package com.pfooti.nightsky.account

import android.app.Activity
import android.content.Context
import android.util.Log
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.pfooti.nightsky.BuildConfig
import com.pfooti.nightsky.R
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.tasks.await

/**
 * Sign-in against Firebase.
 *
 * Two flows live here because there are genuinely two. On a phone this is Google sign-in through
 * Credential Manager, which replaced the deprecated `GoogleSignInClient`. Against the local
 * emulator it cannot be — the Auth emulator does not speak Google OAuth — so a development build
 * signs in with a fixed email and password, which the emulator accepts from anyone. That branch is
 * gated on [BuildConfig.USE_FIREBASE_EMULATOR], which is off unless a build explicitly asks for it,
 * so a debug build on a real phone still does the real thing.
 */
class FirebaseAccounts(private val context: Context) : Accounts {

    private val auth: FirebaseAuth = FirebaseAuth.getInstance().apply {
        if (BuildConfig.USE_FIREBASE_EMULATOR) {
            // 10.0.2.2 is the host as seen from the Android emulator. A physical device cannot
            // reach it — see PROGRESS.md §8.
            useEmulator(EMULATOR_HOST, EMULATOR_AUTH_PORT)
        }
    }

    private val _current = MutableStateFlow(auth.currentUser?.toAccount())
    override val current: StateFlow<Account?> = _current.asStateFlow()

    init {
        auth.addAuthStateListener { _current.value = it.currentUser?.toAccount() }
    }

    override suspend fun signIn(activity: Activity): SignInResult =
        if (BuildConfig.USE_FIREBASE_EMULATOR) signInToEmulator() else signInWithGoogle(activity)

    /**
     * The real flow: ask Credential Manager for a Google ID token, hand it to Firebase.
     *
     * `filterByAuthorizedAccounts = false` so a first-time tester sees their accounts rather than
     * an empty sheet — with sign-ups disabled, an unknown account is refused by Firebase anyway,
     * which is the check that matters.
     */
    private suspend fun signInWithGoogle(activity: Activity): SignInResult {
        val serverClientId = context.getString(R.string.default_web_client_id)
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(
                GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(serverClientId)
                    .build()
            )
            .build()

        return try {
            val response = CredentialManager.create(context).getCredential(activity, request)
            val googleId = GoogleIdTokenCredential.createFrom(response.credential.data)
            val credential = GoogleAuthProvider.getCredential(googleId.idToken, null)
            val user = auth.signInWithCredential(credential).await().user
                ?: return SignInResult.Failed("Firebase returned no user.")
            SignInResult.Success(user.toAccount())
        } catch (cancelled: GetCredentialCancellationException) {
            SignInResult.Cancelled
        } catch (none: NoCredentialException) {
            SignInResult.Failed("No Google account on this device. Add one in system settings.")
        } catch (error: GetCredentialException) {
            Log.w(TAG, "Credential Manager refused", error)
            SignInResult.Failed(error.message ?: "Google sign-in failed.")
        } catch (error: Exception) {
            Log.w(TAG, "Sign-in failed", error)
            SignInResult.Failed(explain(error))
        }
    }

    /** Development only. The Auth emulator accepts any credentials and invents the account. */
    private suspend fun signInToEmulator(): SignInResult = try {
        val user = runCatching { auth.signInWithEmailAndPassword(DEV_EMAIL, DEV_PASSWORD).await().user }
            .getOrNull()
            ?: auth.createUserWithEmailAndPassword(DEV_EMAIL, DEV_PASSWORD).await().user
        if (user == null) SignInResult.Failed("Emulator returned no user.")
        else SignInResult.Success(user.toAccount())
    } catch (error: Exception) {
        Log.w(TAG, "Emulator sign-in failed", error)
        SignInResult.Failed(
            "Could not reach the Auth emulator at $EMULATOR_HOST:$EMULATOR_AUTH_PORT. " +
                "Is `npm --prefix functions run serve` running?"
        )
    }

    override suspend fun signOut() {
        auth.signOut()
        // Without this the credential sheet silently reuses the last account, so "sign out" does
        // not actually let you choose a different one.
        runCatching { CredentialManager.create(context).clearCredentialState(androidx.credentials.ClearCredentialStateRequest()) }
    }

    /** Turns Firebase's failures into something a tester can act on. */
    private fun explain(error: Exception): String {
        val message = error.message.orEmpty()
        return when {
            message.contains("ADMIN_ONLY_OPERATION", ignoreCase = true) ||
                message.contains("admin-restricted", ignoreCase = true) ->
                "This Google account is not on the tester list. Sign-ups are disabled; ask to be added."
            message.contains("NETWORK", ignoreCase = true) -> "No network."
            else -> message.ifBlank { "Sign-in failed." }
        }
    }

    private fun FirebaseUser.toAccount() = Account(uid, email, displayName)

    private companion object {
        const val TAG = "FirebaseAccounts"
        const val EMULATOR_HOST = "10.0.2.2"
        const val EMULATOR_AUTH_PORT = 9099
        const val DEV_EMAIL = "dev@nightsky.test"
        const val DEV_PASSWORD = "password"
    }
}
