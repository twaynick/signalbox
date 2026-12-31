# Sonarr

Sonarr finds and downloads your TV shows. SignalBox needs it for show requests, the show library, playing episodes, and progress like "3 of 8 ready" on your Watchlist.

## Connect it

1. In Sonarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Sonarr**.
3. Enter Sonarr's address, like `http://192.168.1.20:8989`, paste the key and press **Test and save**. If Sonarr has a URL base like `/sonarr`, include it in the address.
4. Go to **Settings → Requests** and choose the quality profile, the root folder and which episodes to get for a new show (everything, only new episodes, just the first season and so on).

## Requests and the library

People request shows the same way as movies, and their Watchlist counts the episodes as they come in.

Each show and season has its own page in the library, with pictures for the episodes. If a season isn't in the season picker, there aren't any files for it yet.

Admins have a ⋯ menu to search again, or to delete files: the episodes you tick, a whole season or the whole show. An episode's own page can delete just that one. **Find releases** in that menu lets you pick a season pack or a single episode by hand.

On the dashboard, **Coming up** shows what's airing over the next 7 days, and new episodes are in **Recently added** once Sonarr has imported them.

## When an import gets stuck

If Sonarr can't tell which episode a file is, or doesn't trust the match, the download waits with **Needs a manual import**. Open **Downloads** and press **Fix**. For each file you can see which episode Sonarr thinks it is, and pick the show, season and episode yourself if that's wrong. Tick the ones you want and press **Import**. A file with two episodes in it can go in as both.

The rest works like it does for [Radarr](/docs/services/radarr/), including removing a bad download and seeing Sonarr's own warnings on the Downloads page.

## Docker Compose

If you don't have Sonarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  sonarr:
    image: lscr.io/linuxserver/sonarr:latest
    container_name: sonarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/tv:/tv
      - /mnt/media/downloads:/downloads
    ports:
      - 8989:8989
```

Once it's running, open `http://<server-ip>:8989`. Use `/tv` as the root folder.
