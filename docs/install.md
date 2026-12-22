# Install

SignalBox is one Docker container. Sitting idle it uses around 200 MB of memory. Converting video while someone's watching takes more CPU, or a graphics chip if you have one (more on that in [video playback](/docs/video-playback/)).

## On Proxmox

If you run Proxmox, there's a script that does everything for you. Run this on the Proxmox host as root:

```sh
bash -c "$(curl -fsSL https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh)"
```

It makes an unprivileged Debian LXC, installs Docker in it and starts SignalBox. If you've used the Proxmox community scripts, it'll look familiar. The first screen gives you two choices:
- **Default Install** picks sensible settings and gets on with it. It only asks for your media folder, and which storage to use if you have more than one.
- **Advanced Install** goes through every setting: container ID, hostname, disk, CPU cores, memory, storage, network, time zone, port, graphics chip and so on. Each one starts with a good default, and Back takes you to the screen before.

The media folder is the one on the host with your movies and shows, for the video player. It's mounted read-only, and you can leave it blank for now. If you have an Intel or AMD graphics chip, it's passed in for converting video.

When it's done it shows the address to open and your **setup code**. Head to the [first setup](/docs/first-setup/) from there.

If something goes wrong partway, it shows you the error and offers to remove the half-made container so you can start fresh.

Updating later is one command: type `signalbox-update` in the container's Console, or run `pct exec <CTID> -- signalbox-update` from the host.

### Without the questions

You can give any answer up front, and `YES=1` skips the rest:

```sh
curl -fsSLO https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh
CTID=120 MEDIA_DIR=/mnt/media YES=1 bash signalbox-lxc.sh
```

The top of the script lists every name you can set.

## On any other Docker machine

Make an empty folder and save this in it as `docker-compose.yml`:

```yaml
services:
  signalbox:
    image: ghcr.io/twaynick/signalbox:latest
    container_name: signalbox
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    ports:
      - "1111:1111"
    environment:
      - TZ=America/Chicago     # your time zone
    volumes:
      - signalbox-config:/config
      # - /mnt/media:/media:ro  # for the video player (read-only)

volumes:
  signalbox-config:
```

The `security_opt` and `cap_drop` lines take away Linux powers SignalBox never uses. You can leave them out, but there's no reason to.

Start it, then check the log for your setup code:

```sh
docker compose up -d
docker logs signalbox
```

Now open `http://<server-ip>:1111` and carry on with the [first setup](/docs/first-setup/).

## Where your settings live

Everything SignalBox remembers (people, settings, requests and service keys) is in a single file, `/config/signalbox.json`, inside the `signalbox-config` volume. Updating or rebuilding the container doesn't touch it. [Updates and backups](/docs/updates-and-backups/) covers how to copy it somewhere safe.

Inside the container SignalBox runs as user `10001`, not root. If you use the named volume above you don't need to think about this. If you'd rather use a folder (`./config:/config`), hand it to that user first or SignalBox won't be able to write to it:

```sh
mkdir config && sudo chown 10001:10001 config
```
