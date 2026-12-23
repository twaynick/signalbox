# Pocket ID

Pocket ID lets people sign in to your apps with a passkey. SignalBox checks that it's answering, and sends an alert if it goes down.

Open **Settings → Services → Security → Pocket ID**, enter its address (usually port `1411`) and press **Test and save**. You don't need a key. Pocket ID then has a tile on the **Services** card.

## Docker Compose

If you don't have Pocket ID yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  pocket-id:
    image: pocketid/pocket-id:v3
    container_name: pocket-id
    restart: unless-stopped
    environment:
      - APP_URL=https://id.example.com    # the https address you'll use
      - ENCRYPTION_KEY=change-this-to-a-long-random-secret
      - TRUST_PROXY=true
      - PUID=1000
      - PGID=1000
    volumes:
      - pocket-id-data:/app/data
      - pocket-id-cache:/app/cache
    ports:
      - 1411:1411

volumes:
  pocket-id-data:
  pocket-id-cache:
```

Make the key with `openssl rand -base64 32`. Passkeys only work over https, so put it behind a reverse proxy like [Caddy](/docs/services/caddy/). Then open `https://id.example.com/setup` (with your own domain) to make the admin account. SignalBox can check it at `http://<server-ip>:1411`.
