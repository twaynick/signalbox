# Healthchecks

Healthchecks tells you when a scheduled job, like a backup or a cron script, stops checking in. SignalBox works with healthchecks.io and with your own copy.

In Healthchecks, open your project's **Settings → API Access** and make a read-only key. Then open **Settings → Services → Monitoring → Healthchecks** in SignalBox, enter the address (`https://healthchecks.io` or your own), paste the key and press **Test and save**.

The **Scheduled jobs** card lists your checks and when each one last checked in. The ones that are down or late come first.

## Docker Compose

If you don't have Healthchecks yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the Postgres database it needs.

```yaml
services:
  healthchecks:
    image: healthchecks/healthchecks:latest
    container_name: healthchecks
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      - SITE_ROOT=http://192.168.1.20:8000    # the address you'll open it at
      - SITE_NAME=Healthchecks
      - ALLOWED_HOSTS=*
      - SECRET_KEY=change-this-to-a-long-random-secret
      - DEBUG=False
      - REGISTRATION_OPEN=False
      - DEFAULT_FROM_EMAIL=healthchecks@example.org
      - DB=postgres
      - DB_HOST=db
      - DB_NAME=hc
      - DB_USER=postgres
      - DB_PASSWORD=change-this-password
    ports:
      - 8000:8000

  db:
    image: postgres:16
    container_name: healthchecks-db
    restart: unless-stopped
    environment:
      - POSTGRES_DB=hc
      - POSTGRES_PASSWORD=change-this-password    # the same as above
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d hc"]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  db-data:
```

Make the secret key with `openssl rand -hex 32`. Once it's running, make your account with this:

```sh
docker compose exec healthchecks /opt/healthchecks/manage.py createsuperuser
```

Then open `http://<server-ip>:8000` and sign in. To get alerts by email, add your mail server's `EMAIL_HOST`, `EMAIL_HOST_USER` and `EMAIL_HOST_PASSWORD`.
