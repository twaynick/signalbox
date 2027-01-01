# Video playback

SignalBox can play the movies and shows in Radarr and Sonarr straight from your disks, in any browser and in the TV apps. Everyone has their own place in what they're watching, under **Continue watching**.

Setting it up takes two steps. SignalBox needs to be able to read the files, and it needs to know where they are.

## Step 1: give SignalBox your media folders

Add your media folder to `docker-compose.yml`. SignalBox only needs to read it, so leave the `:ro` on:

```yaml
    volumes:
      - signalbox-config:/config
      - /mnt/media:/media:ro
```

Then run `docker compose up -d`. If you gave the Proxmox script your media folder, it already did all of this.

SignalBox runs as its own user (`10001`), so everyone on the machine needs permission to read the files. The usual `755` on folders and `644` on files is fine.

## Step 2: tell it where things are

Radarr and Sonarr tell SignalBox where each file is, but they use their own paths, like `/data/movies/Dune (2021)/Dune.mkv`. SignalBox probably has that folder under a different path, so you have to say which one matches which. You do that in **Settings → Video playback**.

For example, if Radarr and Sonarr use `/data` and you mounted the same disk at `/media`:

- `/data/movies` → `/media/movies`
- `/data/tv` → `/media/tv`

Press **Save and check**. SignalBox tries to open a real file from your library, so you know right away whether it worked. If it can't open the file, check the permissions from step 1 first.

## Converting

Browsers can play H.264, VP9 and AV1 video with AAC, MP3, Opus or FLAC audio. SignalBox sends those files as they are and converts everything else while it plays.

Sometimes only the audio needs converting: DTS, TrueHD, or Dolby Digital in Chrome and Firefox. That's easy work, and any CPU can do several at once. Converting the picture is a lot harder. That happens with XviD, 10-bit H.264, and HEVC in browsers that can't play it. Without a graphics chip, one 1080p stream takes about one CPU core.

iPhones and iPads get MKVs and converted video as an HLS stream. It starts at 720p and goes up if the connection is fast enough. You can also pick the quality yourself in the player on a phone.

## Changing the quality, audio and subtitles while you watch

In the web player, the lists for these are next to the volume. On a TV, press **Down** while the video plays. On a Roku you can also pause and choose **Settings** on the pause screen.

- **Quality** goes from Original down to 480p. Anything below Original means your server has to convert the video, so without a graphics chip it keeps the CPU busy. It helps when the Wi-Fi at the TV is weak or you're away from home. The TV or browser remembers what you pick, so set it back to Original when you don't need it any more. On a TV it's also under **Settings**.
- **Audio** lists the tracks in the file. On the Roku, the TV switches tracks itself if it can. Otherwise your server converts the video with the track you want. The next episode starts in the same language, until you leave the player.
- **Subtitles** has every track, and [timing and size](/docs/video-playback/#timing-and-size) once they're on.

If your server is already converting as many videos as you allow, a TV plays the original instead of the lower quality, as long as it can play that file.

## Using your graphics chip (Intel Quick Sync, AMD)

If your server has an Intel or AMD graphics chip, it can take over most of the converting. SignalBox uses it through VA-API.

In an unprivileged Proxmox LXC, you have to pass the chip through first. On the Proxmox host:

1. Run `ls -l /dev/dri` and check that `renderD128` is in the list. If it isn't, the host doesn't see the chip.
2. Find the number of the `render` group inside the LXC with `pct exec <CTID> -- getent group render | cut -d: -f3`. You'll get something like `993`.
3. In the Proxmox web page, go to **CT → Resources → Add → Device Passthrough**. The path is `/dev/dri/renderD128`, and "GID in CT" is the number you just found. Or run `pct set <CTID> -dev0 /dev/dri/renderD128,gid=<number>`.
4. Restart the LXC.

Then add the device and the same group number to `docker-compose.yml`:

```yaml
    devices:
      - /dev/dri/renderD128:/dev/dri/renderD128
    group_add:
      - "993"
```

Run `docker compose up -d`. In **Settings → Video playback → Converting**, choose **Intel / AMD graphics (VA-API)** and press **Test this method**. If the test fails, SignalBox keeps using the CPU, so it's safe to try.

> NVIDIA cards need the NVIDIA Container Toolkit and an ffmpeg built with NVENC. The settings page tells you whether the ffmpeg in the image has it.

## Subtitles

The player's Subtitles menu lists the subtitles inside the file and any subtitle files next to it. The ones inside can be text (SRT, ASS/SSA, MP4 text or WebVTT) or pictures (PGS from Blu-ray rips, VobSub from DVDs). Picture ones say "Picture" in the menu.

A file next to the video needs the same name, like `Movie (2024).en.srt` or `Movie (2024).en.forced.srt`. Bazarr names them that way, so you don't have to do anything with the ones it gets.

The language comes from the tags in the file, or from the `.en` in the name. You'll also see `.forced`, `.sdh`, `.cc` and `.hi` in the label. The web player remembers the last language you picked on that device.

### Picture subtitles

Blu-rays and DVDs store subtitles as small pictures, not text. SignalBox takes them out of the file and puts them on top of the video. They look like they did on the disc, and it takes hardly any CPU, because the video itself doesn't have to be converted.

SignalBox has to read through the file to find them the first time. It starts from where you're watching, so they usually show up within seconds. A big Blu-ray rip or a slow disk can take longer, and so can skipping far ahead. After that, SignalBox keeps them, and they load right away.

They work in the web player, the Roku app and the other TV apps. If a language also has text subtitles, the TV apps use those. Chromecast and videos saved on your phone only show text subtitles, so have Bazarr get a text version for those. AirPlay doesn't show any subtitles from SignalBox. The DVB subtitles in recordings of European TV aren't supported yet.

### Timing and size

If the subtitles are early or late, press **Aa** next to the Subtitles menu in the web player and move them by a tenth or half a second at a time. On a keyboard, **G** makes them earlier and **H** makes them later. The player remembers this for that title on that device.

You can change the size there too, from 60% to 200%. That applies to everything you watch on the device. Both settings work for text and picture subtitles.

On a TV, press **Down** while the video plays. **Subtitle timing** moves them in half seconds, up to 12 seconds either way, and **Subtitle size** has Small, Normal and Large. On a Roku, Normal follows the TV's own caption settings, and changing the timing of text subtitles makes the video load again for a moment.

### Where they're kept

SignalBox keeps subtitles from inside your files in `cache/subs` in the config folder, up to 600 MB. Picture subtitles take around 5 to 30 MB a movie. It reads the files next to your videos fresh each time, so if Bazarr fixes one, you get the new version right away.

## Fast-forward previews on the TV

When you fast-forward or rewind on a Roku, you see small pictures of where you are, one for every 10 seconds of video. SignalBox makes them from the file's keyframes. It usually takes less than a minute for an episode and a few minutes for a movie. A few files need more work, and those can take much longer.

It normally does that the first time something plays, so there aren't any pictures that time. If you go back and press play again once they're made, they're there. The next episode's are made while you watch this one. To have them ready for everything, turn on **Settings → Video playback → Make fast-forward previews ahead of time**, which is off by default. SignalBox goes through your library in the background, newest first, and you can see how far it has gotten in the same place.

It does one file at a time with the lowest CPU priority, and waits while someone is watching something that's being converted. If you play something that doesn't have previews yet, that one goes first. A file ffmpeg can't read all the way through is skipped until the file changes. The first pass starts a few minutes after SignalBox does, and it looks for new files every six hours.

The previews are in `cache/bif` in the config folder. They take around 5 to 10 MB per movie, and the folder can use 2 GB unless you pick another size in **Settings → Video playback → Space for fast-forward previews**. When it's nearly full, SignalBox stops making them ahead of time and keeps what's there. The rest are made when you play something, and the ones nobody has used for longest are deleted to make room. If you have a big library and want previews for all of it, pick a bigger size, but check that the disk SignalBox is on has room for it. If you pick a smaller one, the extra ones are deleted right away. SignalBox also stops making them ahead of time when that disk has less than 1 GB free.

## Skip intro, Skip credits and Up next

You get a **Skip intro** button during an episode's theme song. When the credits start, an **Up next** card counts down and then plays the next episode. Movies, and the last episode you have of a show, have a **Skip credits** button instead. This is the same on the web and in all the TV apps. On a TV, press OK while the button is on screen.

SignalBox works out where intros and credits are. If the file has chapters with names like Intro, Opening, Credits or Ending, it uses those. Otherwise it listens to the start of each episode in a season and looks for music they have in common, and does the same with closing music at the end. It also looks for the last stretch that's mostly black with small white text, and for movies that's the only way. If it finds nothing, Up next comes 20 seconds before the end.

It checks each file once, in the background, when nothing is being converted for anyone. It starts with the newest shows and does movies after that. When you play something, that show moves to the front, so it's often done before the credits of the one you're watching, and the player picks that up while it plays. You can see its progress or turn it off under **Settings → Video playback → Find intros and credits**.

Everyone can set these for themselves, under **Account → Playback** on the web or **Settings → Playback** on a TV:

- **Intros** and **Credits** can show a Skip button, skip by themselves, or not skip.
- **Play the next episode by itself** is on by default. If you turn it off, Up next waits until you press Play now.
- **Ask "Are you still watching?"** pauses before the next episode after 3 in a row, or after 2, 4, 5 or 8, or never. It only counts episodes that played one after another without anyone pressing a button.

## Sleep timer

If you tend to fall asleep with something on, you can have it stop by itself after 15, 30, 45, 60 or 90 minutes, or after the episode or movie you're watching. On the web, press the moon button in the player. On a TV, press **Down** on the remote while the video plays and choose **Sleep timer**. On a Roku, you can also set the minutes before you start something, under **Settings → Sleep timer**.

The minutes keep counting when the next episode starts. You get a message a minute before the end, and you can add 15 more minutes from there. In a browser, the sound also fades out over the last few seconds, but iPhones and iPads don't allow that. Then the video pauses and stays where it is, so you can go on from the same spot the next day. If the time runs out while you have the video paused yourself, the timer just turns off.

With **After this episode**, the credits play to the end and the Up next card doesn't come. If you leave the player before that, it's off again.

When you're [watching together](/docs/watch-together/), the timer is only yours. It takes you out when the time is up, and the others keep watching. Videos you've downloaded for offline don't have a sleep timer yet.

## Downloads for watching offline

You can save movies and episodes on a phone, tablet or computer and watch them on a plane, or anywhere else without a connection. Press **Download** on a movie, the small download button next to an episode, or **Download season**, which gets the episodes you haven't watched. They're all under **Offline** in the menu, with how much space they take. If you open SignalBox without a connection, it goes straight to that page.

You need to have SignalBox open over **https**. On a plain `http://192.168.x.x:1111` address, the Download buttons aren't there. On an iPhone, add SignalBox to your Home Screen (Share → Add to Home Screen) so it gets more room for downloads.

You can pick Best (1080p), Good (720p) or Small (480p). An hour of video is about 1.8 GB at 720p and half that at 480p, but the sizes you see are estimates.

**If you leave SignalBox while something downloads:**

- **On an iPhone or iPad,** the download stops, because Apple doesn't let web apps download in the background. It goes on from where it was when you open SignalBox again. Computers do the same if you close the page.
- **On Android with Chrome,** it goes on by itself once it's saving to your phone, even with SignalBox closed. You see it in your notifications, and you can stop it from there. While your server is still converting the video, keep SignalBox open, because the saving can only start from there.

A lost connection isn't a problem either. The download waits and goes on by itself. Your server keeps converting while you're away.

If you've turned on [notifications](/docs/notifications/) on a device, you can close SignalBox while your server converts. The device gets a notification when the video is ready to save, and saving starts when you open SignalBox.

If it says **Waiting its turn on the server**, your server is converting something else first, maybe for another phone. Pressing **Stop** on a download also stops the conversion, unless someone else is waiting for the same one.

A download that can't be finished stays in the list with the reason. Press **Try again** once you've fixed it, and it goes on from what's already on your device.

**Delete after watching** on the Offline page keeps downloads from filling up your phone. It's off until you turn it on, and it only counts for that device. When you've watched a download to the end there, it's deleted from the device once you close the player. For most videos that means the last few minutes, or the credits if SignalBox knows where they start. The video on your server stays.

If your phone can't play the file as it is (MKV, HEVC, Dolby audio and so on), your server converts it to an MP4 first, one file at a time. It keeps that copy, so the next download of it starts right away, even on another phone. These copies can take up to 20 GB on the server, and `SB_OFFLINE_CACHE_MB` changes that. On a smaller disk they take less, because SignalBox always leaves 2 GB free there. It deletes the oldest copies to make room, and if that isn't enough, the download tells you the disk is full. You can see how much is left in **Settings → Cached files**.

The **Offline** page shows how each download is going. While your server converts the file, you see how fast that goes and how much time is left. `2.0× speed` means an hour of video takes half an hour. While the file saves to your device, you see the download speed, how much of it is there, and the time left.

If the file has subtitles, they're saved with it, and you turn them on in the phone's own player. Kids' limits still apply, so nobody can download something they aren't allowed to watch.

SignalBox keeps your place while you're offline. When your phone has a connection again, it sends that place to your server the next time SignalBox is on the screen, and you can pick up from there on your TV. You don't have to close and reopen it. If you've watched further on another screen in the meantime, the newest place counts, and your downloads go on from there too. A phone only finds out about other screens while it's connected, so open SignalBox once before you leave.

## Casting to a TV

You can start something on your phone or laptop and send it to a TV.

**Chromecast and Google TV** work from Chrome on Android, Windows, Mac or Linux. Press the cast button in the player and pick your TV. The player then becomes a remote with play/pause, skipping and subtitles. When an episode ends, the next one plays on the TV. **Stop casting** brings the video back to your screen at the same spot.

The cast button only shows up if you opened SignalBox over https, for example through a reverse proxy like Nginx Proxy Manager, Caddy or Traefik. That's Google's rule, and there's no way around it on a plain `http://192.168.x.x:1111` address.

**AirPlay** works from Safari on an iPhone, iPad or Mac, with or without https. Press the AirPlay button in the player, or use AirPlay from full screen like you would with any video. It sends the video and sound, but not subtitles.

**Roku** works from any browser, as long as the TV has the SignalBox app. Press the TV button in the player to see your own TVs and any shared ones. The Roku opens SignalBox and plays from where you were. A shared TV uses whichever profile is open on it. If the Roku refuses, go to **Settings → System → Advanced system settings → Control by mobile apps → Network access** on the Roku and pick **Default**.

The TV gets the video from SignalBox directly, not from your phone, so it has to be able to reach the address your phone is using. SignalBox gives it a key that only works for that one video, for 12 hours. If a Chromecast can't play the file, your server converts it, the way it does for an iPhone.

## Trailers and extras

If you keep trailers, featurettes or deleted scenes with your movies and shows, they show up in a **Trailers and extras** row on the movie or show page. If one is a trailer, there's a **Trailer** button next to Play. They play on the web and in all the TV apps, and don't end up in Continue watching. If a profile isn't allowed to see a movie or show, it can't see the extras either.

SignalBox uses the same names Plex and Jellyfin do, so one set of folders works for all three:

```
Movies/Paddington in Peru (2024)/
  Paddington in Peru (2024).mkv
  Trailers/Official Trailer.mkv
  Featurettes/Making the Movie.mkv
  Paddington in Peru (2024)-deleted.mkv
```

The folders can be called Trailers, Featurettes, Behind The Scenes, Deleted Scenes, Interviews, Scenes, Shorts, Extras or Other. You can also put a file next to the movie and end its name with `-trailer`, `-featurette`, `-behindthescenes`, `-deleted`, `-interview`, `-scene`, `-short` or `-other`. For shows, use the show's folder or a season folder (`Season 01/Featurettes/`). SignalBox ignores files called "sample".

### Trailers from YouTube

If you don't have a trailer on disk, the **Trailer** button plays one from YouTube, using YouTube's privacy-enhanced player. SignalBox gets movie trailers from Radarr, and an admin can pick another one with **Choose the trailer** in the ⋯ menu on the movie's page. Show trailers are the ones TMDB lists, which SignalBox gets through Seerr. If you don't use Seerr, you can add a free TMDB key under **Settings → Video playback → Trailers**. To get one, make an account at themoviedb.org and copy the key from its Settings → API page.

If TMDB has no trailer for a show, your server searches YouTube with yt-dlp. It only takes a video that has the show's full name and comes from the network's own channel, so some shows don't get a trailer at all. An admin can pick one with **Choose the trailer** in the ⋯ menu on the show's page. Turning off **Play YouTube trailers on Roku TVs** also turns off this search.

There's also a **Trailer** button in search results, on your Watchlist and on Requests, so you can watch it before you add or approve something. On a TV, it's on the title's page.

### Previews behind the page

If you stay on a movie's page for a few seconds, its trailer starts playing behind the artwork, like it does in Plex and Netflix. On the web and the TV page it's muted, because browsers don't allow sound until you press something. A Roku plays it once with sound, and also does this on Home when a poster is highlighted.

Trailers don't start by themselves on show, season and episode pages. Press **Trailer** on the show's page if you want to see it.

SignalBox uses a trailer file next to the movie if there is one, and YouTube if there isn't. With [Trailarr](/docs/services/trailarr/) connected, a Roku asks it for a trailer when a movie doesn't have one, and the preview starts once it's there.

You can turn previews off under **Settings → Account → Playback** on the web, or **Settings → Playback** on a TV. Devices set to reduce motion don't show them.

### On a Roku

The easiest way to have trailers on every TV is [Trailarr](/docs/services/trailarr/). It downloads one for everything in Radarr and Sonarr and saves it next to the movie or show, so it starts right away. If something doesn't have one yet, a Roku asks Trailarr for it when you press **Trailer**.

You may not use Trailarr, and it can't help with things that aren't in Radarr or Sonarr, like search results and requests. Those trailers have to come from YouTube, which a Roku can't play. So your server downloads the trailer with [yt-dlp](https://github.com/yt-dlp/yt-dlp) the first time someone presses **Trailer**, and the Roku plays the copy. It takes a few seconds that first time. If you have previews on and don't use Trailarr, your server starts downloading as soon as a movie's page opens.

SignalBox gets yt-dlp from its GitHub page the first time it needs it, and keeps it in your config folder under `bin/`. It also keeps it updated, because YouTube changes often and old versions stop working. You don't have to install anything else, since yt-dlp uses SignalBox's own Node.js to solve the puzzles YouTube sets for every download. The trailers go in `cache/trailers`, up to 2 GB, and the oldest are deleted first. `SB_TRAILER_CACHE_MB` changes that limit.

> Downloading from YouTube like this is against YouTube's terms. If you'd rather not do it, turn off **Play YouTube trailers on Roku TVs** under **Settings → Video playback → Trailers**, or set `SB_YTDLP=off`. The Roku then shows a QR code so you can watch on your phone. `SB_YTDLP` can also be the path to your own copy of yt-dlp.

### If a YouTube trailer won't play on a Roku

When YouTube won't let your server have a trailer, the TV shows a QR code to watch it on your phone. To find out why, open **Settings → Video playback → Trailers**. It shows the last trailer that worked and the last one that failed, with yt-dlp's own message. **Test YouTube fetching** tries a download and deletes it afterwards. You'll find the same message in `docker logs signalbox`.

If YouTube asks the server to "confirm you're not a bot", you can give it cookies from a browser where you're signed in to YouTube:

1. Export the cookies in the Netscape `cookies.txt` format. Browser extensions called "Get cookies.txt" do this.
2. Name the file `youtube-cookies.txt` and put it in SignalBox's config folder. SignalBox uses it from the next trailer on.

Use an account you wouldn't mind losing, because YouTube can block accounts used this way.

## Theme music

When you open a show's page, its theme plays quietly, once. It goes on while you look through the seasons and episodes, and stops when you play something or leave the show. If you already have music or an audiobook on, that keeps playing and the theme stays off.

It works on computers and in all the TV apps. Phones and tablets stay quiet, because a theme would stop whatever else you're listening to on them.

SignalBox looks for a theme in these places and uses the first one it finds:

1. An audio file in the show's folder called `theme`, like `Severance/theme.mp3`, or any audio file in a folder called `theme-music` there. Plex and Jellyfin use the same names.
2. [Plex](/docs/services/plex/), if it's connected. Plex gets a theme for a lot of shows by itself.
3. [Jellyfin](/docs/services/jellyfin/) or [Emby](/docs/services/emby/), if they have one.

If none of them has it, the page is just quiet. Themes aren't downloaded from anywhere else, so for a show that's missing one, put your own `theme.mp3` in its folder.

Your server makes a quiet copy of each theme, at most 90 seconds long, so they're all about as loud. That needs a moment the first time someone opens the page. The copies take up to 500 MB, and `SB_THEME_CACHE_MB` changes that.

Everyone can turn it off for themselves under **Account → Playback** on the web, or **Settings → Playback → Theme music** on a TV.

## Audiobooks

Audiobooks come from [Audiobookshelf](/docs/services/audiobookshelf/). You can jump between chapters, change the speed, set a sleep timer, let the next book in a series start by itself, and keep listening while you look around SignalBox. Everyone's progress is saved separately, and a book you start on your phone picks up at the same spot on the TV. If the Audiobookshelf account is yours, your progress there and in SignalBox stay the same.
