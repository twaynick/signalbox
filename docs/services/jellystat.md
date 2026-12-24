# Jellystat

Jellystat keeps the watch history of your Jellyfin server, and SignalBox can show the highlights.

Add a key in Jellystat under **Settings → API Keys**. Then open **Settings → Services → Watch → Jellystat** in SignalBox, enter its address (usually port `3000`), paste the key and press **Test and save**.

On the **Jellyfin stats** card you'll see the most watched movies and shows of the last seven days, what people watched most recently and on which device, and the size of each library.

Everyone's [year in review](/docs/people-and-requests/#year-in-review) uses Jellystat too. Jellyfin alone only knows the last time you played something.

## Docker Compose

If you don't have Jellystat yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the Postgres database it needs.

```yaml
services:
  jellystat:
    image: cyfershepard/jellystat:latest
    container_name: jellystat
    restart: unless-stopped
    depends_on:
      jellystat-db:
        condition: service_healthy
    environment:
      - TZ=Etc/UTC
      - JWT_SECRET=change-this-to-a-long-random-secret
      - POSTGRES_IP=jellystat-db
      - POSTGRES_PORT=5432
      - POSTGRES_USER=postgres
      - POSTGRES_PASSWORD=change-this-password
    volumes:
      - jellystat-backup-data:/app/backend/backup-data
    ports:
      - 3000:3000

  jellystat-db:
    image: postgres:18
    container_name: jellystat-db
    restart: unless-stopped
    shm_size: 1gb
    environment:
      - POSTGRES_USER=postgres
      - POSTGRES_PASSWORD=change-this-password    # the same as above
    volumes:
      - postgres-data:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready --dbname=postgres --username=postgres"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  postgres-data:
  jellystat-backup-data:
```

Make the secret with `openssl rand -hex 32`. Once it's running, open `http://<server-ip>:3000`.
