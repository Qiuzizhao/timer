#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK directory}"
CI=1 EXPO_NO_GIT_STATUS=1 npx expo prebuild --platform android --no-install --skip-dependency-update react-native,react
./android/gradlew -p android :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain
version=$(node -p 'require("./app.json").expo.version')
build_number=$(node -p 'require("./app.json").expo.android.versionCode')
mkdir -p dist/android
cp android/app/build/outputs/apk/release/app-release.apk "dist/android/Timer-$version-$build_number-arm64.apk"
shasum -a 256 "dist/android/Timer-$version-$build_number-arm64.apk"
