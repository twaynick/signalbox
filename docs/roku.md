# Roku app

SignalBox has its own Roku app. You get a Home screen with Continue watching, your list and what was just added, plus My list, Search, the Library and a player. If the TV can play a file as it is, it gets the file as it is. If it can't, your SignalBox server converts it on the fly.

## Get the app

Find SignalBox in Roku's Streaming Store, the same way you'd add Netflix or anything else. Press **Home** on the remote, go to **Streaming Store** (or search for "SignalBox"), pick it and choose **Add app**. It shows up at the end of your home screen.

The app updates by itself like any other Roku app, so there's nothing to do when a new version comes out.

## Link the TV to your server

The first time you open the app it looks around your home network for SignalBox on its own. It takes up to about 20 seconds. If it finds your server, pick **Use** and you're on to the next step. If you run more than one, it lists each of them.

It only looks on port 1111, and only on the same network as the TV (the usual `192.168.1.x` kind of thing). So if SignalBox runs on another port, sits behind a different subnet or VLAN, or only answers through a reverse proxy, it won't turn up. That's fine: pick **Enter the address** and type the one you use in a browser, like `192.168.1.130:1111`. In Docker, publishing port 1111 on the host is enough for the TV to find it.

The TV then shows a short code and a QR code. Scan the QR code with your phone and confirm, or type the code into **Settings → TVs** in SignalBox. You can also go to `http://<your-server>:1111/link` and enter it there.

No phone nearby? Pick **Sign in on the TV** and type your SignalBox username and password with the remote (or say them, if your remote has a mic). The password is hidden as you type. A TV linked this way is always your own, not a Shared TV, and five wrong passwords lock that name out for 15 minutes, same as the sign-in page. This needs SignalBox 0.31 or newer on your server; if the TV says your server is older than the app, update the server and try again.

Whoever links the TV decides whose TV it is. If a member links it, it opens straight into their profile. An admin can turn any TV into a **Shared TV**, which shows "Who's watching?" when it starts, and everyone keeps their own place and their own list.

> If the QR code opens an address your phone can't get to (for example the TV uses a LAN IP and you'd rather use your HTTPS name), set `SB_PUBLIC_URL`. It's in the [settings reference](/docs/settings-reference/).

## Captions and previews

Every movie and show page has a **Subtitles** button. It tells you straight away whether there are any (for a show it looks at the first episode you have), and pressing it lets you pick a language, turn them off, or leave it to your TV's own caption setting. Whatever you pick sticks on that TV until you change it. You can still press `*` while something plays to switch on the fly. The [video playback guide](/docs/video-playback/) explains where subtitles come from.

Fast-forward and rewind show little pictures of where you are. Your server makes them for the whole library in the background, newest first, so most things have them before you ever press play.

## Your colour

In **Settings** on the TV you can pick a colour theme: cyan, amber, green, violet or pink. It's yours, not the TV's, so the web app switches to it too (and picking one on the web changes your TVs). You'll find the same choice on the web under **Account → Theme**.

## Downloads on the TV

If you're an admin and the TV is linked to you (not a Shared TV), the menu on the left has a **Downloads** item. It shows what's downloading right now across all your download clients, how fast, how long until it's done and how much space is left, then anything being unpacked or imported. It updates every few seconds.

Press the **Play/Pause** button on the remote to pause or resume everything, or use the **Pause all** button at the top.

Shared TVs never show it, even when you pick your own profile. Anyone in the room can pick any profile on a Shared TV, so I kept it off those.

## Renaming or unlinking a TV

Every linked TV is listed in **Settings → TVs**. Pick **Rename** to give it a better name than the one Roku reported, like "Living room". You can rename your own TVs, and admins can rename any of them. The TV shows the new name in its Settings the next time it opens.

Remove one there and it'll ask to be linked again next time it opens.
