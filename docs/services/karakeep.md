# Karakeep

Karakeep, which used to be called Hoarder, saves links, notes and pictures for later. SignalBox puts your latest saves on a **Bookmarks** card, where links open the page you saved.

1. In Karakeep, open **Settings → API Keys** and make one.
2. In SignalBox, open **Settings → Services → Everyday → Karakeep**, enter Karakeep's address, paste the key and press **Test and save**.

## Docker Compose

If you don't have Karakeep yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes a headless Chrome, which saves the pages, and Meilisearch for searching them.

```yaml
services:
  karakeep:
    image: ghcr.io/karakeep-app/karakeep:release
    container_name: karakeep
    restart: unless-stopped
    environment:
      - DATA_DIR=/data
      - NEXTAUTH_URL=http://192.168.1.20:3000    # the address you'll open it at
      - NEXTAUTH_SECRET=change-this-to-a-long-random-secret
      - MEILI_ADDR=http://meilisearch:7700
      - MEILI_MASTER_KEY=change-this-to-another-long-secret
      - BROWSER_WEB_URL=http://chrome:9222
    volumes:
      - data:/data
    ports:
      - 3000:3000

  chrome:
    image: ghcr.io/karakeep-app/karakeep-chrome:release
    container_name: karakeep-chrome
    restart: unless-stopped
    init: true
    command:
      - --disable-gpu
      - --disable-dev-shm-usage
      - --hide-scrollbars
      - --disable-blink-features=AutomationControlled
      - --window-size=1440,900

  meilisearch:
    image: getmeili/meilisearch:v1.55.0
    container_name: karakeep-search
    restart: unless-stopped
    environment:
      - MEILI_NO_ANALYTICS=true
      - MEILI_MASTER_KEY=change-this-to-another-long-secret    # the same as above
    volumes:
      - meilisearch:/meili_data

volumes:
  data:
  meilisearch:
```

Make the two secrets with `openssl rand -hex 32`. Once it's running, open `http://<server-ip>:3000`.
