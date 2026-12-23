# Bazarr

Bazarr finds subtitles for your movies and shows. SignalBox can show you what's still missing and tell Bazarr to go looking.

1. In Bazarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Bazarr**, enter its address (usually port `6767`), paste the key and press **Test and save**.

The dashboard gets a **Subtitles** card with how many movies and episodes don't have subtitles yet, and which ones. **Search for all missing** looks for all of them.

You'll also see this on the pages themselves. A movie lists the subtitles it has and the ones it's missing. A show says how many of its episodes are missing some, and the season page marks which. Admins have **Find subtitles** in the ⋯ menu.

## Docker Compose

If you don't have Bazarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  bazarr:
    image: lscr.io/linuxserver/bazarr:latest
    container_name: bazarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/movies:/movies
      - /mnt/media/tv:/tv
    ports:
      - 6767:6767
```

Once it's running, open `http://<server-ip>:6767`. The two media lines have to match the ones in Radarr and Sonarr, because Bazarr needs to see your files at the same paths.
