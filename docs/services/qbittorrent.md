# qBittorrent

## Connect it

1. In qBittorrent, open **Tools → Options → Web UI**. Make sure the Web UI is on, and note its port, username and password.
2. In SignalBox, open **Settings → Services → Downloads → qBittorrent**, enter the Web UI's address with that username and password, and press **Test and save**.

You can leave the username and password empty if SignalBox's IP is on qBittorrent's "Bypass authentication for clients in whitelisted IP subnets" list.

> If you start getting "answered 403", qBittorrent has banned SignalBox's address after too many wrong passwords. Wait for the ban to end or restart qBittorrent, then try again with the right password.

## Your downloads

Your torrents are on the **Downloads** card and page with everything else, and **Pause all** and **Resume all** work on them. Files that are being moved after they finish are under "Unpacking & moving", and finished torrents are in History.

On the Downloads page, you can pause a single torrent, move it to the top or remove it. To move torrents to the top, turn on **Torrent Queueing** in qBittorrent's options, under **BitTorrent**.

If you remove a torrent before it's finished, its files are deleted. If you remove a finished one from History, they're kept unless you tick the box to delete them too.

## Docker Compose

If you don't have qBittorrent yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  qbittorrent:
    image: lscr.io/linuxserver/qbittorrent:latest
    container_name: qbittorrent
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - WEBUI_PORT=8080
      - TORRENTING_PORT=6881
    volumes:
      - ./config:/config
      - /mnt/media/downloads:/downloads
    ports:
      - 8080:8080
      - 6881:6881
      - 6881:6881/udp
```

Once it's running, open `http://<server-ip>:8080`. Sign in as `admin` with the random password that `docker logs qbittorrent` shows. Set your own under **Tools → Options → WebUI**, or you'll get a new random one every restart.

To use a different web port, change `WEBUI_PORT` and both sides of `8080:8080`. qBittorrent won't load if they don't match.
