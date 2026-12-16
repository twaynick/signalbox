# Changelog

## 0.12.1 · 2026-12-16
Fixes the release build. No changes to the app.
- **The Docker image builds again.** Since 0.11.1 the "image" step failed at once with "authentication required - incorrect username or password". The real reason was Docker Hub's pull limit for GitHub's shared machines ("429 Too Many Requests" in the full log), not a password. The release now gets the three images it needs (QEMU's binfmt, BuildKit and the `node:22-alpine` base) from Google's copy of Docker Hub, `mirror.gcr.io`, and never talks to Docker Hub. Still published to `ghcr.io` for amd64 and arm64. No secrets or settings needed.
- The 0.11.1 and 0.12.0 images were never published; 0.12.1 includes everything from them.
- Roku app version 0.12.1 (version number only).

## 0.12.0 · 2026-12-16
New logo.
- **A new SignalBox logo:** a rounded cyan box with an orange signal wave inside, replacing the radio box. It's on the web app's header and sign-in page, the browser tab icon, the project site, and the Roku app (channel tiles, splash screen, side menu, setup, pairing, profile and error screens). The Roku splash now shows the SIGNALBOX wordmark under the logo.
- **Home Screen icon on iPhone and iPad.** "Add to Home Screen" in Safari now uses the new logo (`apple-touch-icon.png`) and names the icon "SignalBox", instead of a screenshot of the page. The project site has the same icon.
- The "SIGNAL" half of the wordmark in the web app is a touch brighter, to match the new logo.
- Roku app version 0.12.0 (new pictures only).

## 0.11.1 · 2026-12-16
- **My list on the TV (and on the web) shows unpacking and moving.** A finished download used to sit at "Almost ready" until it landed in the library. Now it says what's happening: **Unpacking 40%** or **Repairing** while SABnzbd works on it, **Moving** while qBittorrent moves the files, then **Importing** while Radarr or Sonarr puts it in the library. These show in violet, with the percentage on the bar when the client gives one. SignalBox matches each download to the client by its download id, falling back to its name.
- Roku app version 0.11.1 (only the new violet color for unpacking changed on the TV side; the words come from the server).

## 0.11.0 · 2026-12-16
Remote addresses, storage clean-up, and a fuller Downloads page.
- **Remote address per service** (Settings → Services, optional). Put in the address you use away from home, like `https://radarr.example.com` through a reverse proxy. "Open" links use it when SignalBox itself is opened from outside your network, and the LAN address when you're at home (localhost, 10.x, 192.168.x, 172.16–31.x, .local/.lan names). SignalBox never connects to the remote address itself.
- **Dashboard Services tiles open the service.** Tap the name to open Radarr, SABnzbd and the rest (at the right address for where you are); the ⚙ goes to its settings. Each service's settings show "Open: at home ↗ · away ↗".
- **Library: Biggest first.** A new sort shows what takes up the most space, and the line above the grid says how much the list adds up to ("18.9 TB on disk"). The sort is kept in the address.
- **Delete files…** in the admin ⋯ menu on movie, show and season pages. Pick what to delete and see how much it frees: a movie's file (keeping it in Radarr, so Find releases can get a smaller copy), a season's files, or the whole title. "Stop downloading it again by itself" is on by default. Nothing is deleted until you press the button a second time; the server refuses without that confirmation too.
- **Unpacking & moving** on the dashboard's Downloads card and the Downloads page: SABnzbd verifying, repairing and unpacking (with a percentage when SABnzbd gives one), qBittorrent moving finished files, and Radarr/Sonarr importing them. A bar when there's a percentage, a moving stripe when there isn't, and amber when an import needs you.
- **Download history** on the Downloads page: what finished or failed in SABnzbd and qBittorrent, newest first, with size, when, how long it took and why it failed. **All / Finished / Failed** filters, **Show more**, and data downloaded today and this month.

## 0.10.0 · 2026-12-16
Fixes and additions from the first look at 0.7–0.9.
- **Recently added under Now playing fits again.** The posters were squashed into small squares because they borrowed a style meant for the audiobook player. They now sit five across (three on a phone) at full poster size. The Library card's results had the same problem and are fixed too.
- **More like this** on movie and show pages: up to 12 titles from your own library that share genres, a collection (sequels), a studio or a network, newest-alike first. Things you've already finished go to the back. Nothing is looked up outside your server.
- **Find releases, one episode at a time.** The season list now has **Season packs · Episodes · All** tabs, and a row of episode numbers (green on disk, gold missing). Pick a number to search for just that episode; **Whole season** goes back. It opens on Season packs when there are any, else on Episodes, and says when no packs exist yet.
- Find releases also: **sort** by the app's own order, smallest, lowest bitrate or newest; each pack shows its size per episode and an estimated bitrate; the smallest good pack is marked; a line compares grabbing every episode one by one with the smallest pack; long lists show 40 at a time with **Show more**.
- Cards that use two services (Downloads with SABnzbd and qBittorrent, Now playing with Plex and Jellyfin) show both logos side by side.

## 0.9.0 · 2026-12-16
Scan to link, server and web side. The TV app shows the QR code in a later release, once the TV has been checked.
- **/link?code=ABC-123:** the page a phone opens from the TV's QR code. After signing in it shows "Living Room TV (Roku Ultra) wants to link", whose profile it will use, and one **Link** button. No typing. Admins can make it a shared TV from the same page; members link TVs to their own profile only.
- If the code has run out or doesn't match, the page says so and offers a box to type the code. Typing it under Settings → TVs still works too.
- **QR code for the TV:** `/api/tv/pair/qr.png?pairId=…&poll=…` makes the QR picture for a TV's own waiting code. A wrong secret, an old code or a linked TV gets nothing. The QR encoder is a plain-JavaScript copy of Nayuki's MIT-licensed QR Code generator, and the PNG is written with Node's own zlib, so still no npm packages.
- The QR points at the address the TV used to reach SignalBox. Set `SB_PUBLIC_URL` if phones should open a different one.
- `GET /api/tvs/pending?code=` (signed in) tells the page which TV is waiting.

## 0.8.0 · 2026-12-16
Dashboard and Library polish.
- **Library card on the dashboard:** one search box with the Radarr and Sonarr logos. **In my library** jumps straight to a movie or show you have; **Add new** finds something and puts it on your list. All / Movies / Shows narrows either one. If nothing in the library matches, one tap looks for it to add.
- **Downloads card:** the current speed big, then what's left, time left, free disk space, and data downloaded today and this month (from SABnzbd). **Full / 50% / 25%** buttons set SABnzbd's speed limit; they need "Maximum line speed" set in SABnzbd (Settings → General), and say so if it isn't.
- **Now playing:** when nobody's watching, a "Recently added · tap to check" row shows the newest titles, so you can open one and check it plays.
- **Service logos** beside the card titles (Downloads, Now playing, My list, Recently added, Coming up, Continue listening).
- **Library page:** **On disk / Partial / Missing** buttons with counts. Partial is shows missing some episodes; Missing is everything Radarr and Sonarr track that has no files yet. Show posters carry an episode badge (3/8, green when complete), and each poster says its seasons and size. "Showing 60 of 254" above the grid.

## 0.7.0 · 2026-12-16
Pick releases by hand, mainly to get season packs. Admins only; members never see it, and the server refuses it for them.
- **Find releases** in the ⋯ menu on movie, show and season pages. SignalBox asks Radarr or Sonarr to search all your indexers, shows a progress bar while it works (usually 10 to 90 seconds, it gives up after 2 minutes), then lists every release: title, quality, size, age, Usenet or torrent, seeders, indexer, and which episodes it covers.
- **Season packs first** (on by default for shows), filters for quality and size, and **Hide rejected**. Releases Sonarr or Radarr turned down are greyed with their reason, and grabbing one asks twice. Their own best-first order is kept otherwise.
- **Grab** asks to confirm, then sends the release to your download client through Radarr/Sonarr. It shows in Downloads and in the request's status like any other download.
- On a show page, pick any season Sonarr knows, including ones with nothing on disk yet. A season with no episodes still offers **Find releases**.
- Results are kept for 5 minutes, so closing and reopening doesn't search again. **Search again** asks the indexers fresh.
- **Add without searching** (admins, in My list search): adds a show to Sonarr without starting a search, so you can wait for a season pack and grab it by hand. Members' requests always search right away. My list says "Not searched yet" for these.

## 0.6.3 · 2026-12-16
- **Auto quality on iPhones, iPads and Safari.** When a video needs converting for an Apple device, the phone now gets a choice of 720p, 1080p and 480p and picks what the connection can carry. It starts at 720p so the picture comes up quickly away from home, then steps up or down by itself. The quality picker's first choice is **Auto quality**; picking a fixed quality still works and is remembered.
- **The server log says what's converting:** a line when a conversion starts (title, person, where in the video, quality, method), and a line for any part that took more than 4 seconds. Useful when a video is slow to start.

## 0.6.2 · 2026-12-16
- **Preview pictures on the seek bar.** Drag the bar (or hover it with a mouse) to see a small picture from that point and its time. The server makes each picture from the file the first time it's asked for, every 10 seconds of the movie, and keeps it in memory.
- **Quality picker on phones.** It was there on computers but hidden on phones. Pick a lower quality (1080p · 8 Mbps, 720p · 4 Mbps, 480p · 2 Mbps) when you're away from home and the video keeps stopping to load. The choice is remembered on that device until you pick Original quality again.
- **No more endless black screen.** The player shows a spinner while it loads. If nothing plays for 40 seconds, it says what the server answered and offers Try again.

## 0.6.1 · 2026-12-16
Fixes from the first look on a phone.
- **Movies play on iPhone and in Safari.** Safari can't open MKV files, but SignalBox treated them as Direct play, so the player just sat there. Safari and every browser on an iPhone or iPad now get MKV files (and anything else that needs converting) as HLS, the streaming format Apple devices play natively. The movie page shows "Converts while playing" for these.
- **Season posters that won't load** (TheTVDB has some broken ones) now show the show's poster instead of a blank tile.
- **Switching seasons** no longer reloads the page or jumps back to the start of the season picker. The season you picked stays in view.
- **Subtitles chip** lists each language once ("Subs: ENG" instead of "ENG, ENG, ENG"), with "+2" when there are more than three.

## 0.6.0 · 2026-12-16
The web movie and show pages now look like the TV app, so the two feel like one product.
- **Movie page:** the backdrop fills the top of the page, with the title, one line of facts (year · length · rating · genres), small file chips, the summary and the buttons over it. **Play**, or **Resume** with the time, is the first and brightest button, then Start over and Mark watched, and a progress bar. A **Cast** row from Radarr sits underneath.
- **Show page:** the same layout, a Play or Resume button for the next episode (or Watch again once you've seen it all), and a **Seasons** row with each season's poster and how much you've watched.
- **Season page (new):** every episode with its picture, number, title, length, air date, a two-line summary, and watched or progress marks. Click anywhere on an episode to play it. The episode you're up to is marked Up next. Switch seasons along the top.
- **Converting is a quiet chip now.** The big yellow box is gone. A small "Converts while playing" chip shows instead; tap it, or hover, to see why.
- **Admins get a ⋯ menu** on movie, show and season pages: **Search automatically** (Radarr or Sonarr looks for a copy again; on a season page, just that season, which can find season packs), **Refresh from Radarr/Sonarr**, and **Open in Radarr/Sonarr**. Members don't see it, and the server refuses it for them.
- **Phones:** the artwork sits on top, the buttons stack full width, and the rows scroll sideways.
- **No dead ends:** if a page can't load, it says why with **Try again** and a way back. Titles with no artwork skip the empty space at the top.
- **Tests:** the sample videos the tests make are no longer broken when the test files run side by side on a fresh machine.

## 0.5.0 · 2026-12-16
The Roku app, reworked after a first look on a real TV, with Plex's layouts as the model.
- **Posters load quickly.** TMDB pictures are fetched at a sensible size instead of the 2000×3000 originals, and the TV decodes them at tile size. Most posters had stayed blank before.
- **The focus border isn't cut off** on Home, Library, Search and the new rows. Tiles now have room around the poster.
- **Side menu:** it takes the focus properly, so up/down only moves in the menu and OK opens the menu item, never the poster behind it. It opens out with names while you're in it. Right or Back returns to the rows.
- **Movie page:** big backdrop, title, details and file chips, Play/Resume and Start over buttons with a real play icon (the TV font had shown an empty box), progress, and a **Cast** row from Radarr.
- **Show page:** the same layout, a Play/Resume button for the next episode, an **Episodes** button, and a **Seasons** row.
- **Season page (new):** seasons down the left, that season's episodes on the right, each with a picture, length, air date, summary, and watched/progress marks. OK plays from where you left off.
- **Library:** All / Movies / Shows tabs. Left and right switch tabs, down goes into the posters, and up from the top row comes back. Before, down jumped to the next tab.
- **Search:** keyboard on the left, results on the right, in dark colors. The hint no longer sits on top of the keyboard.
- **Home:** the line above the title says what it is (Continue watching, Up next, Movie, Show) instead of repeating the row name, and the backdrop shows behind it. Home no longer redraws, or moves the focus, every 30 seconds when nothing has changed.
- **Dark pop-ups and keyboards** throughout.
- **The player:** OK on an error retries.

Also in this release:
- **Search finds the right title first.** Results were shows first, then movies, in whatever order each app gave. Now the exact title comes first, then titles starting with it, then those with all its words, on the web and the TV.
- **"Ready" means playable right away.** When a download had just finished, My list said Ready but the player could say there was no file for up to a minute, because SignalBox's copy of the library was older. Now it asks Radarr/Sonarr again before saying that. The message also says the file may still be moving into place, and the web player has a **Try again** button.

## 0.4.5 · 2026-12-16
Dashboard items open what they show.
- **Recently added:** each poster opens that movie or show in the Library. Plex and Jellyfin titles are matched to Radarr and Sonarr by name and year.
- **Now playing:** each stream, from SignalBox, Plex or Jellyfin, opens what's being watched.
- **My list:** items open their page once Radarr or Sonarr has them, on the dashboard and on the My list page. Items that aren't in the library yet open My list.
- **Coming up:** each entry opens the movie or show. Download rows open Downloads.

## 0.4.4 · 2026-12-16
- **Linking a Roku works on real TVs.** A real Roku lowercases the key names in the data the app sends (`pairId` arrives as `pairid`), so the server never recognized the TV checking in. The TV threw its code away every few seconds and asked for a new one, until the server said too many TVs were trying to link. The server now accepts any capitalization from TVs, so copies of the app already on TVs work once the server is updated. The app also sends the right names now, which fixes adding to My list from the TV as well. A TV asking for a new code now gives up its old one.
- **Library:** an **All** view (movies and shows together, the default when both are connected), with the Radarr and Sonarr logos on the Movies, Shows and All buttons
- **Proxmox setup script:** asks whether the container's Console should log in as root automatically (the default, as the Proxmox community scripts do). If you answer no, the summary shows how to set root's password.

## 0.4.3 · 2026-12-15
Phones and logos.
- **Phone layout:** the menu is now a bar along the bottom (Home, Library, My list, Requests, and More for the rest). Before, it was a row that ran off the screen. Settings sections show as a grid of buttons. Service rows put their status under the name, so long versions like Plex's no longer push the page wider than the screen. Dashboard numbers sit two to a row, and download names get their own line. The audiobook player sits above the bottom bar.
- **Service logos:** Radarr, Plex and the rest show their real logos in Settings, on the dashboard and in Downloads. SignalBox downloads each one once from the dashboard-icons project, keeps it in the config volume, and serves it itself. Without internet, or with `SB_LOGOS=off`, they stay as two-letter tiles.
- **Proxmox setup script:** picks the Debian template for the host's processor (it had chosen the ARM one, so the container wouldn't start), runs commands in the container with a locale it has, and prints how to remove a half-made container if a step fails

## 0.4.2 · 2026-12-15
Roku: passes the dashboard's static analysis checks.
- **Deep links:** Roku launch arguments and roInput events (`contentId` + `mediaType`) play a movie or episode from where you left off, or open a show. Links that arrive before Home are kept until it opens.
- **Manifest:** `rsg_version=1.3` (set the minimum firmware to 15.1.0 on the dashboard), an HD splash screen, and no more deprecated `subtitle`
- **Launch timing beacons:** `AppDialogInitiate`/`AppDialogComplete` around setup, linking, "Who's watching?" and start-up errors, and `AppLaunchComplete` once Home has its rows
- **Memory warnings:** the app asks Roku OS for low-memory warnings (roAppMemoryMonitor, or the device-wide warning on older models) and logs them
- HTTPS no longer calls the deprecated `InitClientCertificates()`
- `roku/README.md`: how to sign the app (genkey, Packager, or curl on Linux) and upload the `.pkg` to a beta app; the simulator harness can send deep links

## 0.4.1 · 2026-12-15
- Release fix: the Roku zip step ran `roku/package.sh` directly, which fails when the file loses its "executable" flag (as it does when committed from Windows), so the v0.4.0 release never got made. It now runs through `bash`.

## 0.4.0 · 2026-12-15
Stage 4: the Roku app.
- **Roku app** (`roku/`): link with a code, then Home (Continue watching, My list, recently added), My list with live progress and reasons, Search (watch what you have, add what you don't), Library, show and movie pages, and a player with resume, "Up next" and progress saved per person
- **Shared TVs:** an admin can link a family TV that asks "Who's watching?"; personal TVs act as the person who linked them
- **Linking TVs:** Settings → TVs (and `/link`) to type the code from the TV, see linked TVs, and remove them; removing one cuts it off straight away. A TV can also unlink itself.
- **TV playback:** files the TV can play go as they are; everything else is converted to HLS with 6-second parts made on demand, so the TV can seek anywhere (seeking far restarts the conversion at that spot)
- TVs get their own keys: a token for the TV API and a media key for pictures and video only; neither works anywhere else
- Website for signalbox.site (`site/`): home, privacy policy and terms of use
- Releases attach the Roku app zip; the release check also makes sure `roku/manifest` matches the tag
- License: AGPL-3.0-or-later; SECURITY.md and issue forms

## 0.3.1 · 2026-12-15
- The container runs as its own user, ID 10001, instead of 1000 (often your own account on the server)
- If SignalBox can't write its config folder, the log says exactly which command fixes it
- `deploy/docker-compose.yml`: the one file a server needs once the image is published

## 0.3.0 · 2026-12-15
Stage 3: converting what browsers can't play.
- SignalBox looks inside each file (ffprobe) and picks the lightest option: play it as it is, convert only the audio (DTS, TrueHD, Dolby Digital in Chrome…), or convert the picture too (XviD/AVI, 10-bit H.264, HEVC where unsupported)
- Converting starts at any point, so skipping ahead works; the clock and progress stay in real time
- Audio track picker (switching to a non-default track converts the audio) and a quality picker (Original, 1080p, 720p, 480p)
- If a browser says it can play a file and then can't, the player switches to converting by itself
- Hardware converting: Intel/AMD (VA-API), NVIDIA (NVENC) or Intel Quick Sync, with automatic fallback to software; Settings → Video playback has a real test encode
- A limit on conversions at once (one per person), and a switch to turn converting off
- HDR is tone-mapped to normal range when the picture is converted (where ffmpeg supports it)
- The admin's Now playing card shows people watching in SignalBox, and whether they're converting
- The Docker image now includes ffmpeg (plus Intel/AMD video drivers on x86)
- GitHub Actions workflow that tests, builds (amd64 + arm64) and publishes the image to ghcr.io when you push a version tag

## 0.2.0 · 2026-12-15
Stage 2: the players.
- Library: your Radarr movies and Sonarr shows with files, filter and sort, show pages with seasons and episodes
- Video player: neon controls, keyboard shortcuts, resume where you left off, "Up next" with a countdown between episodes
- Each file is checked before playing; anything a browser can't play (DTS, TrueHD, AVI…) says why instead of failing
- Each person has their own progress; Continue watching on the dashboard and in the Library
- Settings → Video playback: point SignalBox at your media folders and check it finds a real file
- Books: your Audiobookshelf library, book pages with chapters, and an audiobook player that keeps playing while you move around the app (speed, ±30 s, lock-screen controls on phones), with each person's own progress
- Files are only ever streamed by library id, from inside your media folders (links and ../ tricks are refused)

## 0.1.1 · 2026-12-15
- Default port is now 1111

## 0.1.0 · 2026-12-15
First working prototype (stage 1, web).
- First-run setup with a code from the container log; admin + member accounts
- Services: Radarr, Sonarr, SABnzbd, qBittorrent, Jellyfin, Plex, Audiobookshelf (tested before saving)
- Dashboard: now playing, downloads (pause/resume all), requests waiting, recently added, coming up, books in progress, service health
- Built-in requests straight to Radarr/Sonarr with approvals, per-person and global auto-approve, quality/folder/episode choices
- My list: live progress with a plain reason for every state, and a pop-up when something is ready
