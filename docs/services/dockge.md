# Dockge

Dockge manages Docker Compose stacks, and SignalBox can start, stop and restart them from the dashboard.

Dockge doesn't have API keys, so SignalBox signs in the way your browser does. Open **Settings → Services → Servers → Dockge**, enter its address (usually port `5001`) with your username and password, and press **Test and save**. The test says how many stacks it found.

This doesn't work with an account that has two-factor sign-in, so make a second account without it if yours does. If Dockge is behind a reverse proxy, the proxy has to allow WebSockets, because Dockge uses them for everything.

Your stacks are on the **Stacks** card, running ones first, along with any from Komodo. They have **Start**, or **Restart** and **Stop**, and each button asks you to confirm. Stacks you haven't deployed yet are listed without buttons.

## Docker Compose

If you don't have Dockge yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  dockge:
    image: louislam/dockge:1
    container_name: dockge
    restart: unless-stopped
    environment:
      - DOCKGE_STACKS_DIR=/opt/stacks
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./data:/app/data
      - /opt/stacks:/opt/stacks
    ports:
      - 5001:5001
```

Once it's running, open `http://<server-ip>:5001`. Dockge keeps your stacks in `/opt/stacks`. To use another folder, change all three places to the same full path.
