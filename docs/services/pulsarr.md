# Pulsarr

Pulsarr watches everyone's Plex watchlists and sends what's on them to Radarr and Sonarr. With it connected, people also see their Plex watchlist on their Watchlist in SignalBox, and how each title is coming along.

1. In Pulsarr, go to **System → API keys** and press **Create key**.
2. In SignalBox, open **Settings → Services → Requests → Pulsarr**, enter its address (usually port `3003`), paste the key and press **Test and save**.

SignalBox matches Plex users to people by name. If it gets one wrong, change it in **Settings → People**.

Pulsarr's requests are on the **Requests** page too, and you can approve or decline the ones that are waiting.

## Docker Compose

If you don't have Pulsarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  pulsarr:
    image: lakker/pulsarr:latest
    container_name: pulsarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./data:/app/data
    ports:
      - 3003:3003
```

Once it's running, open `http://<server-ip>:3003`.
