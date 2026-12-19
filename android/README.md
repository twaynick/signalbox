# SignalBox for Android TV, Google TV and Fire TV

A small app that opens SignalBox's TV page (`/tv/` on your server) full screen and passes the remote's Back button to it. Everything you see on screen comes from the server, so most changes only need a server update, not a new app.

- `MainActivity.java`: the full-screen web view, the setup screen, and the network search (port 1111, the TV's own /24). The page gets `window.SignalBoxApp` with `deviceName()`, `model()`, `changeServer()` and `exit()`.
- `assets/setup.html`: the "Find your SignalBox" screen shown until a server is picked.

## Building

GitHub builds it on every version tag (the `android` job in `.github/workflows/release.yml`) and attaches `signalbox-tv-vX.Y.Z.apk` to the release. To build it yourself you need JDK 17, the Android SDK and Gradle 8.14:

    cd android
    SB_VERSION=0.38.0 gradle assembleRelease

Every release also gets `signalbox-tv-vX.Y.Z.aab` (`gradle bundleRelease`) for Google Play. The signing key never goes in the repo. Set `SB_KEYSTORE` (path to the .jks), `SB_KEYSTORE_PASSWORD` and optionally `SB_KEY_ALIAS` (default `signalbox`). On GitHub they come from the secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD`. Without a key the APK is signed with a throwaway one, which installs fine but can't update an app signed with a different key.
