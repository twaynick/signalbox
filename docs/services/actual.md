# Actual Budget

Actual is a budgeting app you run yourself. SignalBox only checks that its server is up and which version it's on. It never opens your budget.

There's no key. In SignalBox, go to **Settings → Services → Everyday → Actual Budget**, enter Actual's address (usually port `5006`) and press **Test and save**. Actual then has a tile on the **Services** card.

## Docker Compose

If you don't have Actual Budget yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  actual:
    image: docker.io/actualbudget/actual-server:latest
    container_name: actual
    restart: unless-stopped
    volumes:
      - ./actual-data:/data
    ports:
      - 5006:5006
```

SignalBox can check it at `http://<server-ip>:5006`. To use Actual from another computer or a phone, you need an https address, because browsers block some of what it uses without one. You can get that with a reverse proxy like [Caddy](/docs/services/caddy/).
