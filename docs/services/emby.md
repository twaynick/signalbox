# Emby

1. In Emby, go to **Settings → Advanced → API Keys → New API Key** and call it "SignalBox".
2. In SignalBox, open **Settings → Services → Watch → Emby**, enter its address (usually port `8096`), paste the key and press **Test and save**.

Whatever people are watching on Emby then shows in **Now playing**, and new titles show in **Recently added**. Music is listed too.

To stop someone's stream, press the ✕ next to it. Emby passes this on to the app, so there's no ✕ for apps that don't take commands.

## Docker Compose

If you don't have Emby yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  emby:
    image: emby/embyserver:latest
    container_name: emby
    restart: unless-stopped
    environment:
      - UID=1000
      - GID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media:/media:ro
    ports:
      - 8096:8096
    # Converting video on an Intel or AMD graphics chip:
    # devices:
    #   - /dev/dri:/dev/dri
```

Once it's running, open `http://<server-ip>:8096` and go through the setup wizard. When it asks for your folders, movies are in `/media/movies` and shows are in `/media/tv`.
