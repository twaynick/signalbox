# Android TV, Fire TV and other TVs

Besides the Roku app, SignalBox has a TV page that works with a remote: Home, Watchlist, Search, the Library, Music, Books, Photos, movie and show pages and a player, all moved around with the arrow keys. Small apps open it full screen on Android TV, Google TV, Fire TV, LG and Samsung TVs. Any other TV with a decent web browser can open the page directly.

None of these are in the TV makers' app stores yet, so for now you install them yourself. The steps for each are below.

It links to your server the same way the Roku app does, so everything in the [Roku guide](/docs/roku/) about setup codes, Shared TVs, captions, color themes, music, books, photos, the admin Downloads screen and Find releases works the same here.

## Fire TV

Fire TV can install apps from outside Amazon's store with the free **Downloader** app.

1. On the Fire TV, search for **Downloader** and install it.
2. Go to **Settings → My Fire TV → Developer options → Install unknown apps** and turn it on for Downloader. (If you don't see Developer options, open **Settings → My Fire TV → About** and press the middle button on your Fire TV's name seven times.)
3. Open Downloader and type the address of the `signalbox-tv-v….apk` file from the [latest release](https://github.com/twaynick/signalbox/releases/latest). Downloader asks whether to install it. Say yes, then **Delete** the downloaded file when it offers, since you don't need it any more.

SignalBox now shows up under **Your Apps & Channels**. You can move it to the front from there.

## Android TV and Google TV

Google TV and Android TV also need you to allow apps from outside the Play Store once.

1. Go to **Settings → System → About** and press the middle button on **Android TV OS build** seven times until it says you're a developer.
2. Install a file manager or the free **Downloader** app from the Play Store, and allow it under **Settings → Apps → Security & restrictions → Unknown sources**.
3. Download the `.apk` from the [latest release](https://github.com/twaynick/signalbox/releases/latest) with it and open it to install.

If you'd rather use a computer, `adb install signalbox-tv-v….apk` works too.

## First start

The app looks around your home network for SignalBox on port 1111, just like the Roku app. Pick your server when it shows up. If it doesn't (another port, another VLAN, or you only reach it through a reverse proxy), type the address you use in a browser, like `192.168.1.130:1111` or `https://signalbox.example.com`, and press **Connect**.

Then link the TV with the setup code, the QR code, or **Sign in on the TV**. To point the app at a different server later, go to **Settings** in the menu on the left and pick **Change server**.

The **Back** button goes back a screen. On Home it asks whether you want to leave the app.

## Trailers

Movie and show pages have a **Trailer** button, and after a few seconds the trailer plays muted behind the page. YouTube trailers play full screen; **Play/Pause** pauses them and **Back** closes them. Picking something you don't have yet, from Trending, Search or your Watchlist, opens its own page with **Add to Watchlist** and **Trailer**. Turn the background previews off under **Settings → Playback**.

## Updating

When a new SignalBox version comes out, install the new `.apk` the same way. It replaces the old one and keeps the TV linked. If Android says the app "conflicts with an existing package", uninstall SignalBox first and install it again, then link the TV again.

## LG TVs (webOS)

LG lets you install your own apps once the TV is in Developer Mode. It's free, but it takes a few steps the first time.

1. Make a free account at [webostv.developer.lge.com](https://webostv.developer.lge.com) and sign in to it on the TV through the **Developer Mode** app from LG's Content Store. Turn **Dev Mode Status** on and let the TV restart.
2. On a computer on the same network, install [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) (free), add your TV with the passphrase the Developer Mode app shows, and install the `signalbox-lg-v….ipk` file from the [latest release](https://github.com/twaynick/signalbox/releases/latest).

SignalBox then shows up with your other apps. Developer Mode switches itself off after a while unless you press **Extend** in the Developer Mode app (Dev Manager can do that for you), and when it does, the apps you installed go too. If your TV runs the Homebrew Channel, you can install the `.ipk` from there instead and skip all that.

It works on LG TVs from 2020 or newer (webOS 5 and up).

## Samsung TVs (Tizen)

Samsung only runs apps signed with a certificate made for your TV, so this one takes the most setup. You'll need a computer and a free Samsung account.

1. Install [Tizen Studio](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html) with the TV extensions.
2. On the TV, open **Apps**, then press **1 2 3 4 5** on the remote. Turn **Developer mode** on, type your computer's IP address and restart the TV.
3. In Tizen Studio, connect to the TV in **Device Manager**, then make a Samsung certificate in **Certificate Manager** (it asks you to sign in with your Samsung account and adds your TV to it).
4. Unzip `signalbox-samsung-v….zip` from the [latest release](https://github.com/twaynick/signalbox/releases/latest), import the folder into Tizen Studio as a project and choose **Run As → Tizen Web Application** with your TV picked.

It works on Samsung TVs from 2020 or newer (Tizen 5.5 and up).

## How the LG and Samsung apps start

The first time, they look for SignalBox on your network or let you type its address, same as the Android app. After that they open straight into your server. **Change server** in Settings takes you back to that first screen.

## Any other TV

Game consoles, older smart TVs and anything else with a web browser can open the TV page directly: go to `http://<your-server>:1111/tv` in the TV's browser. Use the remote's arrows, OK and Back. It plays whatever the browser can play, and your server converts the rest.

How well this works depends on the browser. If the arrows don't move anything, try the TV's pointer or a USB keyboard.
