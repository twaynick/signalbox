# Trailarr

Trailarr downloads a trailer for everything in Radarr and Sonarr and saves it next to the movie or show. SignalBox plays those like any other video, so the **Trailer** button works right away on the web and on every TV. That includes Roku, which can't play YouTube itself.

## Connect it

1. Install Trailarr and connect it to Radarr and Sonarr. It walks you through that the first time. It's usually on port `7889`.
2. In Trailarr, go to **Settings → About** and copy the **API Key**.
3. In SignalBox, open **Settings → Services → Library → Trailarr**, enter its address, paste the key and press **Test and save**.

Trailarr has to see your media folders at the same paths as Radarr and Sonarr, or the trailers end up in the wrong place. If those run in Docker, give Trailarr the same folder mappings.

## Getting trailers

If you press **Trailer** on a Roku and there isn't one yet, SignalBox asks Trailarr for it. The TV waits while it downloads, usually for less than a minute, and then plays it. Everyone else has it after that too. Admins can also use **Get the trailer (Trailarr)** in the ⋯ menu on a movie or show page.

SignalBox uses the Trailarr profile that's turned on for movies, or for shows, and has the highest priority. If you've only set one up for movies, add one for shows under **Trailarr → Settings → Profiles**.

The **Trailers** card on the dashboard shows how many of your movies and shows have a trailer and what's downloading. If one keeps failing, it's listed with Trailarr's reason.

Trailarr can't help with things you haven't added yet, because they aren't in Radarr or Sonarr. Those trailers still come from YouTube, and the [video playback guide](/docs/video-playback/) explains how.

## Docker Compose

If you don't have Trailarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  trailarr:
    image: nandyalu/trailarr:latest
    container_name: trailarr
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/movies:/movies   # the same as in Radarr
      - /mnt/media/tv:/tv           # the same as in Sonarr
    ports:
      - 7889:7889
```

Once it's running, open `http://<server-ip>:7889`.
