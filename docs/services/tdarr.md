# Tdarr

Tdarr transcodes and health-checks your library in the background. SignalBox shows how far it has gotten.

In SignalBox, open **Settings → Services → Library → Tdarr** and enter the address of the **Tdarr server**, not one of the nodes. It's usually on port `8265`. If you've turned on authentication in Tdarr, make a key under **Tools → API keys** and paste it in. If you haven't, leave the key empty. Then press **Test and save**.

The **Transcoding** card shows what each node is working on right now: the file, how far along it is, the time left, the fps, and whether it's using the GPU or the CPU. It also counts the files that are queued, done and failed, and says how much space you've saved. These numbers match Tdarr's Statistics page, and leave out libraries you've turned off in Tdarr.

## Docker Compose

If you don't have Tdarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The server has a node built in, so you only need one container.

```yaml
services:
  tdarr:
    image: ghcr.io/haveagitgat/tdarr:latest
    container_name: tdarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - UMASK=002
      - TZ=Etc/UTC
      - serverIP=0.0.0.0
      - serverPort=8266
      - webUIPort=8265
      - internalNode=true
      - inContainer=true
      - ffmpegVersion=8
      - nodeName=MyInternalNode
      - auth=true
    volumes:
      - ./server:/app/server
      - ./configs:/app/configs
      - ./logs:/app/logs
      - ./transcode_cache:/temp
      - /mnt/media:/media
    ports:
      - 8265:8265    # web page
      - 8266:8266    # other nodes connect here
    # Transcoding on an Intel or AMD graphics chip:
    # devices:
    #   - /dev/dri:/dev/dri
```

Once it's running, open `http://<server-ip>:8265`. With `auth=true` it asks you to make an account, and SignalBox then needs an API key. Your files are under `/media`.
