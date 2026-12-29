# Uptime Kuma

1. In Uptime Kuma, go to **Settings → API Keys → Add API Key** and copy the key. It starts with `uk`.
2. In SignalBox, open **Settings → Services → Monitoring → Uptime Kuma**, enter its address (usually port `3001`), paste the key and press **Test and save**.

The **Uptime** card has a status light for every monitor, its response time and its uptime for the last 24 hours. If something's down, it's at the top in red. The card also warns you about certificates that expire in the next 14 days. The header has the short version, like "1 down" or "12/12 up".

SignalBox reads all this from Uptime Kuma's `/metrics` page. You won't see your groups, but the monitors in them are there.

A monitor that goes down is also under the bell, and you get a [notification](/docs/notifications/) if you've turned those on. When SignalBox already told you the same service is down, it doesn't tell you again.

## Docker Compose

If you don't have Uptime Kuma yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  uptime-kuma:
    image: louislam/uptime-kuma:2
    container_name: uptime-kuma
    restart: unless-stopped
    volumes:
      - ./data:/app/data
    ports:
      - 3001:3001
```

Once it's running, open `http://<server-ip>:3001`.
