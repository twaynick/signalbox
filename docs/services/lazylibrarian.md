# LazyLibrarian

LazyLibrarian does for books what Radarr does for movies.

In LazyLibrarian, open **Config → Interface**, turn on the API and generate a key. Then open **Settings → Services → Books → LazyLibrarian** in SignalBox, enter its address (usually port `5299`), paste the key and press **Test and save**.

The **Wanted books** card lists the books you're still waiting for and how many are snatched. **Search for all wanted** looks for all of them.

LazyLibrarian only accepts its key as part of the web address. SignalBox makes those requests from the server, so the key doesn't show up in your browser.

## Docker Compose

If you don't have LazyLibrarian yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  lazylibrarian:
    image: lscr.io/linuxserver/lazylibrarian:latest
    container_name: lazylibrarian
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/books:/books
      - /mnt/media/downloads:/downloads
    ports:
      - 5299:5299
```

Once it's running, open `http://<server-ip>:5299`.
