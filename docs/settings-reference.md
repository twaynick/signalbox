# Settings reference

You'll find almost everything in SignalBox under **Settings**. A few options are environment variables, which go under `environment:` in `docker-compose.yml`. You may only ever need `TZ`.

## Environment variables

- `TZ` is your time zone, like `America/Chicago`. SignalBox uses it for release dates, air times and what counts as "today" on the dashboard.
- `PORT` is the port SignalBox listens on inside the container, `1111` by default.
- `SB_TRUST_PROXY=1` tells SignalBox it's behind a reverse proxy. It then takes the visitor's address from the proxy and marks cookies `Secure` over HTTPS. Only set this if nobody can reach the port without the proxy. See [Remote access](/docs/remote-access/).
- `SB_PUBLIC_URL` is the address phones open when they scan a TV's QR code, like `https://signalbox.example.com`.
- `SB_REPOS_DIR` is where SignalBox looks for your [GitHub repos](/docs/services/github/) inside the container. By default that's `/repos` if you've added that folder, and otherwise `repos` in its data folder.
- `SB_GITHUB_CLIENT_ID` makes **Sign in with GitHub** use an OAuth app of your own. It needs **Enable Device Flow** ticked and **Expire user access tokens** unticked.
- `SB_DEMO_USER` names a member account that the Roku app can sign in to with one **Try the demo** button on the link screen, without typing a password. It's only for a public demo server whose login is published anyway, and it never works for an admin.
- `SB_LOCKED_USERS` is a comma-separated list of usernames. Those people can't change their password or name in the app, or turn on two-factor sign-in. It's meant for a public demo server where lots of people share one test account.

These set how much of the config folder each kind of kept file can use, in megabytes. When one goes over, SignalBox deletes its oldest files.

- `SB_BIF_CACHE_MB=2048` is for the fast-forward previews on TVs. You can also pick this one in **Settings → Video playback**, and then that's the one that counts.
- `SB_TRAILER_CACHE_MB=2048` is for YouTube trailers kept for Roku TVs.
- `SB_THEME_CACHE_MB=500` is for the quiet copies of shows' [theme music](/docs/video-playback/#theme-music).
- `SB_PHOTO_CACHE_MB=4096` is for the smaller copies of your [photos](/docs/photos/).
- `SB_OFFLINE_CACHE_MB=20480` is for videos converted so phones can save them. They stay under it by themselves on a small disk.
- `SB_KEEP_FREE_MB` is how much stays free on the disk with the config folder. By default, converting for phones leaves 2 GB and making previews ahead of time leaves 1 GB.

And these control what SignalBox gets from the internet:

- `SB_UPDATE_URL=off` stops SignalBox checking GitHub for a new version. Normally it looks at the list of releases every 6 hours, without sending anything about your server, and shows **SignalBox x.y is out** under the bell when there's a new one.
- `SB_LOGOS=off` stops SignalBox downloading service logos. Normally it gets each connected service's logo once from the dashboard-icons project and keeps a copy. With this off, you see the first two letters of the service's name, and the Links card doesn't get icons from the sites you add either.
- `SB_YTDLP=off` stops SignalBox downloading YouTube trailers for Roku TVs, which then show a QR code instead. You can also set it to a path if you want to use your own copy of yt-dlp.
- `SB_DISCOVER_COUNTRY=GB` picks which country's TV schedule the Trending row uses when its shows come from TVmaze. It's a two-letter code, and `US` by default. You can turn the row off completely in **Settings → Requests**.

The last few are about converting video:

- `SB_HLS_DIR` is where SignalBox writes video it's converting for TVs and iPhones, normally the container's `/tmp`. It stays about three minutes ahead of the person watching and removes the folder when they stop.
- `SB_DRI_DEVICE` is the graphics device to use for converting, if yours isn't `/dev/dri/renderD128`.
- `SB_FFMPEG` and `SB_FFPROBE` point to a different ffmpeg or ffprobe than the ones in the image.

## Inside SignalBox

**Settings → Services** is where you connect services. Each one has an address, a key and an optional remote address. The box at the top finds a service by its name or by what it's for, and **Connected** narrows the list to the ones you use.

**Settings → People** is where you add people, make them admins or members, change their names and turn on automatic approval for someone. To pick which Plex and Jellyfin accounts are theirs, open **Plex and Jellyfin** under their name.

**Settings → Requests** has the quality profile and root folder for Radarr and Sonarr, and which episodes to get for a new show. The switches for approving everyone's movie requests and show requests automatically are here too, and so is the one for the **Trending** row.

**Settings → Video playback** is where you map your media folders and pick how to convert video (software, VA-API or NVIDIA). There's a button to test whichever you pick.

**Settings → TVs** lists your Roku TVs. You can link one, remove one, or make it a shared TV.

**Settings → Cached files** shows how much space SignalBox is using for trailers, phone downloads, fast-forward previews, photo thumbnails, subtitles, theme music and books. SignalBox cleans up every 6 hours by itself, so you may never need this page. If you do want the space back, you can empty each kind here, or change how long unused files stay (60 days by default).

**Settings → Backup** makes a [backup](/docs/updates-and-backups/) of everything SignalBox remembers, and restores one.

**Account** has your own name, picture, colors and password, and it's where you turn on [two-factor sign-in](/docs/two-factor/) or sign out. The built-in pictures each move for a moment when you point at them or pick one, unless your device is set to reduce motion. **Home on your TV** is for choosing which rows you see on Home in the TV apps, and in what order. You can get there from your picture at the top right of any page. If you use SignalBox on a phone, Account is also where you choose the buttons in the bottom bar. You can press and hold that bar, slide to a button and let go to open it.
