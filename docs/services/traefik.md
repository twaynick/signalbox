# Traefik

SignalBox can list every site Traefik serves and show you which ones are broken.

## Turn on Traefik's API

SignalBox reads the same API as Traefik's dashboard. The simplest way to turn it on is `api.insecure=true`, which puts it on port `8080`. That's fine on a home network, as long as port 8080 can't be reached from the internet:

```yaml
    command:
      - --api.insecure=true
    ports:
      - 8080:8080
```

If you already have the dashboard on its own router with basic auth, you can use that address instead.

## Connect it

In SignalBox, open **Settings → Services → Network → Traefik** and enter the API's address (like `http://192.168.1.5:8080`). Leave the username and password empty unless it's behind basic auth, then press **Test and save**.

The **Reverse proxy** card has every HTTP router, with its domains and where it sends people. Routers that are disabled, have errors or point to a server that's down are at the top, with the reason. Traefik's own routers, like the one for the dashboard, aren't shown. If you use [Nginx Proxy Manager](/docs/services/npm/) too, its sites are on the same card.

## Docker Compose

If you don't have Traefik yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  traefik:
    image: traefik:v3
    container_name: traefik
    restart: unless-stopped
    command:
      - --api.insecure=true
      - --providers.docker=true
      - --providers.docker.exposedbydefault=false
      - --entrypoints.web.address=:80
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    ports:
      - 80:80        # your sites
      - 8080:8080    # the dashboard and API
```

The dashboard opens at `http://<server-ip>:8080`. To put a container behind Traefik, add these labels to it in its own compose file, with your own domain:

```yaml
    labels:
      - traefik.enable=true
      - traefik.http.routers.myapp.rule=Host(`myapp.example.com`)
```

Both containers have to be on the same Docker network, and they are if they're in the same compose file. This setup only does plain http. For https certificates, follow [Traefik's guide](https://doc.traefik.io/traefik/https/acme/).
