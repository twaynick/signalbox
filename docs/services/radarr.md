# Radarr

Radarr finds and downloads your movies. SignalBox needs it for movie requests, the movie library, the video player and the progress on everyone's Watchlist, so connect it early.

## Connect it

1. In Radarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Radarr**.
3. Enter Radarr's address, like `http://192.168.1.20:7878`, paste the key and press **Test and save**. If Radarr has a URL base like `/radarr`, include it: `http://192.168.1.20:7878/radarr`.
4. Go to **Settings → Requests** and pick the quality profile and root folder for new movies.

To play movies in the browser, SignalBox also has to be able to read the files. [Video playback](/docs/video-playback/) explains how to set that up.

## Requests and the library

When someone finds a movie and presses **Add to Watchlist**, SignalBox sends it to Radarr. If they're a member, you have to approve it first.

Every movie in Radarr is in SignalBox's library, with its poster, cast, a **More like this** row and the player. **Coming up** and **Recently added** on the dashboard use Radarr as well.

Admins have a ⋯ menu on each movie to search for it again, have Radarr re-read the files, delete the files or open the movie in Radarr. **Find releases** is there too, for looking through your indexers and picking a release yourself.

## When an import gets stuck

Sometimes Radarr downloads a movie and then isn't sure what to do with it, so it waits for you. SignalBox says **Needs a manual import** when that happens. Open **Downloads** and press **Fix** next to it.

You'll see the video files in the download, which movie Radarr thinks they are, and what bothered it. If the movie is right, press **Import**. If it's wrong or empty, choose the movie yourself first. It has to be in Radarr already. When you already have a file for that movie, SignalBox tells you, because the new one takes its place.

If the download is no good, press **Remove it instead**. That deletes the downloaded files, and you can have Radarr block that release and look for another one.

Radarr's own warnings, like an indexer that stopped working or a root folder it can't find, are further down the same page. They're under the bell too.

## Docker Compose

If you don't have Radarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  radarr:
    image: lscr.io/linuxserver/radarr:latest
    container_name: radarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/movies:/movies
      - /mnt/media/downloads:/downloads
    ports:
      - 7878:7878
```

Once it's running, open `http://<server-ip>:7878`. Use `/movies` as the root folder.
