# Settings reference

Almost everything is set inside SignalBox under **Settings**. A handful of things are environment variables on the container instead, which go in `docker-compose.yml` under `environment:`.

## Environment variables

- `TZ` is your time zone, like `America/Chicago`. Release dates, air times and what counts as "today" on the dashboard all use it.
- `PORT` is the port SignalBox listens on inside the container. It's `1111` unless you change it.
- `SB_TRUST_PROXY=1` tells SignalBox it's behind a reverse proxy. It'll take the visitor's address from the proxy and mark cookies `Secure` over HTTPS. Only set this if the port can't be reached without the proxy. [Remote access](/docs/remote-access/) has the details.
- `SB_LOCKED_USERS` is a comma-separated list of usernames whose password can't be changed from the app. It's meant for a public demo server where many people share one test account.
- `SB_PUBLIC_URL` is the address phones should open when they scan a TV's QR code, like `https://signalbox.example.com`.
- `SB_BIF_CACHE_MB=2048` sets how much room the TV's fast-forward previews may use in the config folder, in megabytes. The oldest are cleared past it.
- `SB_PHOTO_CACHE_MB=4096` sets how much room the smaller copies of your [photos](/docs/photos/) may use in the config folder, in megabytes. The oldest are cleared past it.
- `SB_UPDATE_URL=off` stops SignalBox checking GitHub for a newer version. Normally it looks at the list of releases every 6 hours and shows **SignalBox x.y is out** under the bell when there's one. Nothing about your server is sent.
- `SB_LOGOS=off` stops SignalBox downloading service logos, and shows the first two letters of each service instead. Normally it fetches each connected service's logo once from the dashboard-icons project and keeps a copy.
- `SB_FFMPEG` and `SB_FFPROBE` let you use a different ffmpeg or ffprobe from the one in the image.
- `SB_DRI_DEVICE` is the graphics device used for converting, if yours isn't `/dev/dri/renderD128`.

## Inside SignalBox

- **Settings → Services** is where you connect services, each with an address, a key and an optional remote address.
- **Settings → People** is for adding people, making them an admin or a member, and turning on automatic approval for someone.
- **Settings → Requests** sets the quality profile, root folder and which episodes to get for Radarr and Sonarr, plus the **Approve everyone's requests automatically** switch.
- **Settings → Video playback** is where you map your media folders and choose how to convert (software, VA-API or NVIDIA), with a button to test it.
- **Settings → TVs** lists your Roku TVs. You can link or remove one here, or make it a shared TV.
- **Account** lets you change your password or sign out.
