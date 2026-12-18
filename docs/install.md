# Install

SignalBox is one Docker container. Sitting idle it uses around 200 MB of memory. Converting video while someone's watching takes more CPU, or a graphics chip if you have one (more on that in [video playback](/docs/video-playback/)).

## On Proxmox

If you run Proxmox, there's a script that does everything for you. Run this on the Proxmox host as root:

```sh
bash -c "$(curl -fsSL https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh)"
```

It makes an unprivileged Debian LXC, installs Docker in it and starts SignalBox. You can just press Enter through the questions to take the defaults. It'll ask about:
- the container ID, hostname, CPU cores, memory, disk, storage, network bridge and IP (DHCP unless you say otherwise)
- your time zone, which is used for release dates and air times
- whether to pass in your Intel or AMD graphics chip for converting video
- a media folder on the host for the video player (it's mounted read-only, and you can leave it blank for now)
- whether the container's Console in Proxmox should log you straight in as root

When it's done it prints the address to open and your **setup code**. Head to the [first setup](/docs/first-setup/) from there.

Updating later is one command: type `signalbox-update` in the container's Console, or run `pct exec <CTID> -- signalbox-update` from the host.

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
