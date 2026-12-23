# authentik

If you use authentik for single sign-on, SignalBox can show who's been signing in and how many sign-ins failed.

1. In authentik, open the **Admin interface** and go to **Directory → Tokens and App passwords**.
2. Create a token for an admin user, with the intent **API Token**. Untick **Expiring**, or it'll stop working in a month.
3. In SignalBox, open **Settings → Services → Security → authentik**, enter authentik's address, paste the token and press **Test and save**.

The **Sign-ins** card shows the latest successful sign-ins, plus the failed ones from the last 24 hours and where they came from. It also has your number of users and applications, and tells you when there's an update for authentik or an outpost.

If you see a lot of failed sign-ins from an address you don't know, look into it. authentik's reputation policies can block those for you.

## Docker Compose

If you don't have authentik yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file has a server, a worker and a Postgres database.

```yaml
services:
  server:
    image: ghcr.io/goauthentik/server:2026.11
    container_name: authentik
    restart: unless-stopped
    command: server
    shm_size: 512mb
    depends_on:
      postgresql:
        condition: service_healthy
    environment:
      - AUTHENTIK_SECRET_KEY=change-this-to-a-long-random-secret
      - AUTHENTIK_POSTGRESQL__HOST=postgresql
      - AUTHENTIK_POSTGRESQL__NAME=authentik
      - AUTHENTIK_POSTGRESQL__USER=authentik
      - AUTHENTIK_POSTGRESQL__PASSWORD=change-this-password
    volumes:
      - ./data:/data
      - ./custom-templates:/templates
    ports:
      - 9000:9000
      - 9443:9443

  worker:
    image: ghcr.io/goauthentik/server:2026.11
    container_name: authentik-worker
    restart: unless-stopped
    command: worker
    user: root
    shm_size: 512mb
    depends_on:
      postgresql:
        condition: service_healthy
    environment:    # the same five as above
      - AUTHENTIK_SECRET_KEY=change-this-to-a-long-random-secret
      - AUTHENTIK_POSTGRESQL__HOST=postgresql
      - AUTHENTIK_POSTGRESQL__NAME=authentik
      - AUTHENTIK_POSTGRESQL__USER=authentik
      - AUTHENTIK_POSTGRESQL__PASSWORD=change-this-password
    volumes:
      - ./data:/data
      - ./certs:/certs
      - ./custom-templates:/templates

  postgresql:
    image: docker.io/library/postgres:16-alpine
    container_name: authentik-db
    restart: unless-stopped
    environment:
      - POSTGRES_DB=authentik
      - POSTGRES_USER=authentik
      - POSTGRES_PASSWORD=change-this-password    # the same as above
    volumes:
      - database:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -d authentik -U authentik"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 20s

volumes:
  database:
```

Make the secret key with `openssl rand -hex 32`. Then open `http://<server-ip>:9000` to set up the admin account. The first start takes a couple of minutes.

authentik puts out a new version every few months. When you move to a newer one, change the number in both places and read its release notes first.
