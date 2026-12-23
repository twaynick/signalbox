# Transmission

SignalBox works with every Transmission version from 2.x to 4.x.

In SignalBox, open **Settings → Services → Downloads → Transmission** and enter its RPC address, which is usually `http://<ip>:9091`. If it needs a login, use the `rpc-username` and `rpc-password` from its `settings.json`. Then press **Test and save**.

> If you get "answered 403", `rpc-whitelist-enabled` is probably on in Transmission. Add SignalBox's IP to `rpc-whitelist`.

Your torrents are on the Downloads card and page, with **Pause all**, **Resume all** and History. On the page you can also pause a single torrent, move it to the top or remove it.

If you remove a torrent before it's finished, its files are deleted. If you remove a finished one from History, they're kept unless you tick the box to delete them too.

## Docker Compose

If you don't have Transmission yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  transmission:
    image: lscr.io/linuxserver/transmission:latest
    container_name: transmission
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - USER=admin
      - PASS=change-me
    volumes:
      - ./config:/config
      - /mnt/media/downloads:/downloads
    ports:
      - 9091:9091
      - 51413:51413
      - 51413:51413/udp
```

Once it's running, open `http://<server-ip>:9091`. Sign in with the username and password from the file.
