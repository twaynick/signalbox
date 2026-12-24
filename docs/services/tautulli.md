# Tautulli

Tautulli keeps track of everything people play on Plex.

1. In Tautulli, go to **Settings → Web Interface** and scroll down to **API**. Tick **Enable API** and copy the **API key**.
2. In SignalBox, open **Settings → Services → Watch → Tautulli**, enter its address (usually port `8181`), paste the key and press **Test and save**.

The **Plex this week** card adds up the plays and hours from the last 7 days and how many people were watching, with a bar for each day. You'll also see who watched the most, the most watched show and movie, and the last few things people played. What people watch in SignalBox isn't in there. That has a card of its own, **SignalBox stats**, which works without Tautulli.

Tautulli also makes the hours in everyone's [year in review](/docs/people-and-requests/#year-in-review) exact, because Plex on its own doesn't say how long something was watched.

## Docker Compose

If you don't have Tautulli yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  tautulli:
    image: lscr.io/linuxserver/tautulli:latest
    container_name: tautulli
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
    ports:
      - 8181:8181
```

Once it's running, open `http://<server-ip>:8181`.
