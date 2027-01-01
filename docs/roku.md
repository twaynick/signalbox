# Roku app

The Roku app has your Watchlist, your library and a player, along with pages for Search, Music, Books and Photos. Home shows what you're in the middle of watching and what was just added. If the TV can play a file as it is, it gets that file. Otherwise your server converts it while you watch.

## Get the app

SignalBox is in Roku's Streaming Store. Press **Home** on the remote, go to **Streaming Store** (or search for "SignalBox"), pick it and choose **Add app**. You'll find it at the end of your home screen. Roku keeps it up to date for you.

## Sign in

When you open the app for the first time, it looks for SignalBox on your home network, which takes up to about 20 seconds. Pick **Use** when it finds your server. If you run more than one, they're all listed.

It only checks port 1111, on the same network as the TV (the usual `192.168.1.x` kind of thing). If you use Docker, publishing port 1111 on the host is enough. If your server is on another port, subnet or VLAN, or you only reach it through a reverse proxy, the TV won't find it. Pick **Enter the address** and type what you'd use in a browser, like `192.168.1.130:1111`.

Then the TV asks how you want to sign in, the same way most streaming apps do: **Sign in on this TV** or **Use my phone**.

### Sign in on this TV

Roku first asks whether to share your Roku account's email with SignalBox. Roku makes every app with a sign-in show that screen, and SignalBox doesn't use the answer, so Continue and Cancel both just move you on. Then enter your SignalBox username and password with the remote. You can say them if your remote has a mic. The password is hidden as you type. If you use [two-factor sign-in](/docs/two-factor/), it asks for your 6-digit code next, and then you're on Home. Five wrong passwords lock that name out for 15 minutes, just like on the web.

A TV you sign in to this way is always your own, not a Shared TV. Your server needs SignalBox 0.31 or newer. If the TV says your server is older than the app, update the server, or use your phone.

### Use my phone

Typing a password with a remote is slow, so you can do it on your phone. Pick **Use my phone** and the TV shows a QR code and a short code. Scan the QR code with your phone and confirm. You can also type the short code into **Settings → TVs** in SignalBox, or at `http://<your-server>:1111/link`. This is also the way to set up a Shared TV, since an admin can pick that while confirming. Back takes you to the question again.

> If the QR code opens an address your phone can't reach, set `SB_PUBLIC_URL` to one it can. This happens when the TV uses a LAN IP but you'd rather use your HTTPS name. It's in the [settings reference](/docs/settings-reference/).

### Shared TVs

A TV belongs to whoever links it, and opens in their profile. An admin can make any TV a **Shared TV**. It then asks "Who's watching?" when it starts, and everyone has their own list and their own place in what they're watching. To switch to someone else, open the side menu, go down past Settings to your picture and name at the bottom and press OK.

**Add profile**, after everyone on "Who's watching?", makes a profile for someone new. Type their name and choose what they can watch, and it opens as them. If every admin has a PIN on their profile, the TV asks for an admin's PIN first. Someone added this way has no password, so their profile only works on Shared TVs. To let them sign in on the web or on a TV of their own, an admin can press **Set a password** next to their name under **Settings → People**.

An admin can change the order of the profiles in the web app, in the **Who's watching** box under **Settings → People**. Drag people up or down, or use the arrows. All your Shared TVs show the same order.

The first time each person uses a TV, it asks them to pick a profile picture, a color and how they like subtitles. Press Back to skip that. The picture appears on "Who's watching?" and next to their requests. It moves for a moment when you highlight it. If you'd rather not have a picture, the first choice is the first letter of your name, and the colors below change what's behind it. You can change it later under **Settings → Picture** on the TV or **Account** on the web. On your own TV, you can also change your name under **Settings → Name**.

## Getting around

Press Left at the edge of Home, or any page you opened from the menu, to bring up the side menu. Pick another page and you go straight there. Back takes you Home.

You can choose what's on Home under **Settings → Home rows**. Hide the rows you don't use and move the others up or down. Everyone has their own, so on a Shared TV the rows change with the profile, and you see the same ones on any other TV you use. You can also do it on the web, under **Account → Home on your TV**.

Search looks through your movies and shows. If you've connected Navidrome, you can type an artist to get their page and their albums, and with Audiobookshelf it finds your audiobooks too.

The **Library** has tabs for **Categories** (comedy, Christmas, horror and so on, see [Categories](/docs/categories/)), **Collections** (movies from the same series) and **Playlists** (the ones you've made). In a playlist, press **OK** on a title to play from there, or the star button to move it or take it out. [Collections and playlists](/docs/collections-and-playlists/) has more.

To watch something at the same time as a friend, press **Watch together** on its page. If someone asks you, it's the first row on Home. [Watch together](/docs/watch-together/) explains how it works, and what a Roku can't do.

## Captions and previews

Every movie and show page has a **Subtitles** button that says whether there are any. For a show, it goes by the first episode you have. Press it to pick a language, turn subtitles off, or leave it to your TV's own caption setting. The TV remembers what you pick. While something's playing, press **Down** to change them.

Some Blu-ray and DVD rips only have picture subtitles. The app shows those too, but they aren't in the `*` menu, only on the movie or show page and under **Down**. The [video playback guide](/docs/video-playback/) explains where subtitles come from.

You see small pictures of where you are when you fast-forward or rewind. Your server makes them the first time something plays, or [ahead of time for the whole library](/docs/video-playback/#fast-forward-previews-on-the-tv) if you turn that on.

## Settings while something plays

Press **Down** during a movie or episode to change the quality, the audio track, the subtitles (also their timing and size) or the sleep timer. You can also pause and choose **Settings** on the pause screen. The quality you pick stays on this TV, and it's under **Settings → Video quality** too. The [video playback guide](/docs/video-playback/#changing-the-quality-audio-and-subtitles-while-you-watch) explains what each one does.

## Sleep timer

Press **Down** while something plays and choose **Sleep timer** to make it stop after a while, or after the episode you're on. To set it before you start something, go to **Settings → Sleep timer**. The [video playback guide](/docs/video-playback/#sleep-timer) says what happens when the time is up.

## Trailers

If there's a trailer, the movie or show page has a **Trailer** button. You can also watch trailers from Search before you add something.

Roku can't play YouTube itself, so for a YouTube trailer your server downloads a copy first. That takes a few seconds the first time. If YouTube won't let it, the TV shows a QR code so you can watch on your phone. If you use [Trailarr](/docs/services/trailarr/), pressing the button on something without a trailer asks Trailarr to get one, which can take a minute. The [video playback guide](/docs/video-playback/) has the details.

After a few seconds on a movie's page, the trailer plays behind it once, with sound. Home does the same when you stay on a poster, if the trailer is already on your server. You can turn this off under **Settings → Playback → Trailer previews**.

## Theme music

When you open a show, its theme plays quietly, once, if [your server has one](/docs/video-playback/#theme-music). If you have music or a book on, even paused, the theme stays off. To turn it off for good, go to **Settings → Playback → Theme music**.

## Your color

Under **Settings** on the TV, pick cyan, amber, green, violet or pink. The color goes with you, not with the TV, so the web app and any other TVs you use change too. On the web, it's under **Account → Theme**.

## Music, books and photos

**Music** is in the menu if you've connected [Navidrome](/docs/services/navidrome/). You get rows of albums: recently added, played lately, played most, and all of them, plus a row of artists (the first 200, A to Z; search finds the rest). Open an album and press **Play** or **Shuffle**, or pick a song. **Go to artist** opens the artist's page, which has all their albums and can play or shuffle everything of theirs. The music carries on while you look around the app, with a small card in the top right corner showing what's on. To get to the card, press Up from the top of a page or Right from the end of a row. **OK** opens the album, and Back returns you to the page. **Play/Pause** works from any page, and **>>** and **<<** skip. Starting a movie or a show stops the music.

**Books** is there if you've connected [Audiobookshelf](/docs/services/audiobookshelf/). It lists the audiobooks you're in the middle of, then the newest, then all of them from A to Z. **Resume** picks up where you stopped, whether that was on the TV or on the web. A book keeps playing while you look around too, and the card in the corner takes you back to it.

**Photos** shows the [photo folders](/docs/photos/) you've added, as a timeline with the newest first and as albums. Open a photo to fill the screen, press left and right to move between them, and **OK** to see when it was taken. **Play/Pause** starts a slideshow, either there or on a photo in the grid. If you start an album first, the slideshow has music.

You can also have your [Immich](/docs/services/immich/) library on the TVs you choose. Turn it on under **Settings → TVs** on the web. Photos then has tabs for your timeline, favorites, albums and people, and your photo folders move to a **Folders** tab.

## Watched and unwatched

On a movie, use **Mark watched** or **Mark unwatched**. On a show, **Watched…** marks the next episode, a season or the whole show. Once you've seen all of a show, **Watch again** starts it from the first episode.

In a season, press **OK** on an episode to open its page, which has the full description, the guest stars and the rest of the season. **Play** on the remote starts the episode without opening the page. To mark just one episode, press `*` on it, or use **Mark watched** on its page.

## Your year

**Settings → Your year** shows how many hours you watched this year, with your top shows and movies. Up from the posters are buttons for other years. It's always about the profile you're using. [What's counted](/docs/people-and-requests/#year-in-review) is in the guide for people.

## Downloads on the TV

If you're an admin and the TV is linked to you, the menu has **Downloads**. It shows everything your download clients are getting right now, with the speed, time left and free space, then anything being unpacked or imported. It updates every few seconds.

**Play/Pause** on the remote pauses or resumes everything, and so does the **Pause all** button at the top. Press **OK** on a download to pause just that one, move it to the top or remove it. If Radarr or Sonarr asked for it, you can also choose **Remove and find another**.

Shared TVs never have this page, even when you're using your own profile, because anyone in the room can pick any profile.

## Finding releases from the TV

**Find releases** lets an admin pick a specific release by hand, like the one in the ⋯ menu on the web. It's next to the play button on a movie or show, or you can press `*` on that page. From your **Watchlist**, highlight a title and press `*`. (On Android TV, Fire TV and the other TV apps, use the menu key if the remote has one.)

SignalBox asks your indexers through Radarr or Sonarr, which usually takes 10 to 90 seconds. Each result shows its size, quality, indexer and age. Season packs also show the size per episode, so you can compare them with single episodes: a 14 GB pack of ten episodes says 1.4 GB an episode.

For a show, it starts with the season that's missing the most, and with season packs if there are any. The buttons at the top let you change season, search for one episode, switch between season packs, single episodes and everything, sort by size or age, or stick to one quality. If Radarr or Sonarr turned a release down, it's in amber with the reason.

Press **OK** on a release and confirm to grab it. Radarr or Sonarr sends it to your download client, and it's under Downloads a moment later.

You can use this for titles you don't have yet. In **Search**, pick **Add and pick a release**, and SignalBox adds the title to Radarr or Sonarr without starting their own search, then opens Find releases. It does the same for something that's only on your Plex watchlist. Titles in your library that haven't downloaded yet have Find releases in Search too.

### If you don't see it

If you press `*` and get a message, it says what's wrong. Members never get Find releases. The TV's **Settings** page shows the version of the app and of the server, in case one of them is out of date.

On a Shared TV, it's only on the profile of an admin who has a PIN (**Account → Profile PIN**), since anyone can open a profile without one. If you don't mind that, turn on **Allow on Shared TVs without a PIN** under **Settings → TVs** on the web.

## Renaming or unlinking a TV

All your linked TVs are in **Settings → TVs**. Press **Rename** to call one something like "Living room" instead of the name Roku gave it. You can rename your own TVs, and admins can rename any of them. The TV shows the new name in its Settings the next time it opens.

If you remove a TV there, it asks to be linked again the next time someone opens the app.
