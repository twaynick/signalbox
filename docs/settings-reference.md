# Settings reference

Almost everything is set inside SignalBox under **Settings**. A handful of things are environment variables on the container instead, which go in `docker-compose.yml` under `environment:`.

## Environment variables

- `TZ` is your time zone, like `America/Chicago`. Release dates, air times and what counts as "today" on the dashboard all use it.
- `PORT` is the port SignalBox listens on inside the container. It's `1111` unless you change it.
- `SB_TRUST_PROXY=1` tells SignalBox it's behind a reverse proxy. It'll take the visitor's address from the proxy and mark cookies `Secure` over HTTPS. Only set this if the port can't be reached without the proxy. [Remote access](/docs/remote-access/) has the details.
- `SB_LOCKED_USERS` is a comma-separated list of usernames whose password and name can't be changed from the app, and who can't turn on two-factor sign-in. It's meant for a public demo server where many people share one test account.
- `SB_PUBLIC_URL` is the address phones should open when they scan a TV's QR code, like `https://signalbox.example.com`.
- `SB_BIF_CACHE_MB=2048` sets how much room the TV's fast-forward previews may use in the config folder, in megabytes. The oldest are cleared past it.
- `SB_TRAILER_CACHE_MB=2048` sets how much room YouTube trailers kept for Roku TVs may use in the config folder, in megabytes. The oldest are cleared past it.
- `SB_YTDLP=off` stops SignalBox fetching YouTube trailers for Roku TVs (they show a QR code instead). Set it to a path to use your own copy of yt-dlp rather than the one SignalBox downloads.
- `SB_PHOTO_CACHE_MB=4096` sets how much room the smaller copies of your [photos](/docs/photos/) may use in the config folder, in megabytes. The oldest are cleared past it.
- `SB_OFFLINE_CACHE_MB=20480` sets how much room videos converted for phones to save may use in the config folder, in megabytes. The oldest are cleared past it.
- `SB_HLS_DIR` is where videos being converted for TVs and iPhones are written while they play. It's the container's `/tmp` unless you change it. SignalBox only stays about three minutes ahead of the viewer, and removes the folder when they stop watching.
- `SB_UPDATE_URL=off` stops SignalBox checking GitHub for a newer version. Normally it looks at the list of releases every 6 hours and shows **SignalBox x.y is out** under the bell when there's one. Nothing about your server is sent.
- `SB_DISCOVER_COUNTRY=GB` picks whose TV schedule the Trending row uses when its shows come from TVmaze (two letters, `US` if you leave it out).
- `SB_LOGOS=off` stops SignalBox downloading service logos, and shows the first two letters of each service instead. Normally it fetches each connected service's logo once from the dashboard-icons project and keeps a copy. It also stops the Links card getting icons from the sites you add.
- `SB_FFMPEG` and `SB_FFPROBE` let you use a different ffmpeg or ffprobe from the one in the image.
- `SB_DRI_DEVICE` is the graphics device used for converting, if yours isn't `/dev/dri/renderD128`.

## Inside SignalBox

- **Settings → Services** is where you connect services, each with an address, a key and an optional remote address. Type in the box at the top to find one by name or by what it's for, or press **Connected** to see just yours.
- **Settings → People** is for adding people, making them an admin or a member, changing their name, and turning on automatic approval for someone. Open **Plex and Jellyfin** under a person to pick which accounts are theirs.
- **Settings → Requests** sets the quality profile, root folder and which episodes to get for Radarr and Sonarr, plus the **Approve everyone's requests automatically** switch and the one for the **Trending** row.
- **Settings → Video playback** is where you map your media folders and choose how to convert (software, VA-API or NVIDIA), with a button to test it.
- **Settings → TVs** lists your Roku TVs. You can link or remove one here, or make it a shared TV.
- **Settings → Cached files** shows how much room each kind of kept file uses (trailers, phone downloads, fast-forward previews, photo thumbnails, subtitles and books), with a button to empty each one. You can also pick how long unused files are kept. It's 60 days unless you change it. SignalBox cleans up on its own every 6 hours, so you don't need to visit this page.
- **Settings → Backup** makes a [backup](/docs/updates-and-backups/) of everything SignalBox remembers, and restores one.
- **Account** is where you change your name, pick your picture and colors, choose the buttons in your phone's bottom bar, change your password, turn on [two-factor sign-in](/docs/two-factor/) or sign out. Your picture at the top right of every page takes you there. On a phone you can also press and hold that bar, slide to a button and let go to open it.
