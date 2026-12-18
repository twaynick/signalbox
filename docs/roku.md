# Roku app

SignalBox has its own Roku app. You get a Home screen with Continue watching, your list and what was just added, plus My list, Search, the Library and a player. If the TV can play a file as it is, it gets the file as it is. If it can't, your SignalBox server converts it on the fly.

## Get the app

Find SignalBox in Roku's Streaming Store, the same way you'd add Netflix or anything else. Press **Home** on the remote, go to **Streaming Store** (or search for "SignalBox"), pick it and choose **Add app**. It shows up at the end of your home screen.

The app updates by itself like any other Roku app, so there's nothing to do when a new version comes out.

## Link the TV to your server

The first time you open the app it asks for your SignalBox address. Type the same one you use at home, like `192.168.1.130:1111`.

The TV then shows a short code and a QR code. Scan the QR code with your phone and confirm, or type the code into **Settings → TVs** in SignalBox. You can also go to `http://<your-server>:1111/link` and enter it there.

No phone nearby? Pick **Sign in on the TV** and type your SignalBox username and password with the remote (or say them, if your remote has a mic). The password is hidden as you type. A TV linked this way is always your own, not a Shared TV, and five wrong passwords lock that name out for 15 minutes, same as the sign-in page.

Whoever links the TV decides whose TV it is. If a member links it, it opens straight into their profile. An admin can turn any TV into a **Shared TV**, which shows "Who's watching?" when it starts, and everyone keeps their own place and their own list.

> If the QR code opens an address your phone can't get to (for example the TV uses a LAN IP and you'd rather use your HTTPS name), set `SB_PUBLIC_URL`. It's in the [settings reference](/docs/settings-reference/).

## Captions and previews

Captions follow your TV's own caption setting. Press `*` while something plays to turn them on or pick a language, or set it once for everything under Settings → Accessibility → Captions mode (On, Off, On replay, or On mute). Every subtitle SignalBox finds for the file is in the list. The [video playback guide](/docs/video-playback/) explains where they come from.

Fast-forward and rewind show little pictures of where you are. They're made on your server the first time something plays, so the first play of a new movie may not have them yet.

## Downloads on the TV

If you're an admin and the TV is linked to you (not a Shared TV), the menu on the left has a **Downloads** item. It shows what's downloading right now across all your download clients, how fast, how long until it's done and how much space is left, then anything being unpacked or imported. It updates every few seconds.

Press the **Play/Pause** button on the remote to pause or resume everything, or use the **Pause all** button at the top.

Shared TVs never show it, even when you pick your own profile. Anyone in the room can pick any profile on a Shared TV, so I kept it off those.

## Unlinking a TV

Every linked TV is listed in **Settings → TVs**. Remove one there and it'll ask to be linked again next time it opens.
