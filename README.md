# SignalBox

A self-hosted control center for your homelab, in the neon card theme. One Docker container.

**v0.42.1 (make new Proxmox containers and VMs from the Servers card, apps for Android TV, Google TV, Fire TV, LG and Samsung plus a TV page for any TV browser, an alerts bell for admins, and the Roku app finds SignalBox on your network by itself; setup docs at [signalbox.site/docs](https://signalbox.site/docs/))**

New here? Start with the docs: [install](https://signalbox.site/docs/install/), [first setup](https://signalbox.site/docs/first-setup/) and [every service](https://signalbox.site/docs/services/).

- **First-run setup.** Create the admin account using a one-time code from the container log.
- **Services.** Connect Radarr, Sonarr, SABnzbd, qBittorrent, Jellyfin, Plex, Audiobookshelf, Seerr (or Overseerr / Jellyseerr), Pulsarr, Prowlarr, Bazarr, Emby, Tautulli, NZBGet, Transmission, Deluge, Lidarr, Navidrome, Immich, Pi-hole, AdGuard Home, Uptime Kuma, Proxmox VE, Docker (through a socket proxy), Portainer, Home Assistant, Paperless-ngx, Speedtest Tracker, Glances, Beszel, Syncthing, Tdarr, Nextcloud, Gluetun, Scrutiny, Gatus, Traefik, Nginx Proxy Manager, Vaultwarden, Kavita, Komga, Grimmory (BookLore), BookOrbit, Calibre-Web, Frigate, Unraid, TrueNAS, UniFi Network, Tailscale, Synology, Dockge, Komodo, rTorrent, ntfy, Mealie, FreshRSS, authentik, Kodi, Jellystat, Maintainerr, Storyteller, LazyLibrarian, autobrr, Ombi, JDownloader, PhotoPrism, FileBrowser, Seafile, Scrypted, Technitium DNS, OPNsense, pfSense, wg-easy, Caddy, Cloudflare Tunnels, Pangolin, Netdata, Healthchecks, Authelia, Pocket ID, CrowdSec, Tandoor, Karakeep, Linkwarden, Actual Budget, Gitea, Forgejo, n8n, Gotify, RomM and Minecraft servers. Each one is tested before it's saved, and keys never go back to the browser.
- **Dashboard.**
  - What's streaming on SignalBox, Plex, Jellyfin, Emby and Navidrome: server logo, episode, quality, Direct Play or Transcoding, paused, times under the bar, and total bandwidth
  - Downloads from every client (SABnzbd, NZBGet, qBittorrent, Transmission, Deluge), with pause/resume all, and buttons to pause, move up or remove a single download
  - Requests waiting on you
  - Recently added
  - What's coming up in the next 7 days
  - Books in progress
  - Health of every service
- **People.** One or more admins plus members. Each person has their own list. You can turn on auto-approve per person, or for everyone.
- **Built-in requests.** Search, then *Add to Watchlist*. Requests go straight to Radarr/Sonarr (after your OK for members), and no Seerr or Pulsarr is needed.
- **Watchlist.** Live progress for every item, plus the reason when something isn't moving:
  - Waiting for OK
  - Searching (and how often it re-checks)
  - Not out yet (with the release date)
  - Downloading % with time left
  - "3 of 8 ready"
  - Almost ready
  - Needs the admin (an import problem)
  - Not approved (with your reason)
  - Ready, with a pop-up when something finishes
- **Plex and Jellyfin watchlists too.** Each person's Plex watchlist (through Pulsarr, or straight from Plex for the account whose token is saved) and Jellyfin watchlist (when the Jellyfin Enhanced or KefinTweaks plugin is installed; they keep it as Jellyfin's "liked" flag) show on their Watchlist with the same live progress, marked with a small Plex or Jellyfin chip. Something on a watchlist that isn't in Radarr/Sonarr yet has a **Get it** button. SignalBox matches people by name; change it under Settings → People.
- **Watch progress in sync.** What you're halfway through in Plex or Jellyfin shows in Continue watching and on posters, and what you watch in SignalBox goes back to both. No extra service needed.
- **Indexers (Prowlarr).** A dashboard card with how many indexers work, which ones Prowlarr has paused and until when, its health warnings, and today's searches and grabs. **Test all indexers** says which failed and why.
- **Subtitles (Bazarr).** A dashboard card with how many movies and episodes are missing subtitles (and which), plus **Search for all missing**. Movie pages show the subtitles a movie has and the ones still missing; show pages say how many episodes are missing some, and season pages mark each one. Admins get **Find subtitles** in the ⋯ menu.
- **Plex this week (Tautulli).** Plays, hours and people for the last 7 days, a bar per day, who watched how much, the most watched show and movie, and the latest plays.
- **Home (Home Assistant).** Lights (tap to toggle, slide to dim, All lights off), locks and garage doors (unlocking and opening ask first), the thermostat (− and +) and camera snapshots.
- **Containers (Docker socket proxy and Portainer).** Every container on each host, unhealthy and stopped ones first, with Start, Stop and Restart (each asks first).
- **Hosts (Glances, Beszel)**, **Syncthing**, **Transcoding (Tdarr)** and **Nextcloud.** Every machine's CPU, memory, disks and temperature with down ones first; folders in sync and devices online with **Rescan all**; Tdarr's queue, space saved and live jobs; Nextcloud's users, files, free space and waiting app updates.
- **Internet speed (Speedtest Tracker)** and **Documents (Paperless-ngx).** The latest speed test with recent ones and **Run a test**; document count, the inbox and the latest documents.
- **Servers (Proxmox VE).** Each node's CPU, memory and disk, and every VM and container with **Start**, **Shut down** and **Reboot** (each asks once more before it acts). **Shell** and **Terminal** open a node's shell or a container's console right in SignalBox (WebSockets must pass through any reverse proxy in front of it). Some Proxmox versions don't let API tokens open terminals; for those, add an optional console sign-in in the Proxmox settings. Proxmox's self-signed certificate is trusted the first time you save it, and only that certificate after that.
- **Uptime (Uptime Kuma).** Every monitor, down ones first, with response time, 24-hour uptime and certificates that expire within two weeks.
- **Ad blocking (Pi-hole 6 and AdGuard Home).** Queries and blocked in the last 24 hours, together and per server, the most blocked domains, and **Pause for 5 min** / **Turn blocking back on** for both at once.
- **Photos (Immich).** Photos, videos, library size, disk use, background jobs, use per person and the latest uploads. The admin who connected it can open the whole library: browse, search, upload, make albums, favorite, archive and delete.
- **Music (Lidarr and Navidrome).** A dashboard card with artists, albums, how many tracks are on disk, missing albums (with **Search for missing albums**), what's coming out in the next 30 days, what's downloading, and Navidrome's newest albums. Navidrome listeners show in Now playing.
- **Emby.** Streams on Emby show in Now playing and new Emby titles in Recently added.
- **Seerr and Pulsarr on Requests.** Their requests show on the Requests page next to SignalBox's own, with live progress from Radarr/Sonarr, and the ones waiting for an OK can be approved or declined right there.

- **Library + video player:** movies and shows from Radarr/Sonarr, played straight from your media folders, with per-person resume and Continue watching. Movie, show and season pages are laid out like Plex: big artwork, one bright Play button, a cast row, a seasons row, episode lists with pictures, and a page for every episode with its guest stars. Admins get a ⋯ menu to make Radarr/Sonarr search again, re-read a title, or open it there, **Find releases**: search your indexers by hand and grab a specific release, such as a season pack, and **Delete files…** to free up space (sort the Library by **Biggest first** to see what takes the most).
- **Books + audiobook player:** your Audiobookshelf library, chapters, speed, a mini player that keeps going while you browse, and per-person progress.

- **Converting:** files a browser can't play are converted while they play (just the audio when that's enough), with Intel/AMD/NVIDIA hardware help where available.

- **Subtitles:** text subtitles inside your files and the ones Bazarr saves next to them, in the browser and on the TV.

- **Roku app:** your Watchlist, library and player on the TV, with captions, fast-forward previews and shared family TVs. See [roku/README.md](roku/README.md).
- **Android TV, Google TV, Fire TV, LG and Samsung apps,** plus a TV page at `/tv` for any TV with a browser. See [docs/other-tvs.md](docs/other-tvs.md); the apps' code is in `android/` and `tvapps/`.

Not in this version yet: audiobooks on the TV.

## Install on Proxmox (one script)

`deploy/proxmox/signalbox-lxc.sh` does the whole thing from the Proxmox host. It works like the community helper scripts:
- creates an unprivileged Debian LXC
- optionally passes in the Intel/AMD graphics chip and a read-only media folder
- installs Docker
- writes `/opt/signalbox/docker-compose.yml`
- starts SignalBox and prints the address and setup code

```sh
# on the Proxmox host, as root
bash -c "$(curl -fsSL https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh)"
```

Pick **Default Install** and it chooses everything itself, asking only for your media folder (and which storage to use, if you have more than one). Pick **Advanced Install** to go through every setting: container ID, hostname, disk, CPU, memory, storage, network, VLAN, DNS, port, graphics chip and so on. For no questions at all, set `YES=1` and any answers in front, like `CTID=120 MEDIA_DIR=/mnt/media YES=1 bash signalbox-lxc.sh`.

By default, the container's **Console** in Proxmox logs you in as root automatically, the way the Proxmox community scripts do; answer no to keep a password prompt, then set one with `pct exec <CTID> -- passwd`. Update later with `signalbox-update` in that Console, or `pct exec <CTID> -- signalbox-update` from the host.

## Install (any Docker host)

On the machine that will run it (any Docker host, such as the LXC):

```sh
git clone https://github.com/twaynick/signalbox.git
cd signalbox
docker compose up -d --build
docker logs signalbox          # shows the 8-digit setup code
```

Open `http://<server-ip>:1111`, enter the code, and create your admin account. You land on **Settings → Services**.

**Service addresses:** use the LAN IP (for example `http://192.168.1.20:7878`), not `localhost`. Inside the container, `localhost` means SignalBox itself.

Set `TZ` in `docker-compose.yml` to your time zone. Release dates and air times use it.

## Video playback

The player reads files straight from disk, so SignalBox needs to see your media folders (read-only):

1. In `docker-compose.yml`, uncomment the media line and point it at your media, e.g. `- /mnt/media:/media:ro`, then `docker compose up -d`.
2. In **Settings → Video playback**, say where each Radarr/Sonarr folder shows up inside SignalBox (Radarr's `/data/movies` → `/media/movies`, for example) and press **Save and check**. It finds a real file to prove it works.

SignalBox runs as its own user (ID `10001`) inside the container, so the files need to be readable by everyone (the usual `755` folders / `644` files are fine). If the check says it can't open a file, that's usually why.

Browsers play H.264/VP9/AV1 video with AAC/MP3/Opus/FLAC audio straight away. Anything else is converted while it plays:

- **Only the audio** (DTS, TrueHD, Dolby Digital in Chrome/Firefox): cheap, any CPU handles several at once.
- **The picture too** (XviD/AVI, 10-bit H.264, HEVC in browsers without it): heavy. In software, a 1080p stream takes roughly one CPU core.

### Hardware converting (Intel Quick Sync / AMD graphics)

Intel's Quick Sync hardware is used through VA-API (the `iHD` driver, included in the image). In SignalBox, pick **Intel / AMD graphics (VA-API)**.

**On a Proxmox LXC (unprivileged), from the Proxmox host:**

1. Check the host sees the chip: `ls -l /dev/dri` should list `renderD128` as a `c` (character) device.
2. Find the render group's number **inside** the LXC: `pct exec <CTID> -- getent group render | cut -d: -f3` (for example `993`).
3. Pass the device in: **CT → Resources → Add → Device Passthrough**, Device Path `/dev/dri/renderD128`, GID in CT = the number from step 2. Or from the shell: `pct set <CTID> -dev0 /dev/dri/renderD128,gid=<that number>`. Then restart the LXC.
4. Inside the LXC: `ls -l /dev/dri/renderD128` should show it owned by group `render`.

**In `docker-compose.yml`**, uncomment `devices` and `group_add`, using the same number:

```yaml
    devices:
      - /dev/dri/renderD128:/dev/dri/renderD128
    group_add:
      - "993"   # the render group number inside the LXC
```

Then `docker compose up -d`, and in **Settings → Video playback → Converting** pick *Intel / AMD graphics (VA-API)* and press **Test this method**. If the test fails, SignalBox keeps using software, so nothing breaks.

NVIDIA needs the NVIDIA Container Toolkit and an ffmpeg built with NVENC; the settings page shows whether this image's ffmpeg has it.

## Website (signalbox.site)

`site/` is a static site: home, the docs (`/docs/`), privacy policy (`/privacy/`) and terms of use (`/terms/`), the pages Roku's developer dashboard asks for. To host it on Cloudflare Pages:
1. **Create a Pages project** connected to this repo.
2. **Set the build:** no build command, and output directory `site`.
3. **Add the custom domain** `signalbox.site`.

The docs are written in Markdown in `docs/` (guides in `docs/*.md`, one page per service in `docs/services/<id>.md`). After editing them, run `node docs/build.js` and commit `site/docs/` with them; `npm test` fails if `site/docs/` is out of date, or if a service has no page or a docs link goes nowhere. The box at the top of each service page (what SignalBox shows, what you need, the port) comes from `src/services/catalog.js`, the same text as the ⓘ hints in Settings.

## Publishing the image

See [RELEASING.md](RELEASING.md): tag a version, push, and GitHub builds and publishes `ghcr.io/<you>/signalbox`.

## Update

```sh
cd signalbox && git pull && docker compose up -d --build
```

People, settings, keys and requests live in the `signalbox-config` volume, so updates and rebuilds keep them.

## The container's user

SignalBox runs as user and group `10001`, not root and not `1000`. On most Linux servers, `1000` is the first real person's account, so a container using it would own files as you. Things to know:

- **Named volume (the default):** nothing to do.
- **A folder instead** (`- ./config:/config`): run `mkdir config && sudo chown 10001:10001 config` first.
- **Media:** mounted read-only, and only needs to be readable by everyone (normal permissions).
- **Upgrading from 0.3.0 or earlier**, which ran as 1000: the log tells you if the config folder needs its owner changed, and gives the exact one-line command.
- **Want a different ID?** Add `user: "<uid>:<gid>"` to the service in `docker-compose.yml`, and give that ID ownership of the config folder.

## Back up

Everything is in one file, `/config/signalbox.json`, inside the volume:

```sh
docker cp signalbox:/config/signalbox.json ./signalbox-backup.json
```

It holds your service keys, so keep backups somewhere private (Proton Pass is fine for small files).

## Security notes

- Passwords are hashed with scrypt. Session tokens are stored only as hashes. After 5 wrong passwords, that name is locked out from that address for 15 minutes.
- Changing a password signs out that person's other devices.
- Every change has to come from SignalBox's own pages: it needs a custom header and a same-origin check, and the cookie is `SameSite=Lax` and `HttpOnly`. A strict Content Security Policy blocks inline scripts and styles.
- Members can't see downloads, settings, other people's lists, or any service address or key.
- The config file is written with `600` permissions.
- **Remote access:** if you put SignalBox behind a reverse proxy (Caddy, for example), set `SB_TRUST_PROXY=1`. That way it uses the proxy's client IP for lockouts and marks cookies `Secure` over HTTPS. Don't set it when the port is exposed directly.
- **Away from home:** give each service an optional **Remote address** under Settings → Services (say `https://sonarr.example.com` behind your reverse proxy). Open links use it when SignalBox is opened from outside your network. SignalBox itself keeps using the LAN address.
- **Scan to link:** the QR code on a TV's pairing screen opens `/link?code=…` at the address the TV uses to reach SignalBox. If phones should open a different address (say the TV uses a LAN IP but you want your HTTPS name), set `SB_PUBLIC_URL=https://signalbox.example.com`.
- **Trending row:** movies come through your own Radarr, and shows through Seerr or TMDB if you set those up. Otherwise SignalBox asks [TVmaze](https://www.tvmaze.com) (data under CC BY-SA) for this week's TV schedule every 6 hours. Only the schedule is asked for; your library isn't sent. Turn it off under Settings → Requests.
- **Cast pages:** the movies and shows on someone's page come from TMDB, through Seerr or your own TMDB key if you set one up. Otherwise SignalBox asks [Wikidata](https://www.wikidata.org) when you open the page. Only that person's TMDB id is sent, or their name if they came from TVmaze.
- **Show casts and guest stars:** these come from Seerr or TMDB the same way. Otherwise SignalBox asks [TVmaze](https://www.tvmaze.com) (data under CC BY-SA) when you open a show or an episode, using that show's TheTVDB id. Your browser or TV loads the photos from TVmaze as well.
- **Service logos:** SignalBox downloads each connected service's logo once from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) project and keeps it in the config volume. Browsers only ever load logos from SignalBox itself. To keep SignalBox from contacting that site, set `SB_LOGOS=off`; services then show their first two letters. The logos remain their owners' trademarks.
- **Link icons:** the icons on the Links card come straight from each site, through SignalBox (`SB_LOGOS=off` stops this too). Links added by people who aren't admins can only make the server contact public addresses, checked on every redirect, so they can't be used to look around your network.

## Develop and test

```sh
npm test                           # end-to-end tests against pretend services (player tests need ffmpeg)
python3 tests/ui.py tests/out      # browser check + screenshots, stage 1 (needs Playwright)
python3 tests/ui_player.py tests/out   # browser check: library, video, books, audio
python3 tests/ui_immich.py tests/out   # browser check: the Immich library
node tests/dev.js                  # run against pretend services with sample people and requests
```

There are no npm dependencies. It needs Node 22.

## License

SignalBox is free software under the **GNU Affero General Public License v3.0 or later** (see `LICENSE`). You can use, change and share it. If you share a changed version, or run one for other people over a network, you have to share your changes under the same license.

Fonts: Exo 2 and Share Tech Mono, both under the SIL Open Font License (see `public/fonts/`).

Security problems: see `SECURITY.md`. Please report them privately, not in a public issue.
