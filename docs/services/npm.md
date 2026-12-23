# Nginx Proxy Manager

SignalBox can list your proxy hosts from Nginx Proxy Manager, point out the broken ones and warn you before a certificate expires.

It needs an email and password that can sign in. Your own admin account works. If you make a separate user, let it see all hosts and not just its own. The account can't have two-factor sign-in, because SignalBox can't type the code.

In SignalBox, open **Settings → Services → Network → Nginx Proxy Manager**, enter its admin address (usually port `81`) with the email and password, and press **Test and save**. SignalBox signs in once and keeps that session until it runs out, so it won't run into the sign-in limits.

The **Reverse proxy** card has each host's domains and where they go. If a host is offline, it's at the top with the error from nginx. You'll see a warning on certificates that expire in the next 14 days, and hosts you've turned off are grayed out at the bottom. Sites from [Traefik](/docs/services/traefik/) are on the same card if you use both.

## Docker Compose

If you don't have Nginx Proxy Manager yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  nginx-proxy-manager:
    image: jc21/nginx-proxy-manager:latest
    container_name: nginx-proxy-manager
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./data:/data
      - ./letsencrypt:/etc/letsencrypt
    ports:
      - 80:80      # your sites, http
      - 443:443    # your sites, https
      - 81:81      # the admin page
```

The admin page opens at `http://<server-ip>:81`. On your router, only forward ports 80 and 443, and never 81.
