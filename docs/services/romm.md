# RomM

RomM organizes your retro games and lets you play them in the browser.

In RomM, open **Administration → Client API Tokens** and make a token with the `roms.read` scope. Then open **Settings → Services → Games → RomM** in SignalBox, enter RomM's address, paste the token and press **Test and save**.

The **Games** card shows the games you added last. It also counts your platforms, games and saves, and says how much space they use.

## Docker Compose

If you don't have RomM yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the MariaDB database it needs.

```yaml
services:
  romm:
    image: rommapp/romm:latest
    container_name: romm
    restart: unless-stopped
    depends_on:
      romm-db:
        condition: service_healthy
        restart: true
    environment:
      - DB_HOST=romm-db
      - DB_NAME=romm
      - DB_USER=romm-user
      - DB_PASSWD=change-this-password
      - ROMM_AUTH_SECRET_KEY=change-this-to-a-long-random-secret
      - HASHEOUS_API_ENABLED=true    # looks up covers and details
    volumes:
      - romm_resources:/romm/resources
      - romm_redis_data:/redis-data
      - /mnt/media/games:/romm/library
      - ./assets:/romm/assets
      - ./config:/romm/config
    ports:
      - 8080:8080

  romm-db:
    image: mariadb:latest
    container_name: romm-db
    restart: unless-stopped
    environment:
      - MARIADB_ROOT_PASSWORD=change-this-root-password
      - MARIADB_DATABASE=romm
      - MARIADB_USER=romm-user
      - MARIADB_PASSWORD=change-this-password    # the same as DB_PASSWD
    volumes:
      - mysql_data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      start_period: 30s
      start_interval: 10s
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  mysql_data:
  romm_resources:
  romm_redis_data:
```

Make the secret key with `openssl rand -hex 32`. Once it's running, open `http://<server-ip>:8080`. Your games have to be in folders RomM recognizes, like `/mnt/media/games/roms/snes/`. [Its guide](https://docs.romm.app/latest/getting-started/folder-structure/) lists them.
