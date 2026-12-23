# Docker

SignalBox can list your containers and start, stop or restart them. It connects through a **socket proxy**, a small container that sits in front of Docker and only allows the calls you choose.

> Please don't give SignalBox the raw Docker socket, or open it up to anything else on your network. Whoever can use it effectively has root on the host.

## Connect it

1. Run a socket proxy on each Docker host you want to see. The file for it is [below](#docker-compose).
2. In SignalBox, open **Settings → Services → Servers → Docker**, enter `http://<host-ip>:2375` and press **Test and save**. There's no key.

The **Containers** card has every container with its image and status, and puts unhealthy and stopped ones at the top. **Start**, **Stop** and **Restart** ask before they do anything.

You can only connect one Docker host this way. If you have several, use [Portainer](/docs/services/portainer/), which covers every environment it manages.

## Docker Compose

This is the linuxserver proxy. Save the file as `docker-compose.yml` in an empty folder on the Docker host and run `docker compose up -d`.

```yaml
services:
  socket-proxy:
    image: lscr.io/linuxserver/socket-proxy:latest
    container_name: socket-proxy
    restart: unless-stopped
    read_only: true
    environment:
      - CONTAINERS=1
      - VERSION=1
      - ALLOW_START=1       # these three are only for
      - ALLOW_STOP=1        # the Start / Stop / Restart
      - ALLOW_RESTARTS=1    # buttons
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    tmpfs:
      - /run
    ports:
      - 2375:2375
```

If you only want to look at your containers, leave out the three `ALLOW_` lines.

> If SignalBox is in the same compose file, use `http://socket-proxy:2375` and remove the `ports` lines. Then nothing else on your network can reach the proxy.

`tecnativa/docker-socket-proxy` works too and has the same switches, but the buttons may also need `POST=1`.

If the container keeps restarting and its log says "Address family not supported", IPv6 is turned off on that machine. Add `- DISABLE_IPV6=1` under `environment`.

If you haven't used compose files before, [this guide](/docs/docker-compose/) explains how.
