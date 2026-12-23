# Nextcloud

SignalBox can show how much space your Nextcloud has left, how many people use it and which app updates are waiting.

1. Sign in to Nextcloud as an **admin** and go to **Personal settings → Security → Devices & sessions**. Type "SignalBox", press **Create new app password**, and copy the username and password it gives you.
2. In SignalBox, open **Settings → Services → Files → Nextcloud**. Enter Nextcloud's address (like `https://cloud.example.com`) with that username and app password, and press **Test and save**.

An app password works even if your account has two-factor sign-in. You can revoke it on the same page at any time without changing your real password.

The **Nextcloud** card has the version, free space, app updates, the number of users, files and shares, and how many people were active today. Those come from Nextcloud's built-in **Server info** app (under Administration settings → System). If that's turned off, the test tells you.

If Nextcloud says the address isn't a "trusted domain", add the address SignalBox uses to `trusted_domains` in Nextcloud's `config.php`.

## Docker Compose

If you don't have Nextcloud yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes a MariaDB database and Redis.

```yaml
services:
  nextcloud:
    image: nextcloud:latest
    container_name: nextcloud
    restart: always
    depends_on:
      - db
      - redis
    environment:
      - MYSQL_HOST=db
      - MYSQL_DATABASE=nextcloud
      - MYSQL_USER=nextcloud
      - MYSQL_PASSWORD=change-this-password
      - REDIS_HOST=redis
    volumes:
      - nextcloud:/var/www/html
    ports:
      - 8080:80

  db:
    image: mariadb:lts
    container_name: nextcloud-db
    restart: always
    command: --transaction-isolation=READ-COMMITTED
    environment:
      - MYSQL_ROOT_PASSWORD=change-this-root-password
      - MYSQL_DATABASE=nextcloud
      - MYSQL_USER=nextcloud
      - MYSQL_PASSWORD=change-this-password    # the same as above
    volumes:
      - db:/var/lib/mysql

  redis:
    image: redis:alpine
    container_name: nextcloud-redis
    restart: always

volumes:
  nextcloud:
  db:
```

Once it's running, open `http://<server-ip>:8080` and make the admin account. Nextcloud only answers at the address you used for that. If you want to use another one later, add it to `trusted_domains` in its `config.php`.
