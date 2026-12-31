# Android TV, Fire TV and other TVs

There are SignalBox apps for Android TV, Google TV, Fire TV, LG and Samsung TVs. They all open the same TV page, which has Home, Watchlist, Search, the Library, Music, Books, Photos and a player, and works with a remote. If your TV isn't one of those but has a decent web browser, you can open that page directly.

These apps aren't in the TV makers' stores yet, so you have to install them yourself for now.

They work much like the Roku app. The [Roku guide](/docs/roku/) covers signing in, the settings you get with **Down** while something plays, Shared TVs, captions, color themes, music, books, photos, choosing your Home rows, the admin Downloads screen and Find releases, and all of that is the same here.

## Fire TV

You can install apps from outside Amazon's store with a free app called **Downloader**.

1. On the Fire TV, search for **Downloader** and install it.
2. Go to **Settings → My Fire TV → Developer options → Install unknown apps** and turn it on for Downloader. If you don't see Developer options, open **Settings → My Fire TV → About** and press the middle button on your Fire TV's name seven times.
3. Open Downloader and type the address of the `signalbox-tv-v….apk` file from the [latest release](https://github.com/twaynick/signalbox/releases/latest). Say yes when it asks to install it. Afterwards it offers to **Delete** the downloaded file, and you can, because you don't need it any more.

SignalBox is then under **Your Apps & Channels**, and you can move it to the front from there.

## Android TV and Google TV

You have to allow apps from outside the Play Store first, but only once.

1. Go to **Settings → System → About** and press the middle button on **Android TV OS build** seven times, until it says you're a developer.
2. Install a file manager or the free **Downloader** app from the Play Store. Allow it under **Settings → Apps → Security & restrictions → Unknown sources**.
3. Use it to download the `.apk` from the [latest release](https://github.com/twaynick/signalbox/releases/latest), and open the file to install it.

You can also do it from a computer with `adb install signalbox-tv-v….apk`.

## First start

The app looks for SignalBox on your home network, on port 1111. Pick your server when it appears. If it doesn't, type the address you'd use in a browser, like `192.168.1.130:1111` or `https://signalbox.example.com`, and press **Connect**. You'll have to do that if SignalBox is on another port or VLAN, or only reachable through a reverse proxy.

Next, the app asks how you want to sign in. **Sign in on this TV** takes your SignalBox username and password. **Use my phone** shows a QR code and a short code instead, which is quicker than typing with the remote. If you ever need to use a different server, go to **Settings** in the menu on the left and pick **Change server**.

**Back** on the remote takes you to the previous screen. If you're on Home, it asks whether you want to leave the app.

## Trailers

Movie and show pages have a **Trailer** button. If you stay on a movie's page for a few seconds, the trailer also starts playing behind it without sound. You can turn that off under **Settings → Playback**.

YouTube trailers play full screen. Use **Play/Pause** to pause and **Back** to close. If you pick something you don't have yet, from Trending, Search or your Watchlist, its page has **Add to Watchlist** and **Trailer**.

## Theme music

A show's page plays the show's theme quietly, once, if [your server has one](/docs/video-playback/#theme-music). You can turn that off under **Settings → Playback** too.

## Updating

When there's a new version of SignalBox, install the new `.apk` the same way you did the first one. It replaces the old app, and the TV stays linked. If Android says it "conflicts with an existing package", uninstall SignalBox, install the new one and link the TV again.

## LG TVs (webOS)

This works on LG TVs from 2020 or newer (webOS 5 and up). You need the TV in Developer Mode, which is free but takes a few steps.

1. Make a free account at [webostv.developer.lge.com](https://webostv.developer.lge.com). On the TV, get the **Developer Mode** app from LG's Content Store and sign in to your account there. Turn **Dev Mode Status** on and let the TV restart.
2. On a computer on the same network, install [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop), which is also free. Add your TV using the passphrase from the Developer Mode app, then install the `signalbox-lg-v….ipk` file from the [latest release](https://github.com/twaynick/signalbox/releases/latest).

SignalBox is then with your other apps.

Developer Mode turns itself off after a while, and the apps you installed go with it. To stop that, press **Extend** in the Developer Mode app now and then, or let Dev Manager do it for you. If your TV has the Homebrew Channel, you can install the `.ipk` from there and skip all of this.

## Samsung TVs (Tizen)

This works on Samsung TVs from 2020 or newer (Tizen 5.5 and up). It's the most work of the lot, because Samsung only runs apps signed with a certificate made for your TV. You need a computer and a free Samsung account.

1. Install [Tizen Studio](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html) with the TV extensions.
2. On the TV, open **Apps**, then press **1 2 3 4 5** on the remote. Turn **Developer mode** on, type your computer's IP address and restart the TV.
3. In Tizen Studio, connect to the TV in **Device Manager**. Then make a Samsung certificate in **Certificate Manager**. It asks you to sign in with your Samsung account, and adds your TV to the certificate.
4. Unzip `signalbox-samsung-v….zip` from the [latest release](https://github.com/twaynick/signalbox/releases/latest) and import the folder into Tizen Studio as a project. Choose **Run As → Tizen Web Application** with your TV picked.

## How the LG and Samsung apps start

The first time, they look for SignalBox on your network or let you type its address, like the Android app does. After that they go straight to your server. **Change server** in Settings brings the first screen back.

## Any other TV

On game consoles, older smart TVs and anything else with a web browser, open `http://<your-server>:1111/tv`. Use the arrows, OK and Back on the remote. Your server converts whatever the browser can't play.

Some TV browsers handle this better than others. If the arrows don't do anything, try the TV's pointer or a USB keyboard.
