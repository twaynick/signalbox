# Roku app

SignalBox has its own Roku app. You get a Home screen with Continue watching, your Watchlist and what was just added, plus pages for your Watchlist, Search, the Library, Music, Books, Photos and a player. Search looks through your movies and shows and, when Navidrome is connected, your music too: type an artist and you get their albums. With Audiobookshelf connected, it finds your audiobooks as well. If the TV can play a file as it is, it gets the file as it is. If it can't, your SignalBox server converts it on the fly.

## Get the app

Find SignalBox in Roku's Streaming Store, the same way you'd add Netflix or anything else. Press **Home** on the remote, go to **Streaming Store** (or search for "SignalBox"), pick it and choose **Add app**. It shows up at the end of your home screen.

The app updates by itself like any other Roku app, so there's nothing to do when a new version comes out.

## Link the TV to your server

The first time you open the app it looks around your home network for SignalBox on its own. It takes up to about 20 seconds. If it finds your server, pick **Use** and you're on to the next step. If you run more than one, it lists each of them.

It only looks on port 1111, and only on the same network as the TV (the usual `192.168.1.x` kind of thing). So if SignalBox runs on another port, sits behind a different subnet or VLAN, or only answers through a reverse proxy, it won't turn up. That's fine: pick **Enter the address** and type the one you use in a browser, like `192.168.1.130:1111`. In Docker, publishing port 1111 on the host is enough for the TV to find it.

The TV then shows a short code and a QR code. Scan the QR code with your phone and confirm, or type the code into **Settings → TVs** in SignalBox. You can also go to `http://<your-server>:1111/link` and enter it there.

No phone nearby? Pick **Sign in on the TV** and type your SignalBox username and password with the remote (or say them, if your remote has a mic). The password is hidden as you type. A TV linked this way is always your own, not a Shared TV, and five wrong passwords lock that name out for 15 minutes, same as the sign-in page. If you use [two-factor sign-in](/docs/two-factor/), it asks for your 6-digit code next. This needs SignalBox 0.31 or newer on your server; if the TV says your server is older than the app, update the server and try again.

Whoever links the TV decides whose TV it is. If a member links it, it opens straight into their profile. An admin can turn any TV into a **Shared TV**, which shows "Who's watching?" when it starts, and everyone keeps their own place and their own list. To switch later, open the side menu, go down past Settings to the name in the bottom corner and press OK.

The first time someone uses a TV, it asks them to pick a profile picture, then their color and how they like subtitles. The picture shows on "Who's watching?" and next to their requests. The first choice is just the first letter of their name, and the row of colors under the pictures changes the color behind them. Press Back to skip. To change it later, open **Settings → Picture** on the TV, or **Account** on the web. **Settings → Name** changes your name, on a TV that's your own.

> If the QR code opens an address your phone can't get to (for example the TV uses a LAN IP and you'd rather use your HTTPS name), set `SB_PUBLIC_URL`. It's in the [settings reference](/docs/settings-reference/).

## Captions and previews

Every movie and show page has a **Subtitles** button. It tells you straight away whether there are any (for a show it looks at the first episode you have), and pressing it lets you pick a language, turn them off, or leave it to your TV's own caption setting. Whatever you pick sticks on that TV until you change it. You can still press `*` while something plays to switch between text subtitles on the fly.

Some Blu-ray and DVD rips only have picture subtitles. The Roku app shows those too, but only the choice on the movie or show page turns them on or off, not the `*` menu. The [video playback guide](/docs/video-playback/) explains where subtitles come from.

Fast-forward and rewind show little pictures of where you are. Your server makes them for the whole library in the background, newest first, so most things have them before you ever press play.

## Trailers

When there's a trailer, the movie or show page has a **Trailer** button, and it plays right on the TV. If your server uses [Trailarr](/docs/services/trailarr/), a movie or show that doesn't have a trailer yet gets one the first time you press it (give it a minute). Trailers from YouTube take a few seconds the first time, while your server gets them (Roku can't play YouTube itself, so the server keeps a copy). If YouTube won't give one up, you get a QR code to watch it on your phone instead. You can watch trailers from Search too, before you add something. The [video playback guide](/docs/video-playback/) has the details.

After a few seconds on a movie or show page, its trailer plays behind it with sound, once through. The same happens on Home when a poster stays highlighted, for titles whose trailer is already on your server. Turn that off under **Settings → Playback → Trailer previews**.

## Your color

In **Settings** on the TV you can pick a color theme: cyan, amber, green, violet or pink. It's yours, not the TV's, so the web app switches to it too (and picking one on the web changes your TVs). You'll find the same choice on the web under **Account → Theme**.

## Music, books and photos

When you've connected [Navidrome](/docs/services/navidrome/), the menu on the left has **Music**: rows of albums (recently added, played lately, played most and all of them). Open an album and press **Play** or **Shuffle**, or pick a song. The music keeps playing while you look around the rest of the app, and a small card in the corner shows what's on. Press **Play/Pause** to pause it from anywhere, and **>>** or **<<** to skip. Starting a movie or a show stops the music.

When you've connected [Audiobookshelf](/docs/services/audiobookshelf/), **Books** has your audiobooks: the ones you're in the middle of, the newest, and all of them from A to Z. Open one and press **Resume** to carry on where you stopped, on the TV or on the web.

When you've added [photo folders](/docs/photos/), there's **Photos** too: a timeline of everything, newest first, and your albums. Open a photo to see it on the whole screen, use left and right to move, **OK** for when it was taken, and **Play/Pause** for a slideshow. Press **Play/Pause** on a photo in the grid to start the slideshow right there. Put on an album first and you get a slideshow with music.

If you use [Immich](/docs/services/immich/), you can turn your own library on for the TVs you choose, under **Settings → TVs** on the web. Photos then has tabs for your timeline, favorites, albums and people, and the photo folders get a **Folders** tab.

## Collections and playlists

The **Library** has tabs for **Collections** (movies from the same series, together) and **Playlists** (the ones you make yourself). Open a playlist and press **OK** on a title to play from there, or the star button to move it or take it out. There's more on [the collections and playlists page](/docs/collections-and-playlists/).

## Downloads on the TV

If you're an admin and the TV is linked to you (not a Shared TV), the menu on the left has a **Downloads** item. It shows what's downloading right now across all your download clients, how fast, how long until it's done and how much space is left, then anything being unpacked or imported. It updates every few seconds.

Press the **Play/Pause** button on the remote to pause or resume everything, or use the **Pause all** button at the top.

Press **OK** on a download to pause just that one, move it to the top or remove it. If Radarr or Sonarr asked for it, there's also **Remove and find another**.

Shared TVs never show it, even when you pick your own profile. Anyone in the room can pick any profile on a Shared TV, so I kept it off those.

## Finding releases from the TV

Admins on their own TV also get **Find releases**, the same hand-picked search as the ⋯ menu on the web. Open a movie or show and pick **Find releases** next to the play button. SignalBox asks your indexers through Radarr or Sonarr, which usually takes 10 to 90 seconds, then lists what came back with the size, quality, indexer and age of each one. Season packs also show their size per episode under the total, so a 14 GB pack of ten episodes reads as 1.4 GB an episode and is easy to compare with single episodes.

For a show it starts on the season that's missing the most, and on season packs when there are any. The buttons along the top change the season, search one episode instead of the whole season, switch between season packs, single episodes or everything, sort by size or age, and narrow it to one quality. Releases Radarr or Sonarr turned down are shown in amber with the reason. Press **OK** on a release and confirm to grab it. It goes to your download client through Radarr or Sonarr, just like a grab on the web, and shows up under Downloads a moment later.

On a movie or show page, **\*** opens it too. From your **Watchlist**, highlight a title and press **\*** on the remote to go straight to Find releases. If the title isn't in Radarr or Sonarr yet (say it's only on your Plex watchlist), it's added without searching first. On Android TV, Fire TV and the other TV apps, the remote's menu key does the same, if it has one.

You can also do it from **Search**. If a title isn't in your library yet, pick **Add and pick a release**. SignalBox adds it to Radarr or Sonarr without starting their own search, then opens Find releases for it straight away. A title that's already in your library but hasn't downloaded yet offers Find releases too.

If **\*** does nothing or shows a message instead, the message says why, and **Settings** on the TV shows both the app's and the server's version. Members never get it. On a Shared TV it shows only on an admin's profile that has a PIN (set one under **Account → Profile PIN**), because anyone in the room can pick a profile that has no PIN. If you're fine with that, turn on **Allow on Shared TVs without a PIN** under **Settings → TVs** on the web.

## Renaming or unlinking a TV

Every linked TV is listed in **Settings → TVs**. Pick **Rename** to give it a better name than the one Roku reported, like "Living room". You can rename your own TVs, and admins can rename any of them. The TV shows the new name in its Settings the next time it opens.

Remove one there and it'll ask to be linked again next time it opens.

## Watched and unwatched

In a season, press **OK** on an episode to open its page, with the full description, the guest stars and the rest of the season. To start it straight away, press **Play** on the remote instead.

On a movie, use **Mark watched** or **Mark unwatched**. On a show, **Watched…** marks the next episode, a season or the whole show. In a season, press **\*** on an episode to mark just that one, or use **Mark watched** on the episode's own page. Once you've seen a whole show, **Watch again** starts it from the first episode.
