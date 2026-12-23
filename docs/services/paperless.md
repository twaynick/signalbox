# Paperless-ngx

1. In Paperless-ngx, click **your profile (top right) → My Profile** and generate an **API Auth Token**.
2. In SignalBox, open **Settings → Services → Everyday → Paperless-ngx**, enter its address (usually port `8000`), paste the token and press **Test and save**.

You'll have a **Documents** card that shows what's sitting in your inbox and thumbnails of the latest few documents. It also counts all your documents and correspondents.

## Docker Compose

If you don't have Paperless-ngx yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes a Postgres database and Valkey.

```yaml
services:
  paperless:
    image: ghcr.io/paperless-ngx/paperless-ngx:latest
    container_name: paperless
    restart: unless-stopped
    depends_on:
      - db
      - broker
    environment:
      - USERMAP_UID=1000
      - USERMAP_GID=1000
      - PAPERLESS_TIME_ZONE=Etc/UTC
      - PAPERLESS_SECRET_KEY=change-this-to-a-long-random-secret
      - PAPERLESS_REDIS=redis://broker:6379
      - PAPERLESS_DBENGINE=postgresql
      - PAPERLESS_DBHOST=db
      - PAPERLESS_DBPASS=change-this-password
    volumes:
      - data:/usr/src/paperless/data
      - media:/usr/src/paperless/media
      - ./export:/usr/src/paperless/export
      - ./consume:/usr/src/paperless/consume    # drop scans in here
    ports:
      - 8000:8000

  broker:
    image: docker.io/valkey/valkey:9-alpine
    container_name: paperless-broker
    restart: unless-stopped
    volumes:
      - redisdata:/data

  db:
    image: docker.io/library/postgres:18
    container_name: paperless-db
    restart: unless-stopped
    environment:
      - POSTGRES_DB=paperless
      - POSTGRES_USER=paperless
      - POSTGRES_PASSWORD=change-this-password    # the same as PAPERLESS_DBPASS
    volumes:
      - pgdata:/var/lib/postgresql

volumes:
  data:
  media:
  pgdata:
  redisdata:
```

Make the secret key with `openssl rand -hex 32`. Once it's running, open `http://<server-ip>:8000`. The first account you make is the admin.
