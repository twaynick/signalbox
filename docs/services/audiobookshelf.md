# Audiobookshelf

With Audiobookshelf connected, you can listen to your audiobooks in SignalBox, on the web or on a TV.

## Connect it

1. In Audiobookshelf, go to **Settings → API Keys → Add**. Older versions don't have that page. There, go to **Settings → Users**, pick your user and copy the **API token**.
2. In SignalBox, open **Settings → Services → Books → Audiobookshelf**, enter its address (usually port `13378`), paste the key and press **Test and save**.

## Listening

The **Books** page has your whole library, with covers, authors, narrators and chapters. In the player you can jump between chapters and change the speed, and a small version of it stays on screen while you use the rest of SignalBox. Everyone's progress is saved separately. The dashboard also has a card for **Books in progress**.

## On your TV

**Books** is in the menu of the Roku app and the [other TV apps](/docs/other-tvs/) too, and you can find books through their search. If you start one on your phone, it's under **Continue listening** on the TV at the same spot. It works the other way around as well.

The book keeps playing while you look around. **Play/Pause** on the remote pauses it, and rewind and fast forward skip 30 seconds. If your remote doesn't have those buttons, use the ones on the book's page. You can pick a chapter or change the speed there too.

A Roku can't speed up audio by itself. At any speed other than normal, your server converts the book while you listen, and it does the same for files a TV can't play, like Opus. It's very little work for the server.

The audio goes through SignalBox, so your Audiobookshelf key never leaves the server.

## Docker Compose

If you don't have Audiobookshelf yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  audiobookshelf:
    image: ghcr.io/advplyr/audiobookshelf:latest
    container_name: audiobookshelf
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - ./metadata:/metadata
      - /mnt/media/audiobooks:/audiobooks
      - /mnt/media/podcasts:/podcasts
    ports:
      - 13378:80
```

Once it's running, open `http://<server-ip>:13378`.
