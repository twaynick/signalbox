# FreshRSS

FreshRSS is a feed reader you host yourself. SignalBox shows how many articles you haven't read and lists the newest ones.

Apps use a separate password, so you don't have to give SignalBox your real one.

1. In FreshRSS, go to **Administration → Authentication** and turn on **Allow API access**.
2. Go to **Profile → API management** and set an API password.
3. In SignalBox, open **Settings → Services → Everyday → FreshRSS**. Enter FreshRSS's address, your FreshRSS username and the API password, and press **Test and save**.

On the **News** card, each article has the feed it came from, and clicking the title opens it. SignalBox doesn't mark articles as read, so they stay unread in your reader app.

## Docker Compose

If you don't have FreshRSS yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  freshrss:
    image: freshrss/freshrss:latest
    container_name: freshrss
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
      - CRON_MIN=2,32    # fetch new articles twice an hour
    volumes:
      - data:/var/www/FreshRSS/data
      - extensions:/var/www/FreshRSS/extensions
    ports:
      - 8080:80

volumes:
  data:
  extensions:
```

Once it's running, open `http://<server-ip>:8080` and go through the setup wizard. Pick SQLite when it asks for a database, and use port `8080` in SignalBox too.
