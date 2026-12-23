# Syncthing

1. In Syncthing's web GUI, go to **Actions → Settings → General** and copy the **API Key**.
2. In SignalBox, open **Settings → Services → Files → Syncthing**, enter the GUI's address (usually port `8384`), paste the key and press **Test and save**.

> SignalBox may not be able to reach Syncthing at first, because its GUI often only listens on `127.0.0.1`. Change the GUI listen address to `0.0.0.0:8384` under **Settings → GUI**, and keep a GUI password set.

On the **Syncthing** card, each folder is up to date, syncing (with a percentage and how much is left), paused, or in trouble. You can see which devices are connected, and **Rescan all** checks every folder for changes.

Each Syncthing install is separate. SignalBox shows the one you connected and the devices it shares with.

## Docker Compose

If you don't have Syncthing yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  syncthing:
    image: lscr.io/linuxserver/syncthing:latest
    container_name: syncthing
    hostname: syncthing
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/sync:/data1    # the folder you want to sync
    ports:
      - 8384:8384
      - 22000:22000/tcp
      - 22000:22000/udp
      - 21027:21027/udp
```

Once it's running, open `http://<server-ip>:8384`. There's no password at first, so set one under **Actions → Settings → GUI**.
