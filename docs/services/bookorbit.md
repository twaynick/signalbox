# BookOrbit

BookOrbit is for reading ebooks and listening to audiobooks. SignalBox shows what you're in the middle of and what's new.

## Connect it

1. In BookOrbit, go to **Settings → You → API keys** and create a key. **Read** access is enough, and you can leave the permissions empty. Copy the key right away, because BookOrbit only shows it once. It starts with `bok_`.
2. In SignalBox, open **Settings → Services → Books → BookOrbit**, enter its address (usually port `3000`), paste the key and press **Test and save**.

A read-only key can't change anything in BookOrbit. You can see when it was last used in BookOrbit's list of keys.

If the key is refused, it may have expired, since keys last 90 days unless you pick something else. An admin may also have turned API keys off under **Settings → Admin → API keys**.

## On the dashboard

The **Reading** card has everything that account is reading or listening to, with progress, and the latest books added. It also counts your books and series and says how much space they take. Tap a cover to open the book in BookOrbit.

## Docker Compose

If you don't have BookOrbit yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the Postgres database it needs.

```yaml
services:
  bookorbit:
    image: ghcr.io/bookorbit/bookorbit:latest
    container_name: bookorbit
    restart: unless-stopped
    init: true
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - APP_URL=http://192.168.1.20:3000    # the address you'll open it at
      - POSTGRES_HOST=postgres
      - POSTGRES_USER=bookorbit
      - POSTGRES_PASSWORD=change-this-password
      - POSTGRES_DB=bookorbit
      - JWT_SECRET=change-this-to-a-long-random-secret
      - SETUP_BOOTSTRAP_TOKEN=change-this-setup-token
    volumes:
      - ./data:/data
      - /mnt/media/books:/books
    ports:
      - 3000:3000

  postgres:
    image: pgvector/pgvector:pg18-trixie
    container_name: bookorbit-db
    restart: unless-stopped
    environment:
      - POSTGRES_USER=bookorbit
      - POSTGRES_PASSWORD=change-this-password    # the same as above
      - POSTGRES_DB=bookorbit
      - PGDATA=/var/lib/postgresql/data/pgdata
    volumes:
      - ./postgres:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U bookorbit -d bookorbit"]
      interval: 10s
      timeout: 5s
      retries: 10
```

Make the three secrets with `openssl rand -hex 32`, a different one each time. Once it's running, open `http://<server-ip>:3000`. The setup page asks for the `SETUP_BOOTSTRAP_TOKEN` from the file.
