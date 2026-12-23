# NZBGet

1. In NZBGet, go to **Settings → Security** and find **ControlUsername** and **ControlPassword**. You can also use **RestrictedUsername** and **RestrictedPassword**.
2. In SignalBox, open **Settings → Services → Downloads → NZBGet**, enter its address (usually port `6789`) with that username and password, and press **Test and save**.

NZBGet's downloads are on the Downloads card and page, together with SABnzbd's and your torrents. You can pause or resume everything with **Pause all** and **Resume all**, see how far along unpacking and repairing is, and check how much data you've used. If something failed, History says why, like "Repair failed".

On the Downloads page, you can also pause a single download, move it to the top or remove it. If one is stuck unpacking, you can stop it, and you can download a failed one again from History.

## Docker Compose

If you don't have NZBGet yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  nzbget:
    image: lscr.io/linuxserver/nzbget:latest
    container_name: nzbget
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - NZBGET_USER=nzbget
      - NZBGET_PASS=change-me
    volumes:
      - ./config:/config
      - /mnt/media/downloads:/downloads
    ports:
      - 6789:6789
```

Once it's running, open `http://<server-ip>:6789`. Sign in with the username and password from the file.
