package com.pfooti.nightsky.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.ui.about.AboutScreen
import com.pfooti.nightsky.ui.account.SignInScreen
import com.pfooti.nightsky.ui.session.SessionScreen
import com.pfooti.nightsky.ui.settings.SettingsScreen

private object Routes {
    const val SESSION = "session"
    const val SETTINGS = "settings"
    const val ABOUT = "about"
}

@Composable
fun NightSkyApp(container: AppContainer) {
    // A gate rather than a route: signed out, there is nothing else in the app to navigate to, and
    // a back stack that can return to a half-usable session is worse than no back stack.
    val account by container.accounts.current.collectAsStateWithLifecycle()
    if (account == null) {
        SignInScreen(accounts = container.accounts)
        return
    }

    val navController = rememberNavController()
    NavHost(navController = navController, startDestination = Routes.SESSION) {
        composable(Routes.SESSION) {
            SessionScreen(
                container = container,
                onOpenSettings = { navController.navigate(Routes.SETTINGS) },
            )
        }
        composable(Routes.SETTINGS) {
            SettingsScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onAbout = { navController.navigate(Routes.ABOUT) },
            )
        }
        composable(Routes.ABOUT) {
            AboutScreen(onBack = { navController.popBackStack() })
        }
    }
}
