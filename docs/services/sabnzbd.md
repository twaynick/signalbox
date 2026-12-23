# SABnzbd

## Connect it

1. In SABnzbd, go to **Config → General → Security** and copy the **API Key**. The NZB key is right below it, so make sure you get the right one.
2. In SignalBox, open **Settings → Services → Downloads → SABnzbd**, enter its address (often port `8080`), paste the key and press **Test and save**.

## Your downloads

They're on the dashboard's **Downloads** card and on the Downloads page, with the speed and time left. Anything SABnzbd is unpacking or repairing is under "Unpacking & moving". People can also follow the progress of what they asked for on their Watchlist.

**Pause all** and **Resume all** work on everything. On the Downloads page, you can also pause a single download, move it to the top or remove it, and **Select** removes several at once. Removing a download deletes what's there so far. If Radarr or Sonarr asked for it, you can choose **Remove and find another**. They then block that release and look for a different one.

If a download is stuck unpacking, use its stop button. You can download a failed one again from History.

The page also shows your free disk space and how much data you've used today and this month. If you've set a maximum line speed in SABnzbd (under **Config → General → Speed**), there are buttons for 100%, 50% and 25% speed.

## Docker Compose

If you don't have SABnzbd yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  sabnzbd:
    image: lscr.io/linuxserver/sabnzbd:latest
    container_name: sabnzbd
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/downloads:/downloads
    ports:
      - 8080:8080
```

Once it's running, open `http://<server-ip>:8080` and go through the short setup wizard. Afterwards, go to **Config → Folders** and set the completed folder to `/downloads`, so Radarr and Sonarr can find what it finishes.
