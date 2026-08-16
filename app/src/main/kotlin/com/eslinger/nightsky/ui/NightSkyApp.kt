package com.eslinger.nightsky.ui

import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.eslinger.nightsky.AppContainer
import com.eslinger.nightsky.ui.session.SessionScreen
import com.eslinger.nightsky.ui.settings.SettingsScreen

private object Routes {
    const val SESSION = "session"
    const val SETTINGS = "settings"
}

@Composable
fun NightSkyApp(container: AppContainer) {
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
            )
        }
    }
}
