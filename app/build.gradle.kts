import java.util.Properties

plugins {
    // AGP 9 has built-in Kotlin support, so `org.jetbrains.kotlin.android` must NOT be applied here
    // — it fails the build. The JVM modules still use the standalone plugin.
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.google.services)
}

// Spotify credentials are per-developer, so they live in local.properties (git-ignored) rather
// than in the build script. Absent credentials are fine: the app falls back to no music control.
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val spotifyClientId: String = localProperties.getProperty("spotify.clientId", "")
val spotifyRedirectScheme: String = localProperties.getProperty("spotify.redirectScheme", "nightsky")

// Google Cloud TTS credentials. Either an API key here, or a service-account JSON dropped at
// app/src/main/assets/gcp-tts-service-account.json. See docs/gcp-tts.md.
val gcpTtsApiKey: String = localProperties.getProperty("gcp.tts.apiKey", "")

// The Spotify App Remote SDK is a manually downloaded .aar (it is not on any Maven repo), so the
// integration only compiles once that file is dropped into app/libs/. See app/libs/README.md.
val spotifySdkAars = fileTree("libs") { include("*.aar") }
val spotifySdkPresent = !spotifySdkAars.isEmpty

// Point the app at the local Firebase emulators instead of production. Never on by default: a
// debug build on a real phone must use production auth, or "it works on my desk" means nothing.
//   ./gradlew :app:installDebug -PuseFirebaseEmulator=true
val useFirebaseEmulator = (project.findProperty("useFirebaseEmulator") as String?) == "true"

android {
    namespace = "com.pfooti.nightsky"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.pfooti.nightsky"
        minSdk = 26          // AudioFocusRequest, the API the whole ducking design rests on.
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "SPOTIFY_CLIENT_ID", "\"$spotifyClientId\"")
        buildConfigField("String", "SPOTIFY_REDIRECT_URI", "\"$spotifyRedirectScheme://callback\"")

        // Auth SDK 5 refuses to start unless the app itself declares an intent-filter matching the
        // redirect URI — it checks eagerly and throws inside its own LoginActivity's onCreate, so
        // a mismatch is a crash rather than a failed sign-in. The scheme is fed to the manifest
        // from here so the filter and BuildConfig.SPOTIFY_REDIRECT_URI cannot disagree.
        manifestPlaceholders["spotifyRedirectScheme"] = spotifyRedirectScheme
        manifestPlaceholders["spotifyRedirectHost"] = "callback"
        buildConfigField("boolean", "SPOTIFY_SDK_PRESENT", spotifySdkPresent.toString())
        buildConfigField("String", "GCP_TTS_API_KEY", "\"$gcpTtsApiKey\"")
        buildConfigField("boolean", "USE_FIREBASE_EMULATOR", useFirebaseEmulator.toString())
    }

    // src/main/kotlin is a default source directory under AGP 9; only the optional Spotify one
    // has to be added, and only when its SDK is actually present.
    if (spotifySdkPresent) {
        sourceSets.getByName("main").kotlin.directories.add("src/spotify/kotlin")
    }

    // Narration is synthesised at runtime, so what the APK needs is the words. The scripts are
    // bundled straight from where they are authored — no generated copy to drift, no build step —
    // and NarrationScriptLibrary strips the front matter when it loads them.
    //
    // Do NOT replace this with a custom task class declared in this file: a `class` declaration in
    // a build.gradle.kts silently truncates the rest of the script (dependencies included) with no
    // error at all. If a generator is ever needed, it belongs in buildSrc.
    sourceSets.getByName("main").assets.directories.add("../content/scripts")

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
    implementation(libs.kotlinx.coroutines.play.services)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.common)

    // The .aar has no POM, so its own dependencies have to be named here. Gson is one: the SDK
    // builds a GsonMapper inside ConnectionParams' constructor and dies with NoClassDefFoundError
    // without it. Both go in together — neither is any use alone.
    if (spotifySdkPresent) {
        implementation(spotifySdkAars)
        implementation(libs.gson)
        implementation(libs.spotify.auth)
    }

    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.auth)
    implementation(libs.firebase.functions)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services)
    implementation(libs.google.id)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)

    androidTestImplementation(libs.junit)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.core.ktx)
    androidTestImplementation(libs.androidx.test.rules)
    androidTestImplementation(libs.androidx.test.espresso.core)
    androidTestImplementation(libs.androidx.test.uiautomator)
    androidTestImplementation(libs.kotlinx.coroutines.test)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}
