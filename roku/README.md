# SignalBox for Roku

The Roku app shows your **Home** screen (Continue watching, My list, recently added), plus **My list** (live progress, and the reason when something isn't moving yet), **Search**, **Library** and **Details**, and a **player**.
- Files the TV can play are sent as they are, and seeking works normally.
- Everything else is converted by your SignalBox server into a stream the TV can play.
- Shared TVs show a "Who's watching?" screen, and each person keeps their own place and list.

## Try it on your TV (sideloading)

1. **Turn on developer mode on the Roku.** With the Roku remote, press **Home ×3, Up ×2, Right, Left, Right, Left, Right**. Accept the agreement, set a password, and note the address it shows (like `http://192.168.1.50`). The TV restarts.
2. **Get the app zip.** Use `signalbox-roku-vX.Y.Z.zip` from the GitHub release, or build it yourself with `bash roku/package.sh`, which creates `dist/signalbox-roku.zip`.
3. **Install it.** Open the Roku's address in a browser on the same network, sign in as `rokudev` with your password, choose **Upload**, pick the zip, and press **Install with zip**.
4. **On the TV:** enter your SignalBox address (like `192.168.1.130:1111`). The TV then shows a code. In SignalBox on your phone or computer, open **Settings → TVs** (or `http://<server>:1111/link`) and type the code.

A Roku in developer mode can only have **one** sideloaded app at a time, and installing a new zip replaces it. To update, upload the new zip the same way.

## Putting it on all the household TVs

Sideloading works per TV. To install it on several Roku TVs without developer mode, publish it as a **beta app** in the Roku developer dashboard (developer.roku.com). Beta apps skip Roku's certification and install by invite link, on up to 20 Roku accounts, for 120 days at a time.

The dashboard asks for a **privacy policy** and **terms of use** URL:
- `https://signalbox.site/privacy/`
- `https://signalbox.site/terms/`

## Development

- `roku/package.sh` builds the zip.
- The CI checks the code with BrighterScript (`npx -p brighterscript bsc --project roku/bsconfig.json`).
- `tests/roku/harness.mjs` runs the app in a browser with the [brs-engine](https://github.com/lvcabral/brs-engine) simulator against a test SignalBox. It's handy for screenshots, but a real TV is the final word, especially for video.
