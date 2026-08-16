// Vendored copy of Astronomy Engine (MIT) — see README.md in this directory.
// Kept in its own module so the 10k-line upstream file never mixes with our source
// and so upstream's warnings don't pollute our build output.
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
        // Third-party source: don't fail our build on upstream's style choices.
        suppressWarnings.set(true)
    }
}
