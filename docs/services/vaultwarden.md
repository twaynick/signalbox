# Vaultwarden

Vaultwarden is a lightweight Bitwarden server. SignalBox only checks that it's up and which version it's running. It uses `/api/alive` and `/api/version` for that, which don't need a sign-in and have nothing to do with your vault.

Open **Settings → Services → Security → Vaultwarden**, enter the address you normally use for Vaultwarden and press **Test and save**. Its status light and version are then on the **Services** card.

## Docker Compose

If you don't have Vaultwarden yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  vaultwarden:
    image: vaultwarden/server:latest
    container_name: vaultwarden
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
      - DOMAIN=https://vault.example.com    # the https address you'll use
      - SIGNUPS_ALLOWED=true                # set to false once you have your account
    volumes:
      - ./vw-data:/data
    ports:
      - 8000:80
```

SignalBox can check it at `http://<server-ip>:8000`, but Vaultwarden's own web page only works over https. Put it behind a reverse proxy like [Caddy](/docs/services/caddy/) or [Nginx Proxy Manager](/docs/services/npm/).
