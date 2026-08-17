// Top-level build file. Plugins are declared here with `apply false` so that the
// versions resolve once for the whole build; each module opts in via `alias(...)`.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.google.services) apply false
}
