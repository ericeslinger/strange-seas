// Pure Kotlin/JVM: the catalog and the night-planning engine. No Android APIs here, so it is
// fast to unit test — `./gradlew :sky:test` runs without the Android SDK installed.
plugins {
    alias(libs.plugins.kotlin.jvm)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    api(project(":astronomy"))
    testImplementation(libs.junit)
}

tasks.test {
    testLogging {
        events("passed", "failed", "skipped")
    }
}

/**
 * Prints the narration schedule for the next N nights — the content team's view of the engine.
 * Every knob has a default, so bare `./gradlew :sky:previewNights` prints two weeks over SF.
 */
// Read at configuration time, deliberately. Reaching for `project` inside argumentProviders (i.e.
// at execution time) is unsupported with the configuration cache, which this build has enabled —
// the task failed outright rather than degrading. -P properties are configuration inputs anyway,
// so resolving them here is both correct and enough to make the cache invalidate when they change.
val previewArgs: List<String> =
    listOf("lat", "lon", "nights", "zone", "hours", "minAlt", "magLimit", "maxEvents", "start", "mode")
        .mapNotNull { key -> (project.findProperty(key) as String?)?.let { "--$key=$it" } }

tasks.register<JavaExec>("previewNights") {
    group = "application"
    description = "Print the narration schedule for the next N nights (-Plat -Plon -Pnights -Pzone -Phours -Pmode)"
    mainClass.set("com.pfooti.nightsky.sky.PreviewKt")
    classpath = sourceSets["main"].runtimeClasspath
    // Plain `args`, not an argumentProvider: a lambda declared here captures the build script
    // object, which the configuration cache refuses to serialize.
    args = previewArgs
}
