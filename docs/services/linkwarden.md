# Linkwarden

Linkwarden saves and archives links in collections. SignalBox shows the latest ones on the **Bookmarks** card, with the collection each is in. Karakeep uses the same card if you have both.

To connect it, open **Settings → Access Tokens** in Linkwarden and make a token. In SignalBox, open **Settings → Services → Everyday → Linkwarden**, enter Linkwarden's address, paste the token and press **Test and save**.

## Docker Compose

If you don't have Linkwarden yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes a Postgres database and Meilisearch.

```yaml
services:
  linkwarden:
    image: ghcr.io/linkwarden/linkwarden:latest
    container_name: linkwarden
    restart: always
    depends_on:
      postgres:
        condition: service_healthy
      meilisearch:
        condition: service_started
    environment:
      - NEXTAUTH_URL=http://192.168.1.20:3000/api/v1/auth    # the address you'll open it at
      - NEXTAUTH_SECRET=change-this-to-a-long-random-secret
      - DATABASE_URL=postgresql://postgres:change-this-password@postgres:5432/postgres
      - MEILI_HOST=http://meilisearch:7700
      - MEILI_MASTER_KEY=change-this-to-another-long-secret
    volumes:
      - ./data:/data/data
    ports:
      - 3000:3000

  postgres:
    image: postgres:16-alpine
    container_name: linkwarden-db
    restart: always
    environment:
      - POSTGRES_PASSWORD=change-this-password    # the same as in DATABASE_URL
    volumes:
      - ./pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 5s
      retries: 10

  meilisearch:
    image: getmeili/meilisearch:v1.13.3
    container_name: linkwarden-search
    restart: always
    environment:
      - MEILI_MASTER_KEY=change-this-to-another-long-secret    # the same as above
    volumes:
      - ./meili_data:/meili_data
```

Make the secrets with `openssl rand -hex 32`, and only use letters and numbers in the database password. Once it's running, open `http://<server-ip>:3000`.
