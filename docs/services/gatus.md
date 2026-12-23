# Gatus

Gatus checks your sites and services on a schedule and keeps track of which ones are up.

In SignalBox, open **Settings → Services → Monitoring → Gatus** and enter its address (usually port `8080`). Leave the username and password empty unless you've set up `security.basic` in Gatus's config. If you have, enter that username and the password itself, not the bcrypt hash from the config file. Then press **Test and save**.

If you protect Gatus with OIDC, SignalBox can't read it. Gatus doesn't have API keys, and SignalBox can't sign in through OIDC.

Your endpoints are on the **Uptime** card, together with the ones from [Uptime Kuma](/docs/services/uptimekuma/) if you use that too. Each has a status light, its last response time and its uptime for the last 24 hours. If it's in a group, the group comes first, like "home / Router". Anything that's down moves to the top. Hover over it to see the error.

## Docker Compose

If you don't have Gatus yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  gatus:
    image: ghcr.io/twin/gatus:stable
    container_name: gatus
    restart: unless-stopped
    volumes:
      - ./config:/config
    ports:
      - 8080:8080
```

Gatus needs to know what to check before it starts. Save this as `config/config.yaml` and add your own sites to it:

```yaml
endpoints:
  - name: example
    url: https://example.org
    interval: 30s
    conditions:
      - "[STATUS] == 200"
```

Once it's running, open `http://<server-ip>:8080`.
