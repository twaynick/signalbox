# Docker

SignalBox talks to Docker through a **socket proxy**. That's a tiny container that sits in front of Docker and only passes on the calls you've allowed. Please don't hand the raw Docker socket to SignalBox, or to anything else on your network. Whoever has it effectively has root on the host.

## Set it up

Run a socket proxy on each Docker host you want to see. This is the linuxserver one:

```yaml
  socket-proxy:
    image: lscr.io/linuxserver/socket-proxy:latest
    restart: unless-stopped
    environment:
      - CONTAINERS=1
      - VERSION=1
      - ALLOW_START=1      # these three are only for
      - ALLOW_STOP=1       # the Start / Stop / Restart
      - ALLOW_RESTARTS=1   # buttons
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    ports:
      - 2375:2375
    read_only: true
    tmpfs:
      - /run
```

Then in SignalBox, open **Settings → Services → Servers → Docker**, put in `http://<host-ip>:2375` and press **Test and save**. There's no key to enter.

> If SignalBox is in the same compose file, use `http://socket-proxy:2375` instead and remove the `ports` lines. That way the proxy can't be reached from the rest of your network at all.

`tecnativa/docker-socket-proxy` works too. It has the same switches, but it may also need `POST=1` before the buttons work.

## What you get

A **Containers** card listing every container, with unhealthy and stopped ones at the top. Each one shows its image and status, and has **Start**, **Stop** and **Restart** buttons that ask before doing anything. Leave out the three `ALLOW_` lines if you'd rather the card be look-only.

## Good to know

One Docker connection covers one host. If you've got several, [Portainer](/docs/services/portainer/) is easier, since it covers every environment it manages.
