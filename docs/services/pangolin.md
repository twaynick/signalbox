# Pangolin

Pangolin is a self-hosted alternative to Cloudflare Tunnels that you run on your own VPS.

1. Turn on Pangolin's integration API. Its docs have the config setting for that.
2. In Pangolin, open your organization → **API Keys** → **Create**, and let the key list sites and resources.
3. In SignalBox, open **Settings → Services → Network → Pangolin**. Enter the address of the integration API (like `https://api.example.com/v1`), the key and your organization ID, and press **Test and save**.

The **Tunnels** card shows your resources and which of your sites are online. If you use Cloudflare Tunnels too, they're on the same card.

## Docker Compose

Pangolin runs on a VPS with a domain pointed at it, and it needs a few config files besides the compose file. I'd use its installer, which asks you some questions and writes all of them for you:

```sh
curl -fsSL https://static.pangolin.net/get-installer.sh | bash
sudo ./installer
```

If you'd rather do it by hand, this is the compose file:

```yaml
name: pangolin

services:
  pangolin:
    image: docker.io/fosrl/pangolin:latest
    container_name: pangolin
    restart: unless-stopped
    volumes:
      - ./config:/app/config
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3001/api/v1/"]
      interval: 10s
      timeout: 10s
      retries: 15

  gerbil:
    image: docker.io/fosrl/gerbil:latest
    container_name: gerbil
    restart: unless-stopped
    depends_on:
      pangolin:
        condition: service_healthy
    command:
      - --reachableAt=http://gerbil:3004
      - --generateAndSaveKeyTo=/var/config/key
      - --remoteConfig=http://pangolin:3001/api/v1/
    volumes:
      - ./config/:/var/config
    cap_add:
      - NET_ADMIN
      - SYS_MODULE
    ports:
      - 51820:51820/udp
      - 21820:21820/udp
      - 443:443
      - 80:80

  traefik:
    image: docker.io/traefik:v3.7
    container_name: traefik
    restart: unless-stopped
    network_mode: service:gerbil    # its ports are on gerbil
    depends_on:
      pangolin:
        condition: service_healthy
    command:
      - --configFile=/etc/traefik/traefik_config.yml
    volumes:
      - ./config/traefik:/etc/traefik:ro
      - ./config/letsencrypt:/letsencrypt
      - ./config/traefik/logs:/var/log/traefik

networks:
  default:
    driver: bridge
    name: pangolin
```

It won't start without `config/config.yml` and Traefik's two files, `traefik_config.yml` and `dynamic_config.yml`. [Pangolin's own guide](https://docs.pangolin.net/self-host/manual/docker-compose) has all three to copy.

If you haven't used compose files before, [this guide](/docs/docker-compose/) explains how.
