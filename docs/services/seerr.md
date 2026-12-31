# Seerr (Overseerr, Jellyseerr)

Overseerr and Jellyseerr merged into Seerr, and SignalBox works with all three. You don't need any of them, because SignalBox takes requests itself. Connect it if people at home already use it and you'd like all the requests in one place.

1. In Seerr, go to **Settings → General** and copy the **API Key**.
2. In SignalBox, open **Settings → Services → Requests → Seerr**, enter its address (usually port `5055`), paste the key and press **Test and save**.

Seerr's requests are then on SignalBox's **Requests** page, with live progress from Radarr and Sonarr, and you can approve or decline the ones that are waiting. If someone also asked for the same title in Pulsarr or SignalBox, it's one line with a tag for each app.

When Seerr couldn't send a request to Radarr or Sonarr, it says "Needs the admin". Fix what was wrong, then press **Try again** on that line and Seerr sends it once more.

## Reported problems

People can report a problem with a movie or show in Seerr, like missing subtitles or bad sound. Admins see those on the **Requests** page, below the requests that are waiting, and under the bell. Open one to read the whole conversation, write back, or mark it as fixed. There's a link to the movie or season as well, so you can look for another release or delete the file.

Your replies show up in Seerr under the name of its owner, whoever wrote them, because SignalBox talks to Seerr with the API key. Reporting a new problem still happens in Seerr.

## Docker Compose

If you don't have Seerr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  seerr:
    image: ghcr.io/seerr-team/seerr:latest
    container_name: seerr
    restart: unless-stopped
    init: true
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/app/config
    ports:
      - 5055:5055
```

Seerr runs as user `1000`, so give it a folder it can write to before the first start:

```sh
mkdir config && sudo chown 1000:1000 config
```

Once it's running, open `http://<server-ip>:5055`.
