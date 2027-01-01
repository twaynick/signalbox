# SignalBox

SignalBox is a free app you run on your own server, in one Docker container. It plays your movies, shows, music, audiobooks and photos on the web, on phones and on TVs. People at home can ask for new things to watch, and you can see how the rest of your homelab is doing. It has no ads and no paid tier, and the only accounts are the ones on your own server.

**v0.132.1.** The [changelog](CHANGELOG.md) says what's new in each version.

If you're setting it up for the first time, the docs start with [installing it](https://signalbox.site/docs/install/) and the [first setup](https://signalbox.site/docs/first-setup/).

## What it does

### Watching

SignalBox plays the movies and shows in Radarr and Sonarr straight from your media folders. When a browser or TV can't play a file, it converts it while you watch, and only the audio if that's enough. It can use Intel, AMD or NVIDIA hardware for that. Everyone has their own Continue watching.

- Movie and show pages have the cast, seasons, trailers and extras. Each episode has its own page, and so does everyone in the cast.
- A show's page plays its theme quietly, if you or your Plex server have it.
- There's Skip intro, Skip credits and the next episode by itself, and a sleep timer for when you fall asleep first.
- While something plays, you can change the quality, the audio track and the subtitles, on a TV too.
- Text and picture subtitles work, whether they're inside the file or saved next to it by Bazarr. You can move them earlier or later and change their size.
- You can cast to a Chromecast, AirPlay or a linked Roku, and save things to your phone to watch offline.
- Browse by [category](docs/categories.md), from comedy and horror to Christmas movies and heists.
- Rate things with one to five stars, and SignalBox [picks what to watch next](docs/people-and-requests.md#star-ratings-and-picked-for-you) from your own library.
- Movies in a series are grouped into collections, and people can [make their own playlists](docs/collections-and-playlists.md).
- You and a friend can [watch the same thing together](docs/watch-together.md) from different houses, in a browser, on a phone or on a TV.
- What you watch in Plex and Jellyfin syncs both ways with SignalBox.
- Everyone gets a [year in review](docs/people-and-requests.md#year-in-review), with their hours and favorites from SignalBox, Plex and Jellyfin.

On TVs, there's a [Roku app](roku/README.md) and [apps for Android TV, Google TV, Fire TV, LG and Samsung](docs/other-tvs.md). Other TVs with a browser can open `/tv`. The code for those apps is in `android/` and `tvapps/`.

### Requests and Watchlists

Search for something and press *Add to Watchlist*. SignalBox sends it to Radarr or Sonarr, after an admin OKs it if you're a member. You don't need Seerr or Pulsarr, but if you use one of them (or Ombi), its requests show up on the same page and you can approve or decline them there.

Your Watchlist says how each title is doing. It might be waiting for an OK, downloading with some time left, or not out yet, and if something's stuck it says why. You can get a notification on your phone when it's ready. SignalBox can also show each person's Plex watchlist (through Pulsarr, or straight from Plex for the account whose token is saved) and Jellyfin watchlist (with the Jellyfin Enhanced or KefinTweaks plugin).

Admins can search their indexers by hand with **Find releases** and pick a specific one, delete files to free up space, or tell Radarr and Sonarr to search again.

### People

Each person has their own Watchlist, picture, color and place in what they're watching. You can approve someone's requests automatically, limit what a child can watch by rating, and put a PIN on a profile for shared TVs. Two-factor sign-in is there for anyone who wants it.

### Music, books and photos

Music comes from Navidrome, and audiobooks and podcasts from Audiobookshelf. They keep playing while you look around, and they work on TVs too. Admins can read comics and ebooks from Kavita, Komga and Calibre-Web right in the browser.

For photos, point SignalBox at folders on your server, or connect Immich. The admin who connected Immich can browse, search, upload, make albums and delete photos, and look through the library on their own TVs.

### The dashboard

Each service you connect adds something here, and everyone can choose their own cards, sizes and order, and add their own links. For example:

- Now playing shows who's watching or listening on SignalBox, Plex, Jellyfin, Emby and Navidrome. You can stop a stream on Plex, Jellyfin or Emby.
- SignalBox stats shows admins who's been watching what in SignalBox over the last week, month or year.
- Downloads shows every client together. You can pause, move up or remove a single download.
- On the Proxmox card you can start, shut down and reboot VMs and containers, make new ones, open a terminal, and use a VM's screen. Press one's name for its charts, snapshots, backups and settings, or a node's name for its storage and tasks.
- Docker containers and Compose stacks have Start, Stop and Restart.
- The Home Assistant card has your lights, scenes, locks, thermostat, cameras and alarm.
- Pi-hole, AdGuard Home and Technitium DNS share a card, with one button to pause blocking on all of them.

When something goes down or needs you, it's under the bell at the top.

### Services it works with

SignalBox tests each service before saving it, and the keys never go back to the browser. [Every service has a page in the docs](https://signalbox.site/docs/services/) that explains how to connect it, with a Docker Compose file for the ones you don't run yet.

- **Library:** Radarr, Sonarr, Prowlarr, Bazarr, Trailarr, Tdarr, Maintainerr
- **Downloads:** SABnzbd, qBittorrent, NZBGet, Transmission, Deluge, rTorrent, autobrr, JDownloader
- **Watch:** Jellyfin, Plex, Emby, Tautulli, Kodi, Jellystat
- **Books:** Audiobookshelf, Kavita, Komga, Grimmory (BookLore), BookOrbit, Calibre-Web, Storyteller, LazyLibrarian
- **Music:** Lidarr, Navidrome
- **Requests:** Seerr (or Overseerr / Jellyseerr), Pulsarr, Ombi
- **Photos:** Immich, PhotoPrism
- **Network:** Pi-hole, AdGuard Home, Gluetun, Traefik, Nginx Proxy Manager, UniFi Network, Tailscale, Technitium DNS, OPNsense, pfSense, wg-easy, Caddy, Cloudflare Tunnels, Pangolin
- **Monitoring:** Uptime Kuma, Glances, Beszel, Speedtest Tracker, Scrutiny, Gatus, Netdata, Healthchecks
- **Servers:** Proxmox VE, Docker (through a socket proxy), Portainer, Unraid, TrueNAS, Synology, Dockge, Komodo
- **Home:** Home Assistant, Frigate, Scrypted
- **Everyday:** Paperless-ngx, ntfy, Mealie, FreshRSS, Tandoor Recipes, Karakeep, Linkwarden, Actual Budget, n8n, Gotify
- **Files:** Syncthing, Nextcloud, FileBrowser, Seafile
- **Security:** authentik, Vaultwarden, Authelia, Pocket ID, CrowdSec
- **Code:** GitHub, Gitea, Forgejo
- **Games:** RomM, Minecraft server

## Install on Proxmox

Run this on the Proxmox host, as root:

```sh
bash -c "$(curl -fsSL https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh)"
```

It works like the community helper scripts. It creates an unprivileged Debian LXC, installs Docker in it, writes `/opt/signalbox/docker-compose.yml` and starts SignalBox. At the end it prints the address and your setup code. It can also pass in an Intel or AMD graphics chip and a read-only media folder.

**Default Install** only asks for your media folder, plus which storage to use if you have more than one. **Advanced Install** goes through every setting: container ID, hostname, disk, CPU, memory, storage, network, VLAN, DNS, port, graphics chip and so on. To skip the questions, set `YES=1` and any answers in front, like `CTID=120 MEDIA_DIR=/mnt/media YES=1 bash signalbox-lxc.sh`.

By default, the container's **Console** in Proxmox logs you in as root automatically, the way the community scripts do. If you'd rather have a password prompt, answer no, then set a password with `pct exec <CTID> -- passwd`.

To update later, run `signalbox-update` in that Console, or `pct exec <CTID> -- signalbox-update` on the host.

## Install (any Docker host)

```sh
git clone https://github.com/twaynick/signalbox.git
cd signalbox
docker compose up -d --build
docker logs signalbox          # shows the 8-digit setup code
```

Set `TZ` in `docker-compose.yml` to your time zone, because release dates and air times use it.

Open `http://<server-ip>:1111`, enter the code and create your admin account. You then land on **Settings → Services**. When you add a service there, use its LAN IP (for example `http://192.168.1.20:7878`). `localhost` won't work, because inside the container that's SignalBox itself.

## Video playback

SignalBox plays files straight from disk, so it needs read-only access to your media folders.

1. In `docker-compose.yml`, uncomment the media line and point it at your media, e.g. `- /mnt/media:/media:ro`, then run `docker compose up -d`.
2. In **Settings → Video playback**, say where each Radarr/Sonarr folder is inside SignalBox (Radarr's `/data/movies` might be `/media/movies`) and press **Save and check**. SignalBox tries to open a real file to make sure it works.

If the check can't open a file, it's usually the permissions. SignalBox runs as its own user (ID `10001`) in the container, so everyone needs to be able to read the files. The usual `755` folders and `644` files are fine.

Browsers can play H.264, VP9 and AV1 video with AAC, MP3, Opus or FLAC audio. Everything else is converted while it plays. Converting only the audio (DTS, TrueHD, or Dolby Digital in Chrome and Firefox) is easy, and any CPU can do several at once. Converting the picture (XviD/AVI, 10-bit H.264, or HEVC in browsers without it) takes roughly one CPU core for a 1080p stream if you do it in software.

### Hardware converting (Intel Quick Sync / AMD graphics)

SignalBox uses Intel and AMD graphics through VA-API. The image includes Intel's `iHD` driver.

In an unprivileged Proxmox LXC, pass the chip through first. On the Proxmox host:

1. Check that the host sees the chip: `ls -l /dev/dri` should list `renderD128` as a `c` (character) device.
2. Find the render group's number **inside** the LXC: `pct exec <CTID> -- getent group render | cut -d: -f3` (for example `993`).
3. Go to **CT → Resources → Add → Device Passthrough**, with Device Path `/dev/dri/renderD128` and GID in CT set to the number from step 2. Or run `pct set <CTID> -dev0 /dev/dri/renderD128,gid=<that number>`. Then restart the LXC.
4. Inside the LXC, `ls -l /dev/dri/renderD128` should show that it's owned by group `render`.

In `docker-compose.yml`, uncomment `devices` and `group_add` and use the same number:

```yaml
    devices:
      - /dev/dri/renderD128:/dev/dri/renderD128
    group_add:
      - "993"   # the render group number inside the LXC
```

Run `docker compose up -d`. In **Settings → Video playback → Converting**, pick *Intel / AMD graphics (VA-API)* and press **Test this method**. If the test fails, SignalBox keeps using software.

NVIDIA needs the NVIDIA Container Toolkit and an ffmpeg built with NVENC. The settings page shows whether this image's ffmpeg has it.

## Website (signalbox.site)

`site/` is a static site with the home page, the docs (`/docs/`), the privacy policy (`/privacy/`) and the terms of use (`/terms/`). Roku's developer dashboard asks for those last two. To host it on Cloudflare Pages, create a Pages project connected to this repo, leave the build command empty, set the output directory to `site` and add the custom domain `signalbox.site`.

The docs are Markdown files in `docs/`. The guides are `docs/*.md`, and each service has a page at `docs/services/<id>.md`. After you edit one, run `node docs/build.js` and commit `site/docs/` with it. `npm test` fails if `site/docs/` is out of date, a service has no page, or a docs link goes nowhere. The box at the top of each service page comes from `src/services/catalog.js`, which is also where the ⓘ hints in Settings come from.

## Publishing the image

Tag a version and push it, and GitHub builds and publishes `ghcr.io/<you>/signalbox`. [RELEASING.md](RELEASING.md) has the steps.

## Update

```sh
cd signalbox && git pull && docker compose up -d --build
```

People, settings, keys and requests are in the `signalbox-config` volume, so you keep them when you update or rebuild.

## The container's user

SignalBox runs as user and group `10001`. It isn't root, and it isn't `1000` either, because on most Linux servers that's the first real person's account, and the container would own files as you.

If you use the named volume, which is the default, you don't have to do anything. To use a folder instead (`- ./config:/config`), run `mkdir config && sudo chown 10001:10001 config` first. Your media is mounted read-only and only needs to be readable by everyone.

Version 0.3.0 and earlier ran as 1000. If you're upgrading from one of those and the config folder needs a new owner, the log gives you the exact command.

To use a different ID, add `user: "<uid>:<gid>"` to the service in `docker-compose.yml` and give that ID ownership of the config folder.

## Back up

**Settings → Backup** downloads one file with your people, services, settings and requests, locked with your password. You can restore it from the same page, or from a new server's first page. [Updates and backups](docs/updates-and-backups.md) has the details, and explains how to copy the settings by hand.

## Security notes

### Signing in

- Passwords are hashed with scrypt, and session tokens are only stored as hashes. After 5 wrong passwords, that name is locked out from that address for 15 minutes. Changing a password signs out that person's other devices.
- Every change has to come from SignalBox's own pages. It needs a custom header and a same-origin check, and the cookie is `SameSite=Lax` and `HttpOnly`. A strict Content Security Policy blocks inline scripts and styles.
- Members can't see downloads, settings, other people's lists, or any service address or key.
- The config file is written with `600` permissions.

### Remote access

- If SignalBox is behind a reverse proxy (Caddy, for example), set `SB_TRUST_PROXY=1`. It then uses the proxy's client IP for lockouts and marks cookies `Secure` over HTTPS. Don't set it if the port is exposed directly.
- You can give each service a **Remote address** under Settings → Services (say `https://sonarr.example.com` behind your reverse proxy). Open links use it when SignalBox is opened from outside your network. SignalBox itself always uses the LAN address.
- The QR code on a TV's pairing screen opens `/link?code=…` at the address the TV uses for SignalBox. If phones should open a different one (say the TV uses a LAN IP but you want your HTTPS name), set `SB_PUBLIC_URL=https://signalbox.example.com`.

### What it asks other sites for

- Notifications are off until someone turns them on for a device. They go through that browser's own push service (Apple, Google, Mozilla or Microsoft), encrypted for that device, and SignalBox won't send to any other address. A device stops getting them when it's signed out.
- For the Trending row, movies come through your own Radarr, and shows through Seerr or TMDB if you set those up. Otherwise SignalBox asks [TVmaze](https://www.tvmaze.com) (data under CC BY-SA) for this week's TV schedule every 6 hours. It only asks for the schedule and doesn't send your library. You can turn the row off under Settings → Requests.
- The movies and shows on a cast member's page come from TMDB, through Seerr or your own TMDB key. If you have neither, SignalBox asks [Wikidata](https://www.wikidata.org) when you open the page. It only sends that person's TMDB id, or their name if they came from TVmaze.
- Show casts and guest stars also come from Seerr or TMDB. If you have neither, SignalBox asks [TVmaze](https://www.tvmaze.com) (data under CC BY-SA) when you open a show or an episode, using that show's TheTVDB id. Your browser or TV loads the photos from TVmaze as well.
- SignalBox downloads each connected service's logo once from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) project and keeps it in the config volume. Browsers only load logos from SignalBox. If you set `SB_LOGOS=off`, it doesn't contact that site, and services show their first two letters. The logos remain their owners' trademarks.
- The icons on the Links card come from each site, through SignalBox (`SB_LOGOS=off` stops this too). Links added by people who aren't admins can only make the server contact public addresses. SignalBox checks that on every redirect, so nobody can use them to look around your network.

## Develop and test

```sh
npm test                           # end-to-end tests against pretend services (player tests need ffmpeg)
python3 tests/ui.py tests/out      # browser check + screenshots of the main pages (needs Playwright)
python3 tests/ui_player.py tests/out   # browser check: library, video, books, audio
python3 tests/ui_immich.py tests/out   # browser check: the Immich library
python3 tests/ui_tvimmich.py tests/out # browser check: Immich on the TV page
python3 tests/ui_push.py tests/out     # browser check: notifications
python3 tests/ui_offline.py tests/out  # browser check: offline downloads that stop and go on
python3 tests/ui_subs.py tests/out     # browser check: picture subtitles, timing and size (web, phone, TV page)
python3 tests/ui_lists.py tests/out    # browser check: collections and playlists, web and TV page
python3 tests/ui_categories.py tests/out    # browser check: categories, web and TV page
python3 tests/ui_together.py tests/out # browser check: watching together, two people at once (tests/roku/together.py: with a Roku)
python3 tests/ui_sleep.py tests/out    # browser check: the sleep timer, web and TV page (tests/roku/sleep.py: on a Roku)
python3 tests/ui_tvplaymenu.py tests/out # browser check: the player's settings on the TV page (tests/roku/playmenu.py: on a Roku)
python3 tests/ui_tv.py tests/out       # browser check: the TV page (ui_tvapps.py: the LG and Samsung apps)
python3 tests/ui_motion.py tests/out   # browser check: the small animations, and none with reduced motion on
python3 tests/ui_faces.py tests/out    # browser check: moving profile pictures, web and TV page (tests/roku/faces.py: on a Roku)
python3 tests/ui_polish.py tests/out   # browser check: going back keeps your place, finding a service, folded settings
node tests/dev.js                  # run against pretend services with sample people and requests
```

You need Node 22. There are no npm dependencies.

## License

SignalBox is free software under the **GNU Affero General Public License v3.0 or later** (see `LICENSE`). You can use, change and share it. If you share a changed version, or run one for other people over a network, you have to share your changes under the same license.

The viewer for VM screens is [noVNC](https://novnc.com), under the Mozilla Public License 2.0 (see `public/vendor/novnc/`).

The fonts are Exo 2 and Share Tech Mono, both under the SIL Open Font License (see `public/fonts/`).

If you find a security problem, please report it privately and not in a public issue. `SECURITY.md` explains how.
