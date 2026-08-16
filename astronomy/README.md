# :astronomy — vendored Astronomy Engine

`src/main/kotlin/io/github/cosinekitty/astronomy/astronomy.kt` is an **unmodified** copy of
[Astronomy Engine](https://github.com/cosinekitty/astronomy) by Don Cross, MIT licensed
(see `LICENSE`).

- **Version vendored:** `v2.1.19`
- **Source:** `source/kotlin/src/main/kotlin/io/github/cosinekitty/astronomy/astronomy.kt`
- **Why vendored:** the Kotlin edition is not published to Maven Central — upstream ships it as a
  single source file intended to be dropped into your project. It depends only on `kotlin.math`,
  so it works unchanged on the JVM and on Android with no desugaring.

## Updating

```sh
V=v2.1.19  # bump this
curl -L -o astronomy/src/main/kotlin/io/github/cosinekitty/astronomy/astronomy.kt \
  "https://raw.githubusercontent.com/cosinekitty/astronomy/$V/source/kotlin/src/main/kotlin/io/github/cosinekitty/astronomy/astronomy.kt"
curl -L -o astronomy/LICENSE "https://raw.githubusercontent.com/cosinekitty/astronomy/$V/LICENSE"
./gradlew :sky:test   # our engine tests are the regression check
```

Do not edit the vendored file. If something needs changing, wrap it in `:sky` instead.

## Gotcha: `defineStar` is global state

Fixed objects (stars, Messier objects) are computed by binding RA/Dec to one of the eight
`Body.Star1..Star8` slots via `defineStar()`. Those slots are **process-global mutable state**.
`SkyEngine` in `:sky` serialises all access behind a lock and only uses `Body.Star1`; if you call
`defineStar` anywhere else you will corrupt in-flight calculations.
