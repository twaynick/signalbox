# Plex

## Connect it

You need your Plex token first.

1. Open any movie in Plex's web app and choose **⋯ → Get Info → View XML**. In the address of the page that opens, copy everything after `X-Plex-Token=`.
2. In SignalBox, open **Settings → Services → Watch → Plex**, enter the server's address (usually `http://<ip>:32400`), paste the token and press **Test and save**.

> Anyone with that token can use your Plex account. SignalBox keeps it on the server and never sends it to a browser or a TV.

## What SignalBox does with it

**Now playing** shows what people are streaming from Plex, whether it's Direct Play or Transcoding, and how much bandwidth it takes. Music is there too, with the album cover, artist and album. New titles are in **Recently added**.

To stop someone's stream, press the ✕ next to it. You can add a message, and they see it when the stream ends. Plex only allows this if the server's owner has Plex Pass, and the token has to be the owner's.

What you started in Plex is in Continue watching here, and what you watch in SignalBox goes back to Plex. This works for your account right away. Other people have to connect their Plex account first, and [People and requests](/docs/people-and-requests/#watch-progress-from-plex-and-jellyfin) explains how.

If Plex has a theme for a show, it plays quietly on [the show's page](/docs/video-playback/#theme-music) here too.

You also see your Plex watchlist on your Watchlist in SignalBox. The token only covers one account, so to get everyone's watchlist, connect [Pulsarr](/docs/services/pulsarr/). For play history and stats, connect [Tautulli](/docs/services/tautulli/).

## Docker Compose

If you don't have Plex yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  plex:
    image: plexinc/pms-docker:latest
    container_name: plex
    restart: unless-stopped
    network_mode: host
    environment:
      - TZ=Etc/UTC
      - PLEX_UID=1000
      - PLEX_GID=1000
      - PLEX_CLAIM=claim-paste-yours-here
    volumes:
      - ./config:/config
      - ./transcode:/transcode
      - /mnt/media:/data:ro
    # Converting video on an Intel or AMD graphics chip:
    # devices:
    #   - /dev/dri:/dev/dri
```

The claim connects the new server to your Plex account. Get one at [plex.tv/claim](https://www.plex.tv/claim/) right before you start the container, because it only lasts 4 minutes.

Once it's running, open `http://<server-ip>:32400/web`. When it asks for your folders, movies are in `/data/movies` and shows are in `/data/tv`.
