# Lidarr

1. In Lidarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Music → Lidarr**, enter its address (usually port `8686`), paste the key and press **Test and save**.

The **Music** card shows how many artists, albums and tracks you have on disk, and what's downloading right now. It also lists the albums you're missing, with a **Search for missing albums** button, and anything coming out in the next 30 days.

While Lidarr is importing an album, it's under "Unpacking & moving" on the Downloads page.

## Docker Compose

If you don't have Lidarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  lidarr:
    image: lscr.io/linuxserver/lidarr:latest
    container_name: lidarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/music:/music
      - /mnt/media/downloads:/downloads
    ports:
      - 8686:8686
```

Once it's running, open `http://<server-ip>:8686`. Use `/music` as the root folder.
