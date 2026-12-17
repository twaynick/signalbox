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

Audiobooks come from [Audiobookshelf](/docs/services/audiobookshelf/) and play in SignalBox with chapters, playback speed, and a mini player that keeps going while you look around. Everyone's progress is saved separately.
