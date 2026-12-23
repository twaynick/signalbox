# Grimmory (BookLore)

Grimmory is the community fork of BookLore, a library for ebooks, comics and audiobooks. If you're still on BookLore, SignalBox works with that too.

Grimmory doesn't have API keys, so SignalBox needs a username and password. You can use your own, or make a local user for it under **Settings → Users**. An account that only signs in through OIDC won't work, because it doesn't have a password.

In SignalBox, open **Settings → Services → Books → Grimmory (BookLore)**, enter its address (usually port `6060`) with the username and password, and press **Test and save**. The password stays on your server. SignalBox signs in once and uses that session for a few minutes at a time.

The **Reading** card then shows the books that account is in the middle of, the newest ones, and how many there are in the library. Tap a cover to open the book in Grimmory.

## Docker Compose

If you don't have Grimmory yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the MariaDB database it needs.

```yaml
services:
  grimmory:
    image: ghcr.io/grimmory-tools/grimmory:latest
    container_name: grimmory
    restart: unless-stopped
    depends_on:
      mariadb:
        condition: service_healthy
    environment:
      - USER_ID=1000
      - GROUP_ID=1000
      - TZ=Etc/UTC
      - DATABASE_URL=jdbc:mariadb://mariadb:3306/grimmory
      - DATABASE_USERNAME=grimmory
      - DATABASE_PASSWORD=change-this-password
    volumes:
      - ./data:/app/data
      - ./bookdrop:/bookdrop
      - /mnt/media/books:/books
    ports:
      - 6060:6060

  mariadb:
    image: lscr.io/linuxserver/mariadb:11.4.8
    container_name: grimmory-db
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - MYSQL_ROOT_PASSWORD=change-this-root-password
      - MYSQL_DATABASE=grimmory
      - MYSQL_USER=grimmory
      - MYSQL_PASSWORD=change-this-password    # the same as DATABASE_PASSWORD
    volumes:
      - ./mariadb:/config
    healthcheck:
      test: ["CMD", "mariadb-admin", "ping", "-h", "localhost"]
      interval: 5s
      timeout: 5s
      retries: 10
```

Once it's running, open `http://<server-ip>:6060`. The first start takes a minute while it sets up the database.
