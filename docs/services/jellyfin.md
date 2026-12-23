# Jellyfin

1. In Jellyfin, go to **Dashboard → API Keys** and press **+**. Call it "SignalBox".
2. In SignalBox, open **Settings → Services → Watch → Jellyfin**, enter its address (usually port `8096`), paste the key and press **Test and save**.

**Now playing** then shows what people are watching on Jellyfin, with the poster, episode, quality and bandwidth, and whether it's Direct Play or Transcoding. New titles are in **Recently added**.

SignalBox matches Jellyfin users to people by name. If it gets one wrong, fix it in **Settings → People**. For everyone it can match, watch progress syncs both ways. [People and requests](/docs/people-and-requests/#watch-progress-from-plex-and-jellyfin) explains how that works.

If you have the Jellyfin Enhanced or KefinTweaks plugin, people also see their Jellyfin watchlist on their Watchlist here. Those plugins use Jellyfin's "liked" flag for it.

## Docker Compose

If you don't have Jellyfin yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  jellyfin:
    image: jellyfin/jellyfin:latest
    container_name: jellyfin
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - ./cache:/cache
      - /mnt/media:/media:ro
    ports:
      - 8096:8096
      - 7359:7359/udp    # lets apps on your network find it
    # Converting video on an Intel or AMD graphics chip:
    # devices:
    #   - /dev/dri:/dev/dri
```

Once it's running, open `http://<server-ip>:8096` and go through the setup wizard. When it asks for your folders, movies are in `/media/movies` and shows are in `/media/tv`.
