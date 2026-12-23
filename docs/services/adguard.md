# AdGuard Home

SignalBox signs in with the same username and password you use for AdGuard Home.

Open **Settings → Services → Network → AdGuard Home** and enter its web address and your login. The port is whatever you picked when you set AdGuard Home up, often `3000` or `80`. Then press **Test and save**.

You'll have an **Ad blocking** card with the queries from the last 24 hours, how many were blocked, and the most blocked domains. When blocking gets in the way of something, press **Pause for 5 min**. **Turn blocking back on** ends the pause early.

If you also use [Pi-hole](/docs/services/pihole/), they share the card, and the buttons work on both at once.

## Docker Compose

If you don't have AdGuard Home yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  adguardhome:
    image: adguard/adguardhome:latest
    container_name: adguardhome
    restart: unless-stopped
    volumes:
      - ./work:/opt/adguardhome/work
      - ./conf:/opt/adguardhome/conf
    ports:
      - 53:53/tcp
      - 53:53/udp
      - 3000:3000/tcp
```

Open `http://<server-ip>:3000` for the setup. It suggests port `80` for the web interface, but this file opens `3000`, so type that instead. Then set your router's DNS server to this machine's address.

If Docker says port 53 is already in use, [free it up first](/docs/docker-compose/#port-53-is-already-in-use).
