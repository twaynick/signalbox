# Prowlarr

Prowlarr manages the indexers that Radarr, Sonarr and Lidarr search. SignalBox shows you which ones are having problems.

1. In Prowlarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Prowlarr**, enter its address (usually port `9696`), paste the key and press **Test and save**.

The **Indexers** card says how many are working, and which ones Prowlarr has paused and until when. It also shows Prowlarr's health warnings and how many searches and grabs there were today. Press **Test all indexers** to find out which ones fail and why.

**Find releases** on a movie or show uses these indexers too, through Radarr or Sonarr.

## Docker Compose

If you don't have Prowlarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  prowlarr:
    image: lscr.io/linuxserver/prowlarr:latest
    container_name: prowlarr
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
    ports:
      - 9696:9696
```

Once it's running, open `http://<server-ip>:9696`.
