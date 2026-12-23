# rTorrent

rTorrent doesn't have its own web page, so you probably run it behind ruTorrent, Flood or a web server that passes its XML-RPC through. SignalBox needs the address of that XML-RPC endpoint.

## Connect it

1. Find the endpoint's address. It usually ends in `/RPC2`, like `http://192.168.1.20:8000/RPC2`. SignalBox adds `/RPC2` if you leave it off.
2. In SignalBox, open **Settings → Services → Downloads → rTorrent** and enter it.
3. If the web server asks for a username and password, enter those too. If not, leave them empty.
4. Press **Test and save**. The test shows rTorrent's version.

If the test says nothing answers XML-RPC, the endpoint isn't available at that address. With ruTorrent, it's often at `/RPC2` on the same web server. Some images, like crazy-max/rtorrent-rutorrent, put it on a separate port.

## Your downloads

rTorrent's torrents are on the **Downloads** card and page with your other clients, including their speed and time left, and finished ones are in the history. The pause button there pauses and resumes rTorrent along with everything else.

You can also pause or remove a single torrent. rTorrent doesn't delete the files when you remove one, so you have to delete those from the disk yourself.

## Docker Compose

If you don't have rTorrent yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. This one comes with ruTorrent, so you get a web page too.

```yaml
services:
  rtorrent:
    image: crazymax/rtorrent-rutorrent:latest
    container_name: rtorrent
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./data:/data
      - ./passwd:/passwd
      - /mnt/media/downloads:/downloads
    ports:
      - 8000:8000        # XML-RPC, the one SignalBox uses
      - 8080:8080        # ruTorrent's web page
      - 50000:50000      # torrents
      - 6881:6881/udp    # DHT
    ulimits:
      nproc: 65535
      nofile:
        soft: 32000
        hard: 40000
```

Open ruTorrent at `http://<server-ip>:8080`. In SignalBox, use `http://<server-ip>:8000`.

> Neither port asks for a password until you give it one, and anyone who can reach port 8000 can control rTorrent. To add a sign-in, put a line made with `htpasswd -Bbn yourname yourpassword` in `passwd/rpc.htpasswd` (for port 8000) and `passwd/rutorrent.htpasswd` (for the web page), then restart the container.
