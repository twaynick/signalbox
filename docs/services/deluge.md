# Deluge

SignalBox connects to Deluge through its Web UI, which has to be running. It's usually on port `8112`. You need its password, which you set under **Preferences → Interface → Password**. There isn't a username.

In SignalBox, open **Settings → Services → Downloads → Deluge**, enter the Web UI's address and password, and press **Test and save**. If the Web UI isn't connected to a Deluge daemon yet, SignalBox connects it to the first one it knows about.

Your torrents are then on the Downloads card and page, with **Pause all**, **Resume all** and History. On the page you can also pause a single torrent, move it to the top or remove it.

If you remove a torrent before it's finished, its files are deleted. If you remove a finished one from History, they're kept unless you tick the box to delete them too.

## Docker Compose

If you don't have Deluge yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  deluge:
    image: lscr.io/linuxserver/deluge:latest
    container_name: deluge
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/downloads:/downloads
    ports:
      - 8112:8112
      - 6881:6881
      - 6881:6881/udp
```

Once it's running, open `http://<server-ip>:8112`. The first password is `deluge`, so change it under **Preferences → Interface**.
