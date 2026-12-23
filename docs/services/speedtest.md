# Speedtest Tracker

You need Speedtest Tracker 1.0 or newer.

1. In Speedtest Tracker, go to **API Tokens → Create**. Give the token **Read results**. If you want to start tests from SignalBox, add **Run speedtest**.
2. In SignalBox, open **Settings → Services → Monitoring → Speedtest Tracker**, enter its address, paste the token and press **Test and save**.

The **Internet speed** card has your latest download, upload and ping, along with the ISP and the server it used. There's a bar for each recent test, their average, and a **Run a test** button.

## Docker Compose

If you don't have Speedtest Tracker yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  speedtest-tracker:
    image: lscr.io/linuxserver/speedtest-tracker:latest
    container_name: speedtest-tracker
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - APP_KEY=paste-your-key-here
      - APP_URL=http://192.168.1.20:8080    # the address you'll open it at
      - DB_CONNECTION=sqlite
      - SPEEDTEST_SCHEDULE=0 */6 * * *      # every 6 hours
    volumes:
      - ./config:/config
    ports:
      - 8080:80
```

It won't start without an app key. This makes one. Paste in the whole line it prints, including `base64:`.

```sh
echo "base64:$(openssl rand -base64 32)"
```

Once it's running, open `http://<server-ip>:8080`. The first sign-in is `admin@example.com` with the password `password`, so change both.
