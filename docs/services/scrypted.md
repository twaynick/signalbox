# Scrypted

Scrypted connects your cameras to HomeKit, Google Home and Alexa. SignalBox can only tell you whether it's running, because Scrypted doesn't have a simple API that lists your cameras. If you want to see your cameras on the dashboard, connect [Frigate](/docs/services/frigate/).

Open **Settings → Services → Home → Scrypted**, enter its plain http address, like `http://192.168.1.20:11080`, and press **Test and save**. You don't need a key.

Its tile on the **Services** card turns red if Scrypted stops answering, and you get an alert if you've set those up.

## Docker Compose

If you don't have Scrypted yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  scrypted:
    image: ghcr.io/koush/scrypted:latest
    container_name: scrypted
    restart: unless-stopped
    network_mode: host
    volumes:
      - ./volume:/server/volume
    logging:
      driver: none    # Scrypted's log is noisy and it keeps its own
    # Uncomment what you have:
    # devices:
    #   - /dev/bus/usb:/dev/bus/usb    # USB Coral
    #   - /dev/dri:/dev/dri            # Intel or AMD graphics
```

Once it's running, open `https://<server-ip>:10443` and make your account. In SignalBox, use the plain http address on port `11080`. The container uses the host's network so HomeKit and your cameras can find it.
