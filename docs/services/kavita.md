# Kavita

Kavita is a server for manga, comics and ebooks. With it connected, you can see what you're reading on the dashboard and read it in SignalBox.

## Connect it

1. In Kavita, click your user (top right), open **User settings** and copy your **API key**. In newer versions it's under **Auth Keys**, and you can make a separate one for SignalBox there.
2. In SignalBox, open **Settings → Services → Books → Kavita**, enter its address (usually port `5000`), paste the key and press **Test and save**.

The **Reading** card shows what the account that owns the key is reading, how far along it is, and the newest series. If that account is an admin, the card also has the totals for the whole library. [Komga](/docs/services/komga/), [Grimmory](/docs/services/grimmory/) and [BookOrbit](/docs/services/bookorbit/) use the same card.

Covers come through SignalBox, so your browser never gets the key.

## Reading in SignalBox

Tap a cover, and the reader opens at the chapter Kavita says you're on.

In comics and manga, tap or click the right side of the page (or press →) to go forward and the left side to go back. You can also drag the slider at the bottom. For webtoons, try **Fit width**. The next two pages load ahead of time so you don't have to wait for them.

EPUBs show one chapter at a time. **A−** and **A+** change the text size, **Aa** switches between dark, sepia and light pages, and the list at the top jumps to a chapter. PDFs open in your browser's own PDF viewer.

SignalBox saves your place as you go. For comics, it also saves it in Kavita, so you can carry on in Kavita's own app.

For EPUBs and PDFs, the Kavita account needs permission to download (Kavita → **Users** → the user → **Download** role). SignalBox keeps a copy of each EPUB you open in its config folder, up to 1 GB, and deletes the oldest ones when it needs room.

## Docker Compose

If you don't have Kavita yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  kavita:
    image: jvmilazz0/kavita:latest
    container_name: kavita
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/kavita/config    # the right side has to stay like this
      - /mnt/media/books:/books
    ports:
      - 5000:5000
```

Once it's running, open `http://<server-ip>:5000`. Add your libraries from `/books`.
