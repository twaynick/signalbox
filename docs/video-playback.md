# Video playback

SignalBox can play your Radarr and Sonarr movies and shows right off your disks, in any browser and in the Roku app. Everyone keeps their own spot, and **Continue watching** takes them back to where they stopped.

## Step 1: give SignalBox your media folders

SignalBox reads the files directly, so it needs the folders mounted in. Read-only is all it needs. Add the folder to `docker-compose.yml`:

```yaml
    volumes:
      - signalbox-config:/config
      - /mnt/media:/media:ro
```

Then run `docker compose up -d`. If you used the Proxmox script, just answer its media folder question and it wires this up for you, through the LXC and into the container.

SignalBox runs as its own user (`10001`), so the files need to be readable by everyone. The usual `755` on folders and `644` on files is fine.

## Step 2: tell it where things are

Radarr and Sonarr tell SignalBox where each file is, but from their own point of view, something like `/data/movies/Dune (2021)/Dune.mkv`. SignalBox probably sees that same folder somewhere else. In **Settings → Video playback** you tell it how one maps to the other.

For example, if Radarr and Sonarr use `/data` and you mounted the same disk at `/media`:

- `/data/movies` → `/media/movies`
- `/data/tv` → `/media/tv`

Press **Save and check**. SignalBox picks a real file from your library and tries to open it, so you know straight away whether it works. If it can't open it, nine times out of ten it's the file permissions from step 1.

## Converting

Browsers can play H.264, VP9 and AV1 video with AAC, MP3, Opus or FLAC audio, so those files go out untouched. Anything else gets converted as it plays.

If only the audio needs converting (DTS, TrueHD, or Dolby Digital in Chrome and Firefox), that's cheap. Any CPU can handle a few of those at once.

If the picture needs converting too (XviD, 10-bit H.264, or HEVC in a browser that can't play it), that's much heavier. In software, one 1080p stream keeps about one CPU core busy.

iPhones and iPads get MKVs and converted video as an HLS stream, which they're happy with. It starts at 720p and steps up if the connection can keep up. On phones you can also pick the quality yourself in the player.

## Subtitles

SignalBox finds three kinds of subtitles and offers them all in the player's Subtitles menu:

- Text subtitles inside the file (SRT, ASS/SSA, MP4 text, WebVTT).
- Picture subtitles inside the file: PGS from Blu-ray rips and VobSub from DVDs. They say "Picture" in the menu.
- Subtitle files sitting next to the video with the same name, like `Movie (2024).en.srt` or `Movie (2024).en.forced.srt`. That's how Bazarr saves them, so anything Bazarr fetches just shows up.

The language comes from the file's tags or the `.en` part of the name. `.forced`, `.sdh`, `.cc` and `.hi` show up in the label too. The web player remembers the last language you picked on that device.

### Picture subtitles

Blu-rays and DVDs store subtitles as little pictures instead of text. SignalBox takes the pictures out of the file and lays them over the video, so nothing extra gets converted and the CPU has almost nothing to do. They look the way they did on the disc.

The first time, SignalBox has to read through the file to find them. It starts at the spot you're watching, so they usually show up within seconds, but on a big Blu-ray rip or a slow disk it can take longer, and longer again if you skip far ahead. After that they're kept, and come up straight away.

Where they show:

- **The web player, the Roku app and the other TV apps** all show them. If a language has a text track too, the TV apps use the text one.
- **A Chromecast and downloads on your phone** only show text subtitles. For those, have Bazarr grab a text version. (AirPlay doesn't show any subtitles from SignalBox.)
- Subtitles in recordings of European TV (DVB) aren't supported yet.

### Timing and size

If the subtitles are early or late, press **Aa** next to the Subtitles menu in the web player. You can move them by a tenth or half a second at a time, and the player remembers it for that title on that device. On a keyboard, **G** makes them earlier and **H** later.

Size is in the same place, from 60% to 200%, and stays the same for everything you watch on that device. Both work for text and picture subtitles.

### Where they're kept

Subtitles inside a file get converted once and kept in the config folder (`cache/subs`, 600 MB at most; picture ones take around 5 to 30 MB a movie). Files next to the video are read fresh each time, so a fix in Bazarr shows straight away.

## Fast-forward previews on the TV

When something plays on the Roku, SignalBox shows a strip of small pictures (one every 10 seconds) so you can see where you are while fast-forwarding or rewinding. They're made from the file's keyframes, which usually takes under a minute for a movie.

Normally they're made the first time something plays, so on that first watch fast-forward has no pictures for the first minute or so. If you'd rather have them ready for everything, turn on **Settings → Video playback → Make fast-forward previews ahead of time** (it's off unless you turn it on). SignalBox then works through your whole library in the background: newest first, one file at a time, at the lowest CPU priority, and it waits while anyone is watching something SignalBox converts (anything you actually press play on jumps the line). A file ffmpeg can't read is skipped on later passes until it changes. The first pass starts a few minutes after SignalBox starts and it checks again every six hours for new things. The same setting shows how far it's got.

They're kept in `cache/bif` in the config folder. That's around 5 to 10 MB per movie, capped at 2 GB. When the folder is nearly full, the pass ahead of time stops and keeps what it made, and the rest get made the first time each one plays (the least recently used are cleared to make room for those). If you have a big library and want previews for all of it ahead of time, raise the cap with `SB_BIF_CACHE_MB`.

## Skip intro, Skip credits and Up next

While an episode plays, a **Skip intro** button shows during the theme song. When the credits start, an **Up next** card shows the next episode with a short countdown, then plays it. Movies (and the last episode you have of a show) get a **Skip credits** button instead. This works the same on the web, the Roku app and the other TV apps. On a TV, press OK while the button shows.

SignalBox finds intros and credits on its own:

- **Chapters.** If a file has chapters called something like Intro, Opening, Credits or Ending, those are used.
- **The theme song.** Episodes of the same season share the same stretch of music near the start, so SignalBox listens to the first part of each episode and finds the part they have in common. The same goes for closing music at the end.
- **Credits on screen.** For movies, and episodes with no closing music in common, it looks for the last stretch that's mostly black with small white text.

It looks at each file once, in the background: newest shows first, then movies, and only while nothing is being converted for someone. Anything you press play on goes to the front of the line, so the next episode usually has its markers by the time you get to it. You can see how far it's got, or turn it off, under **Settings → Video playback → Find intros and credits**.

Everyone picks how they like it under **Account → Playback** on the web, or **Settings → Playback** on a TV:

- **Intros** and **Credits**: show a Skip button, skip by themselves, or don't skip.
- **Play the next episode by itself**: on by default. Turn it off and Up next waits for you to press Play now.
- **Ask "Are you still watching?"**: after 3 episodes in a row by default (2, 3, 4, 5 or 8, or never). Only episodes that played one after another without anyone pressing a button count. When it asks, the next episode waits until someone answers.

## Downloads for watching offline

Press **Download** on a movie, **Download season** on a season (it takes the episodes you haven't watched), or the small download button next to an episode. Pick a quality, and it's saved on that phone, tablet or computer for watching on a plane or anywhere without a connection. Everything you've downloaded is under **Offline** in the menu, with how much room it takes. With no connection at all, SignalBox opens straight to that page and plays from there.

- **Quality:** Best (1080p), Good (720p) or Small (480p). The sizes shown are estimates; 720p is about 1.8 GB per hour of video, 480p about half that.
- **Converting:** a file that a phone can't play as it is (MKV, HEVC, Dolby audio and so on) is converted to a plain MP4 on the server first, one at a time. The copy is kept on the server (up to 20 GB by default, set with `SB_OFFLINE_CACHE_MB`), so downloading it again, or to another phone, starts right away. MP4 files that already play on phones are sent as they are.
- **Subtitles** that the file has go along, and the phone's own player shows them.
- **Your place** is kept while you watch offline and sent to SignalBox the next time it's reachable, so Continue watching is right everywhere.
- **Keep the page open while it downloads.** Phones pause web pages that are in the background, and the download stops with them.
- Downloads need SignalBox open over **https**, like Chromecast. On a plain `http://192.168.x.x:1111` address the Download buttons don't show. On an iPhone, adding SignalBox to the Home Screen (Share → Add to Home Screen) gives it the most room for downloads.
- Kids' limits apply: a profile can only download what it can watch.

## Casting to a TV

You can send whatever's playing on your phone or laptop to a TV, and use the phone as the remote.

- **Chromecast and Google TV:** in Chrome (on Android, Windows, Mac or Linux), press the cast button in the player and pick your TV. The player turns into a remote with play/pause, skipping, subtitles and **Stop casting**, which picks up on your screen where the TV was. When an episode ends on the TV, the next one plays there too.
- **AirPlay (Apple TV and AirPlay TVs):** in Safari on an iPhone, iPad or Mac, press the AirPlay button in the player, or use AirPlay from full screen like any video.
- **Roku:** any Roku with the SignalBox app shows up under the TV button in the player, in any browser. Pick it and the Roku opens SignalBox and plays the movie or episode from where you were. Your own TVs and shared TVs are listed. On a shared TV it plays on whichever profile is open. If the Roku says no, go to **Settings → System → Advanced system settings → Control by mobile apps → Network access** on the Roku and pick **Default**.

Two things to know:

- **Chromecast needs an https address.** Google only lets websites cast from a secure page, so the cast button only shows when you open SignalBox through https (for example through a reverse proxy like Nginx Proxy Manager, Caddy or Traefik). On a plain `http://192.168.x.x:1111` address it won't appear. AirPlay works either way.
- The TV fetches the video from SignalBox itself, so it has to be able to reach the same address your phone uses. SignalBox gives it a key that opens just that one video for 12 hours.

Files a Chromecast can't play as they are (MKV, HEVC, Dolby audio and so on) are converted on the way, like they are for an iPhone. Subtitles go along to a Chromecast; with AirPlay, only the video and sound do.

## Trailers and extras

If you keep trailers, featurettes or deleted scenes next to your movies and shows, SignalBox shows them on the movie or show page in a **Trailers and extras** row, and puts a **Trailer** button next to Play. They play like anything else, on the web and every TV app, and they don't add to Continue watching.

Name them the way Plex and Jellyfin expect, so the same folders work for all three:

```
Movies/Paddington in Peru (2024)/
  Paddington in Peru (2024).mkv
  Trailers/Official Trailer.mkv
  Featurettes/Making the Movie.mkv
  Paddington in Peru (2024)-deleted.mkv
```

The folder names it knows are Trailers, Featurettes, Behind The Scenes, Deleted Scenes, Interviews, Scenes, Shorts, Extras and Other. A file next to the movie whose name ends in `-trailer`, `-featurette`, `-behindthescenes`, `-deleted`, `-interview`, `-scene`, `-short` or `-other` counts too. Files called "sample" are left out. For shows, put them in the show's folder or in a season folder (`Season 01/Featurettes/`).

When there's no trailer on disk, the **Trailer** button plays one from YouTube instead, through YouTube's privacy-enhanced player. Movie trailers come from Radarr. Show trailers come from Seerr if you've connected it. If you don't use Seerr, you can add a free TMDB key under **Settings → Video playback → Trailers** (make an account at themoviedb.org and copy the key from its Settings → API page).

### Trailers for things you don't have yet

Search results, your Watchlist and Requests all have a **Trailer** button too, so you can check something out before you add it or approve it. On the TV apps, the page of a title you don't have yet has one as well.

### Previews behind the page

Stay on a movie or show page for a few seconds and its trailer starts playing behind the artwork, the way Plex and Netflix do it. On the web and the TV page it's muted (browsers don't allow sound until you press something); on a Roku it plays with sound, once through, and Home does the same for a highlighted poster. A trailer file next to the movie is used first, then the YouTube one. With [Trailarr](/docs/services/trailarr/) connected, a Roku asks it for a trailer file when a page has none yet, and the preview starts once it's there. Anyone who finds that distracting can turn it off under **Settings → Account → Playback** on the web, or **Settings → Playback** on a TV. It also stays off on devices set to reduce motion.

### On a Roku

The easiest way to get trailers on every TV is [Trailarr](/docs/services/trailarr/). It downloads trailers for everything in Radarr and Sonarr and saves them next to the files, so they play straight away like any other trailer file. With Trailarr connected, a Roku asks it for a trailer the first time someone presses **Trailer** on a title that doesn't have one yet.

For titles that aren't in Radarr or Sonarr (things from search, or requests), or if you don't use Trailarr: Roku doesn't let one app open another, so a Roku can't play YouTube itself. Instead, the first time someone presses **Trailer** on a YouTube trailer, your server downloads it once with [yt-dlp](https://github.com/yt-dlp/yt-dlp) and keeps it, and the Roku plays it like any other video. That takes a few seconds the first time and is instant after that. Without Trailarr, and with previews on, the server starts getting it as soon as a movie or show page opens, so it's often ready before anyone presses anything.

A few things to know:

- SignalBox downloads yt-dlp from its GitHub page the first time it's needed and keeps it up to date, because YouTube changes often and old copies stop working. It lives in your config folder under `bin/`.
- Kept trailers go in `cache/trailers` in your config folder, up to 2 GB, oldest cleared first. `SB_TRAILER_CACHE_MB` changes the size.
- If YouTube won't hand a trailer over, the Roku shows a QR code to watch it on your phone instead.
- yt-dlp uses SignalBox's own Node.js to answer the puzzles YouTube now sets for every download, so nothing else needs installing.
- To see why a trailer didn't come through, open **Settings → Video playback → Trailers**. It shows the last trailer that worked and the last that failed, with yt-dlp's own message, and **Test YouTube fetching** downloads one straight away (then throws it away). The same message is in `docker logs signalbox`.
- If YouTube asks the server to "confirm you're not a bot", give it cookies from a browser where you're signed in to YouTube. Export them in the Netscape `cookies.txt` format (browser extensions called "Get cookies.txt" do this), name the file `youtube-cookies.txt`, and put it in SignalBox's config folder. It's used from the next trailer on. Use an account you don't mind, since YouTube can block accounts used this way.
- Downloading from YouTube this way goes against YouTube's terms. If you'd rather not, turn off **Play YouTube trailers on Roku TVs** under **Settings → Video playback → Trailers** (or set `SB_YTDLP=off`), and the Roku goes back to the QR code. `SB_YTDLP` can also point at your own copy of yt-dlp.

Kids' limits cover extras too: if a profile can't see a movie or show, it can't see its extras.

## Using your graphics chip (Intel Quick Sync, AMD)

If your server has an Intel or AMD graphics chip, converting gets a lot lighter. SignalBox uses it through VA-API.

For an unprivileged Proxmox LXC, do this on the Proxmox host:

1. Make sure the host can see the chip. `ls -l /dev/dri` should list `renderD128`.
2. Find the number of the `render` group inside the LXC: `pct exec <CTID> -- getent group render | cut -d: -f3`. You'll get something like `993`.
3. Pass the device in. In the web UI that's **CT → Resources → Add → Device Passthrough**, with path `/dev/dri/renderD128` and "GID in CT" set to that number. Or run `pct set <CTID> -dev0 /dev/dri/renderD128,gid=<number>`. Restart the LXC afterwards.

Then add the device and that same group number to `docker-compose.yml`:

```yaml
    devices:
      - /dev/dri/renderD128:/dev/dri/renderD128
    group_add:
      - "993"
```

Run `docker compose up -d`, go to **Settings → Video playback → Converting**, choose **Intel / AMD graphics (VA-API)** and press **Test this method**. If the test fails, SignalBox just keeps using the CPU, so you can't break anything by trying.

> NVIDIA cards need the NVIDIA Container Toolkit and an ffmpeg built with NVENC. The settings page tells you whether the ffmpeg in the image has it.

## Audiobooks

Audiobooks come from [Audiobookshelf](/docs/services/audiobookshelf/) and play in SignalBox with chapters, playback speed, and a mini player that keeps going while you look around. Everyone's progress is saved separately. They play on TVs too, and pick up where you left off on either.
