# Ombi

If people ask for movies and shows in Ombi, you can answer those requests from SignalBox.

1. In Ombi, open **Settings → Ombi → Ombi Configuration** and copy the **API Key**.
2. In SignalBox, open **Settings → Services → Requests → Ombi**, enter Ombi's address (usually port `3579`), paste the key and press **Test and save**.

Ombi's requests are then on the **Requests** page with SignalBox's own, and you can see who asked and when. **Approve** and **Decline** do the same thing in Ombi. If you write a note when you decline one, Ombi gets it as the reason.

Ombi keeps a separate TV request for each person, so if two people ask for the same show, you'll see it twice.

## Docker Compose

If you don't have Ombi yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  ombi:
    image: lscr.io/linuxserver/ombi:latest
    container_name: ombi
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
    ports:
      - 3579:3579
```

Once it's running, open `http://<server-ip>:3579` and go through the setup wizard.
