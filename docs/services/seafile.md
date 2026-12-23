# Seafile

Seafile syncs and shares files from your own server, like Dropbox does.

1. In Seafile's web app, open **Settings → Web API Auth Token** under your avatar and generate a token.
2. In SignalBox, open **Settings → Services → Files → Seafile**, enter Seafile's address, paste the token and press **Test and save**.

The **Files** card shows how much of your quota you've used, how many libraries you have and which ones changed most recently. FileBrowser is on the same card if you use it.

## Docker Compose

If you don't have Seafile yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes a MariaDB database and Redis.

```yaml
services:
  seafile:
    image: seafileltd/seafile-mc:14.0-latest
    container_name: seafile
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_started
    environment:
      - TIME_ZONE=Etc/UTC
      - SEAFILE_SERVER_HOSTNAME=192.168.1.20    # this machine's address
      - SEAFILE_SERVER_PROTOCOL=http
      - INIT_SEAFILE_ADMIN_EMAIL=you@example.com
      - INIT_SEAFILE_ADMIN_PASSWORD=change-me
      - JWT_PRIVATE_KEY=change-this-to-a-long-random-secret
      - SEAFILE_MYSQL_DB_HOST=db
      - SEAFILE_MYSQL_DB_PORT=3306
      - SEAFILE_MYSQL_DB_USER=seafile
      - SEAFILE_MYSQL_DB_PASSWORD=change-this-password
      - SEAFILE_MYSQL_DB_CCNET_DB_NAME=ccnet_db
      - SEAFILE_MYSQL_DB_SEAFILE_DB_NAME=seafile_db
      - SEAFILE_MYSQL_DB_SEAHUB_DB_NAME=seahub_db
      - INIT_SEAFILE_MYSQL_ROOT_PASSWORD=change-this-root-password
      - CACHE_PROVIDER=redis
      - REDIS_HOST=redis
      - REDIS_PORT=6379
      - ENABLE_SEADOC=false
    volumes:
      - ./seafile-data:/shared
    ports:
      - 80:80

  db:
    image: mariadb:10.11
    container_name: seafile-mysql
    restart: unless-stopped
    environment:
      - MYSQL_ROOT_PASSWORD=change-this-root-password    # the same as above
      - MYSQL_LOG_CONSOLE=true
      - MARIADB_AUTO_UPGRADE=1
    volumes:
      - ./seafile-mysql:/var/lib/mysql
    healthcheck:
      test: ["CMD", "/usr/local/bin/healthcheck.sh", "--connect", "--mariadbupgrade", "--innodb_initialized"]
      interval: 20s
      timeout: 5s
      retries: 10
      start_period: 30s

  redis:
    image: redis:latest
    container_name: seafile-redis
    restart: unless-stopped
```

Make the long secret with `openssl rand -hex 32`. Once it's running, open `http://<server-ip>` and sign in with the email and password from the file. If you change the port, put it in `SEAFILE_SERVER_HOSTNAME` too, like `192.168.1.20:8082`.
