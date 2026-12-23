# PhotoPrism

In PhotoPrism, open **Settings → Account → Apps and Devices** and make an app password. Read access is enough. Then open **Settings → Services → Photos → PhotoPrism** in SignalBox, enter PhotoPrism's address (usually port `2342`), paste the app password and press **Test and save**.

The **PhotoPrism** card shows your newest photos and where you took them. It also counts your photos, videos and albums, and says how many photos are waiting for review.

## Docker Compose

If you don't have PhotoPrism yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the MariaDB database it needs.

```yaml
services:
  photoprism:
    image: photoprism/photoprism:latest
    container_name: photoprism
    restart: unless-stopped
    stop_grace_period: 15s
    depends_on:
      - mariadb
    security_opt:
      - seccomp:unconfined
      - apparmor:unconfined
    environment:
      PHOTOPRISM_ADMIN_USER: admin
      PHOTOPRISM_ADMIN_PASSWORD: change-me                 # at least 8 characters
      PHOTOPRISM_AUTH_MODE: password
      PHOTOPRISM_SITE_URL: http://192.168.1.20:2342/       # the address you'll open it at
      PHOTOPRISM_DATABASE_DRIVER: mysql
      PHOTOPRISM_DATABASE_SERVER: mariadb:3306
      PHOTOPRISM_DATABASE_NAME: photoprism
      PHOTOPRISM_DATABASE_USER: photoprism
      PHOTOPRISM_DATABASE_PASSWORD: change-this-password
    working_dir: /photoprism
    volumes:
      - /mnt/media/photos:/photoprism/originals
      - ./storage:/photoprism/storage
    ports:
      - 2342:2342

  mariadb:
    image: mariadb:12.3
    container_name: photoprism-db
    restart: unless-stopped
    stop_grace_period: 15s
    security_opt:
      - seccomp:unconfined
      - apparmor:unconfined
    command: --innodb-buffer-pool-size=512M --transaction-isolation=READ-COMMITTED --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --max-connections=512 --innodb-rollback-on-timeout=OFF --innodb-lock-wait-timeout=120
    environment:
      MARIADB_AUTO_UPGRADE: "1"
      MARIADB_INITDB_SKIP_TZINFO: "1"
      MARIADB_DATABASE: photoprism
      MARIADB_USER: photoprism
      MARIADB_PASSWORD: change-this-password               # the same as above
      MARIADB_ROOT_PASSWORD: change-this-root-password
    volumes:
      - ./database:/var/lib/mysql
```

Once it's running, open `http://<server-ip>:2342`.
