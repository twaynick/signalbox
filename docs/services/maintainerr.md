# Maintainerr

Maintainerr cleans up your library with rules you set, like removing movies nobody has watched in a year. SignalBox shows what's about to be removed, so you have time to watch it or keep it.

In SignalBox, open **Settings → Services → Library → Maintainerr**, enter its address (usually port `6246`) and press **Test and save**.

The **Leaving soon** card lists the titles in your active rules and how many days each one has left, soonest first. Anything with three days or less is amber. SignalBox gets the names from Radarr and Sonarr, so connect those too.

There's no key to enter, because Maintainerr doesn't have them. That also means anyone who can reach its address can use it, so keep it on your home network.

## Docker Compose

If you don't have Maintainerr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  maintainerr:
    image: ghcr.io/maintainerr/maintainerr:latest
    container_name: maintainerr
    restart: unless-stopped
    user: "1000:1000"
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./data:/opt/data
    ports:
      - 6246:6246
```

Maintainerr runs as your own user in this file, so create its folder before you start it:

```sh
mkdir data
```

Once it's running, open `http://<server-ip>:6246`.
