# Technitium DNS

Technitium is a DNS server that can block ads, like Pi-hole.

1. In Technitium, open **Administration → Sessions → Create Token**. Pick a user that can view the dashboard and change settings. The pause button needs the second one.
2. In SignalBox, open **Settings → Services → Network → Technitium DNS**, enter its address (usually port `5380`), paste the token and press **Test and save**.

Its queries from the last day, and how many were blocked, are on the **Ad blocking** card. If you also use Pi-hole or AdGuard Home, they're added together, and the pause buttons work on all of them. **Turn back on** ends the pause early.

## Docker Compose

If you don't have Technitium yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  dns-server:
    image: docker.io/technitium/dns-server:latest
    container_name: technitium
    hostname: dns-server
    restart: unless-stopped
    environment:
      - DNS_SERVER_DOMAIN=dns-server
      - DNS_SERVER_ADMIN_PASSWORD=change-me
    volumes:
      - config:/etc/dns
    ports:
      - 5380:5380/tcp
      - 53:53/udp
      - 53:53/tcp
    sysctls:
      - net.ipv4.ip_local_port_range=1024 65535

volumes:
  config:
```

Once it's running, open `http://<server-ip>:5380`. Sign in as `admin` with the password from the file. Then set your router's DNS server to this machine's address, so your devices use it.

If Docker says port 53 is already in use, [free it up first](/docs/docker-compose/#port-53-is-already-in-use).
