# Audiobookshelf

With Audiobookshelf connected, you can listen to your audiobooks in SignalBox, on the web or on a TV.

## Connect it

1. In Audiobookshelf, go to **Settings → API Keys → Add**. Older versions don't have that page. There, go to **Settings → Users**, pick your user and copy the **API token**.
2. In SignalBox, open **Settings → Services → Books → Audiobookshelf**, enter its address (usually port `13378`), paste the key and press **Test and save**.

## Listening

The **Books** page has your whole library, with covers, authors, narrators and chapters. A small player stays at the bottom of the screen while you use the rest of SignalBox. Tap the cover in it to open the whole page for the book.

The progress bar covers the chapter you're in, and the time left in the book is next to it. If a book has no chapters, the bar covers all of it. The big page also has the chapter list, bookmarks, the speed (from 0.5× to 3×), how far the skip buttons go, and a sleep timer that stops after some minutes or at the end of the chapter. If you jump somewhere by accident, a button takes you back. After a break, the book starts a few seconds earlier so you can pick up the thread.

If a book is part of a series, the other books are at the bottom of its page. When you get to the end of one, the next one you haven't finished starts by itself after ten seconds, unless you press **Not now**. If your phone is locked, it starts right away, because a phone doesn't let a page wait in the background. SignalBox goes by the numbers in the series, so a book without a number isn't picked. A sleep timer set to the end of the chapter stops there, also when it's the last chapter. You can turn this off under **Account → Playback**, for the web and your TVs at once.

**Mark as finished** on the book's page is for books you've already read somewhere else.

On a computer, the space bar plays and pauses, the left and right arrows skip, and **B** adds a bookmark.

## Your progress in both places

Start a book in the Audiobookshelf app and it's under **Continue listening** in SignalBox, at the same spot. It works the other way around too, and for books you've finished. SignalBox looks when you open a page with books on it, and every two minutes in between. When both have a different spot, the newest one counts. Bookmarks are shared as well.

This is for one person, because the key you connected belongs to one Audiobookshelf account. SignalBox gives it to the first admin. If it's somebody else's account, go to **Settings → People**, open the part with Plex, Jellyfin and Audiobookshelf under their name, and pick **Audiobookshelf account of the saved key**. You can turn it off there too. Everyone else's spot and bookmarks are kept in SignalBox, separately for each person.

## On your TV

**Books** is in the menu of the Roku app and the [other TV apps](/docs/other-tvs/) too, and you can find books through their search. If you start one on your phone, it's under **Continue listening** on the TV at the same spot. It works the other way around as well.

The book keeps playing while you look around. **Play/Pause** on the remote pauses it, and rewind and fast forward skip 30 seconds. The bar on the book's page is for the chapter you're in there too. If your remote doesn't have those buttons, use the ones on the book's page. You can pick a chapter or change the speed there too. At the end, the TV goes straight on to the next book in the series.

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
