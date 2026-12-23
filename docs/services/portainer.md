# Portainer

Portainer is the easiest way to see containers from more than one Docker host in SignalBox.

1. In Portainer, click **your user (top right) → My account → Access tokens → Add access token**.
2. In SignalBox, open **Settings → Services → Servers → Portainer**, enter its address (usually `https://<ip>:9443`), paste the token and press **Test and save**.

The **Containers** card has every Docker environment Portainer manages. Unhealthy and stopped containers come first, and each one has **Start**, **Stop** and **Restart**. Hosts are folded up, except the first one and any with an unhealthy container.

## Docker Compose

If you don't have Portainer yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  portainer:
    image: portainer/portainer-ce:lts
    container_name: portainer
    restart: always
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - portainer_data:/data
    ports:
      - 9443:9443

volumes:
  portainer_data:
```

Once it's running, open `https://<server-ip>:9443`. It has to be https. Your browser warns about the certificate, because Portainer makes its own. Make your admin account soon after you start it. Portainer locks the setup page after a few minutes, and then you have to restart the container.
