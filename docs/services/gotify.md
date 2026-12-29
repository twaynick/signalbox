# Gotify

SignalBox can send its alerts to Gotify, if that's what you use for push notifications.

1. In Gotify, open **Apps**, create an application called SignalBox and copy its token. It has to be an app token, not a client token.
2. In SignalBox, open **Settings → Services → Everyday → Gotify**, enter Gotify's address, paste the token and press **Test and save**. You'll get a "SignalBox is connected" message in Gotify.

From then on, Gotify tells you when a service stops answering (after two checks in a row) and when it's back. You also hear about new requests waiting for approval, a library disk that's almost full, new SignalBox versions, and [problems inside your services](/docs/notifications/), like a VPN that stopped. Tap an alert about a service that's down to open that service.

If you've set an alert topic in ntfy as well, you'll get every alert in both.

## Docker Compose

If you don't have Gotify yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  gotify:
    image: gotify/server:latest
    container_name: gotify
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
      - GOTIFY_DEFAULTUSER_PASS=change-me
    volumes:
      - ./gotify_data:/app/data
    ports:
      - 8080:80
```

Once it's running, open `http://<server-ip>:8080`. Sign in as `admin` with the password from the file. That password only counts the first time it starts, so change it in Gotify after that.
