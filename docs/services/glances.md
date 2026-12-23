# Glances

Glances shows the CPU, memory, disks and temperatures of one machine. If you have a lot of machines, [Beszel](/docs/services/beszel/) is probably a better fit, because it covers all of them with one connection.

You need Glances 4 or newer, in web server mode. Start it with `glances -w`, or use the [compose file below](#docker-compose). It listens on port `61208`.

In SignalBox, open **Settings → Services → Monitoring → Glances** and enter its address, like `http://192.168.1.10:61208`. Leave the username and password empty unless you started Glances with `--password`. In that case, the username is `glances`. Then press **Test and save**.

The machine is then on the **Hosts** card with its CPU, memory, load, uptime, each real disk and its hottest temperature sensor. If Beszel watches the same machine under the same name, it's only listed once.

## Docker Compose

If you don't have Glances yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. Do this on each machine you want to watch.

```yaml
services:
  glances:
    image: nicolargo/glances:latest
    container_name: glances
    restart: unless-stopped
    pid: host
    network_mode: host
    environment:
      - TZ=Etc/UTC
      - GLANCES_OPT=-w
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - /etc/os-release:/etc/os-release:ro
```

You can open it at `http://<server-ip>:61208`. There's no password, so don't make it reachable from outside your network.
