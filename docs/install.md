# Install

SignalBox is one Docker container that uses around 200 MB of memory when nobody's doing anything. It needs more CPU while it converts video, unless you have a graphics chip that can do that work. [Video playback](/docs/video-playback/) covers that part.

## On Proxmox

There's a script that sets everything up. Run it on the Proxmox host as root:

```sh
bash -c "$(curl -fsSL https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh)"
```

It creates an unprivileged Debian LXC, installs Docker inside it and starts SignalBox. If you've used the Proxmox community scripts before, it'll look familiar.

On the first screen, pick **Default Install** unless you know you want to change something. It only asks for your media folder, plus which storage to use if you have more than one. **Advanced Install** lets you set the container ID, hostname, disk, CPU cores, memory, storage, network, time zone, port, graphics chip and so on. The defaults are already filled in, and Back returns to the previous screen.

The media folder is wherever your movies and shows are on the host. SignalBox gets read-only access to it so it can play them. You can leave it blank for now and add it later. If the host has an Intel or AMD graphics chip, the script passes that through too, for converting video.

When the script finishes, it shows the address to open and your **setup code**. The [first setup](/docs/first-setup/) page picks up from there. If it fails partway, you'll see the error, and it offers to delete the unfinished container so you can try again.

To update later, type `signalbox-update` in the container's Console, or run `pct exec <CTID> -- signalbox-update` on the host.

### Without the questions

You can set the answers ahead of time. `YES=1` skips any questions that are left:

```sh
curl -fsSLO https://raw.githubusercontent.com/twaynick/signalbox/main/deploy/proxmox/signalbox-lxc.sh
CTID=120 MEDIA_DIR=/mnt/media YES=1 bash signalbox-lxc.sh
```

All the names you can use are listed at the top of the script.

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

`security_opt` and `cap_drop` take away Linux permissions that SignalBox never uses. It runs without those lines too, but I'd leave them in.

Start the container and look in its log for your setup code:

```sh
docker compose up -d
docker logs signalbox
```

Then open `http://<server-ip>:1111` and continue with the [first setup](/docs/first-setup/).

## Where your settings live

People, settings, requests and service keys are all in one file, `/config/signalbox.json`, in the `signalbox-config` volume. Updating or rebuilding the container leaves it alone. To back it up, see [Updates and backups](/docs/updates-and-backups/).

SignalBox runs as user `10001` inside the container, not as root. That doesn't matter if you use the named volume above. If you want to use a folder instead (`./config:/config`), give it to that user first, or SignalBox won't be able to write to it:

```sh
mkdir config && sudo chown 10001:10001 config
```
