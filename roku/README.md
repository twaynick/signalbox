# SignalBox for Roku

The Roku app shows your **Home** screen (Continue watching, Watchlist, recently added), plus **Watchlist** (live progress, and the reason when something isn't moving yet), **Search**, **Library** and **Details**, and a **player**.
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

The dashboard doesn't take the zip. It wants a **signed package** (`.pkg`), and a Roku in developer mode makes that for you.

### 1. Make a signing key (once)

Connect to the TV over Telnet on port **8080**:
- **Windows:** PuTTY, Connection type **Telnet**, the TV's address, port 8080.
- **Linux or Mac:** `telnet 192.168.1.50 8080` (or `nc 192.168.1.50 8080`). Quit with `Ctrl+]` then `quit`.

Type `genkey` and wait. It prints a **password** and a **DevID**. Keep both somewhere safe (a password manager): every future version has to be signed with the same key, or Roku treats it as a different app.

### 2. Sideload, then package

1. Sideload the zip as described above and check that it opens.
2. Refresh the TV's web page and choose **Packager** (it only appears once an app is sideloaded). Check the DevID matches yours.
3. Enter an **App name/version** like `SignalBox/0.4.2` and the **genkey password**, then **Package**.
4. Download the `.pkg` from the link it shows.

The TV must be online and linked to the same Roku account as your developer dashboard, or packaging fails.

On Linux you can do steps 1 to 4 with `curl` (replace the address; the two `read` lines keep the passwords out of your shell history):

```bash
TV=192.168.1.50
read -rs DEVPASS; export DEVPASS   # the rokudev web password
read -rs KEYPASS; export KEYPASS   # the genkey password
curl --digest -u "rokudev:$DEVPASS" -F mysubmit=Install -F "archive=@dist/signalbox-roku.zip" "http://$TV/plugin_install"
curl --digest -u "rokudev:$DEVPASS" --form-string mysubmit=Package --form-string app_name=SignalBox/0.4.2 \
  --form-string "passwd=$KEYPASS" --form-string "pkg_time=$(date +%s%3N)" "http://$TV/plugin_package" | grep -o 'pkgs//\?[^"]*\.pkg'
curl --digest -u "rokudev:$DEVPASS" -o signalbox.pkg "http://$TV/pkgs/<name from the line above>.pkg"
```

Use `--form-string` for passwords: with `-F`, a password starting with `@` or `<` would be read as a file name.

### 3. Upload it

On the beta app's **App package** page, upload the `.pkg`, set the **minimum firmware to 15.1.0** (the app uses SceneGraph 1.3, which needs it), and run **static analysis**.

In the app's properties, answer **no** to the customer account question: people sign in to their own SignalBox server, not to an account you run. If it's set to yes, static analysis asks for Roku's sign-up features (getUserData, Partner Payouts) that don't apply here.

For each update: bump the version, sideload the new zip, package it with the same key, and upload the new `.pkg` to the same beta app.

The dashboard asks for a **privacy policy** and **terms of use** URL:
- `https://signalbox.site/privacy/`
- `https://signalbox.site/terms/`

## Deep links

The app accepts Roku deep links (`contentId` + `mediaType`), at launch or while it's open. `contentId` is the SignalBox library id, optionally written as `movie:12`. Movies and episodes play from where that person left off; `series` and `season` open the show. A link that arrives before the TV is linked waits until Home opens. To try one on a TV in developer mode:

```bash
curl -d '' "http://192.168.1.50:8060/launch/dev?contentId=12&mediaType=movie"
curl -d '' "http://192.168.1.50:8060/input?contentId=301&mediaType=episode"
```

## Development

- `roku/package.sh` builds the zip.
- The CI checks the code with BrighterScript (`npx -p brighterscript bsc --project roku/bsconfig.json`).
- `tests/roku/harness.mjs` runs the app in a browser with the [brs-engine](https://github.com/lvcabral/brs-engine) simulator against a test SignalBox. It's handy for screenshots, but a real TV is the final word, especially for video.
