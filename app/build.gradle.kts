import java.util.Properties

plugins {
    // AGP 9 has built-in Kotlin support, so `org.jetbrains.kotlin.android` must NOT be applied here
    // — it fails the build. The JVM modules still use the standalone plugin.
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// Spotify credentials are per-developer, so they live in local.properties (git-ignored) rather
// than in the build script. Absent credentials are fine: the app falls back to no music control.
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val spotifyClientId: String = localProperties.getProperty("spotify.clientId", "")
val spotifyRedirectScheme: String = localProperties.getProperty("spotify.redirectScheme", "nightsky")

// The Spotify App Remote SDK is a manually downloaded .aar (it is not on any Maven repo), so the
// integration only compiles once that file is dropped into app/libs/. See app/libs/README.md.
val spotifySdkAars = fileTree("libs") { include("*.aar") }
val spotifySdkPresent = !spotifySdkAars.isEmpty

android {
    namespace = "com.eslinger.nightsky"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.eslinger.nightsky"
        minSdk = 26          // AudioFocusRequest, the API the whole ducking design rests on.
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"

        // App Remote authorises through the installed Spotify app, so the redirect URI only has to
        // match what is registered in the Spotify developer dashboard — no intent filter needed.
        buildConfigField("String", "SPOTIFY_CLIENT_ID", "\"$spotifyClientId\"")
        buildConfigField("String", "SPOTIFY_REDIRECT_URI", "\"$spotifyRedirectScheme://callback\"")
        buildConfigField("boolean", "SPOTIFY_SDK_PRESENT", spotifySdkPresent.toString())
    }

    // src/main/kotlin is a default source directory under AGP 9; only the optional Spotify one
    // has to be added, and only when its SDK is actually present.
    if (spotifySdkPresent) {
        sourceSets.getByName("main").kotlin.directories.add("src/spotify/kotlin")
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    lint {
        // ObsoleteSdkInt fires on res/mipmap-anydpi-v26, because minSdk is also 26. The advice
        // cannot be followed: AAPT2 refuses a bare `mipmap-anydpi` folder, so the qualifier has to
        // stay. Nothing else in this codebase can trigger this check — minSdk 26 leaves almost no
        // SDK_INT guards — so silencing it costs nothing and keeps the report clean.
        disable += "ObsoleteSdkInt"
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}")
    }
}

dependencies {
    implementation(project(":sky"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.coroutines.android)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.common)

    if (spotifySdkPresent) implementation(spotifySdkAars)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
