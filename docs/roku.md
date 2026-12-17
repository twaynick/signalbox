# Roku app

SignalBox has its own Roku app. You get a Home screen with Continue watching, your list and what was just added, plus My list, Search, the Library and a player. If the TV can play a file as it is, it gets the file as it is. If it can't, your SignalBox server converts it on the fly.

## Get the app

Find SignalBox in Roku's Streaming Store, the same way you'd add Netflix or anything else. Press **Home** on the remote, go to **Streaming Store** (or search for "SignalBox"), pick it and choose **Add app**. It shows up at the end of your home screen.

The app updates by itself like any other Roku app, so there's nothing to do when a new version comes out.

## Link the TV to your server

The first time you open the app it asks for your SignalBox address. Type the same one you use at home, like `192.168.1.130:1111`.

The TV then shows a short code and a QR code. Scan the QR code with your phone and confirm, or type the code into **Settings → TVs** in SignalBox. You can also go to `http://<your-server>:1111/link` and enter it there.

Whoever links the TV decides whose TV it is. If a member links it, it opens straight into their profile. An admin can turn any TV into a **Shared TV**, which shows "Who's watching?" when it starts, and everyone keeps their own place and their own list.

> If the QR code opens an address your phone can't get to (for example the TV uses a LAN IP and you'd rather use your HTTPS name), set `SB_PUBLIC_URL`. It's in the [settings reference](/docs/settings-reference/).

## Unlinking a TV

Every linked TV is listed in **Settings → TVs**. Remove one there and it'll ask to be linked again next time it opens.
