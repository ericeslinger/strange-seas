package com.pfooti.nightsky.ui.account

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.pfooti.nightsky.BuildConfig
import com.pfooti.nightsky.R
import com.pfooti.nightsky.account.Accounts
import com.pfooti.nightsky.account.SignInResult
import kotlinx.coroutines.launch

/**
 * The wall before the night.
 *
 * Sign-in exists so the narration proxy can tell who is calling — the app no longer holds a
 * credential of its own, and the server needs an account to bill and to rate-limit. It is stated
 * plainly here rather than left as an unexplained gate, because being asked to sign in to hear
 * about stars deserves a reason.
 */
@Composable
fun SignInScreen(accounts: Accounts) {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val scope = rememberCoroutineScope()
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Image(
            painter = painterResource(R.drawable.ic_mark),
            contentDescription = null,
            modifier = Modifier.size(64.dp),
        )
        Spacer(Modifier.height(16.dp))
        Text("Strange Seas", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(4.dp))
        Text(
            "A sea of stars.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(12.dp))
        Text(
            "Sign in so the narration can be synthesised for you. Nothing about the sky is stored " +
                "against your account — it is how the voice is paid for.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(28.dp))

        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Button(
                enabled = !working && activity != null,
                onClick = {
                    val host = activity ?: return@Button
                    working = true
                    error = null
                    scope.launch {
                        when (val result = accounts.signIn(host)) {
                            is SignInResult.Success -> Unit // the gate re-composes on its own
                            is SignInResult.Cancelled -> error = null
                            is SignInResult.Failed -> error = result.message
                        }
                        working = false
                    }
                },
            ) {
                Text(if (BuildConfig.USE_FIREBASE_EMULATOR) "Sign in as test user" else "Sign in with Google")
            }
            if (working) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
        }

        if (BuildConfig.USE_FIREBASE_EMULATOR) {
            Spacer(Modifier.height(12.dp))
            Text(
                "Development build — talking to the local Firebase emulators, not production.",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary,
            )
        }

        error?.let {
            Spacer(Modifier.height(16.dp))
            Text(it, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
        }
    }
}

/** Compose hands out a ContextWrapper, not the Activity; unwrap until one turns up. */
private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
