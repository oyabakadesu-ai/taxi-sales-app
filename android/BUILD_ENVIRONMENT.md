# Android build environment

The Android project uses a pinned toolchain so local and CI builds use the same versions.

## Required versions

- JDK: 17 (Temurin recommended)
- Gradle: 8.9 via the checked-in Gradle Wrapper
- Android SDK Platform: 35
- Android SDK Build Tools: 35.0.0
- Android Gradle Plugin: 8.7.3 (see `build.gradle`)

## First-time SDK setup

Install Android command-line tools, accept the Android SDK licenses, then install the exact packages:

```sh
sdkmanager --licenses
sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"
```

Set `ANDROID_SDK_ROOT` to the SDK directory. Do not commit `local.properties`; it is machine-specific.

## Build

From the repository root:

```sh
./android/gradlew -p android --no-daemon compileReleaseJavaWithJavac
```

The wrapper downloads Gradle 8.9 and verifies the distribution against the official SHA-256 in `gradle-wrapper.properties`. The wrapper JAR is from the Gradle 8.9.0 source tag and is checked against Gradle's published checksum in CI.

## CI

The dedicated wrapper validation workflow installs JDK 17, Android SDK Platform 35 and Build Tools 35.0.0, verifies the wrapper JAR checksum, then compiles Java sources. It does not assemble or publish an APK.
