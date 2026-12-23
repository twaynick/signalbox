# Pi-hole

You need Pi-hole 6 or newer. Pi-hole 5 isn't supported.

1. In Pi-hole, go to **Settings → Web interface / API**, press **Configure app password** and copy it. Your normal web password works too, but you can revoke an app password without changing anything else.
2. In SignalBox, open **Settings → Services → Network → Pi-hole**, enter its address (like `http://192.168.1.2`), paste the password and press **Test and save**. There's no username.

The **Ad blocking** card shows how many queries there were in the last 24 hours, how many of them were blocked, and the domains blocked most often. If blocking breaks something, press **Pause for 5 min**. **Turn blocking back on** ends the pause early.

If you use [AdGuard Home](/docs/services/adguard/) as well, it shares the card and the buttons work on both.

Pi-hole only allows a few API sessions at a time, so SignalBox signs in once and keeps using the same one.

## Docker Compose

If you don't have Pi-hole yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  pihole:
    image: pihole/pihole:latest
    container_name: pihole
    restart: unless-stopped
    environment:
      TZ: Etc/UTC
      FTLCONF_webserver_api_password: change-me
      FTLCONF_dns_listeningMode: ALL
    volumes:
      - ./etc-pihole:/etc/pihole
    ports:
      - 53:53/tcp
      - 53:53/udp
      - 80:80/tcp
      - 443:443/tcp
```

Once it's running, open `http://<server-ip>/admin`. Then set your router's DNS server to this machine's address, so your devices use it.

If Docker says port 53 is already in use, [free it up first](/docs/docker-compose/#port-53-is-already-in-use).
