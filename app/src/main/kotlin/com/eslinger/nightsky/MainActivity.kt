package com.eslinger.nightsky

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.eslinger.nightsky.ui.NightSkyApp
import com.eslinger.nightsky.ui.theme.NarratedNightSkyTheme

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            NarratedNightSkyTheme {
                NightSkyApp(container = (application as NightSkyApplication).container)
            }
        }
    }
}
