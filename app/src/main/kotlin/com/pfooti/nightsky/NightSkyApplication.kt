package com.pfooti.nightsky

import android.app.Application
import androidx.annotation.VisibleForTesting

class NightSkyApplication : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }

    /**
     * Swaps the dependency graph before an Activity reads it.
     *
     * Instrumented tests call this from the test process, then launch the Activity — which picks up
     * whatever is here at `setContent` time. Substituting the whole container rather than reaching
     * into it keeps the production path identical: nothing in `src/main` branches on being tested.
     */
    @VisibleForTesting
    fun replaceContainer(replacement: AppContainer) {
        container = replacement
    }
}
