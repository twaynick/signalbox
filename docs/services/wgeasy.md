# wg-easy

If you use wg-easy for your WireGuard VPN, SignalBox can show who's connected. You need wg-easy 15 or newer.

Open **Settings → Services → Network → wg-easy**, enter its address (usually port `51821`) with your admin username and password, and press **Test and save**. This doesn't work with an account that has two-factor sign-in. If yours does, make a separate admin account without it.

The **VPN peers** card lists each device with its VPN address and how much data it has moved. A device counts as connected if it had a handshake in the last three minutes.

## Docker Compose

If you don't have wg-easy yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  wg-easy:
    image: ghcr.io/wg-easy/wg-easy:15
    container_name: wg-easy
    restart: unless-stopped
    environment:
      - INSECURE=true    # allows plain http, for use at home
    volumes:
      - etc_wireguard:/etc/wireguard
      - /lib/modules:/lib/modules:ro
    ports:
      - 51820:51820/udp    # the VPN
      - 51821:51821/tcp    # the web page
    cap_add:
      - NET_ADMIN
      - SYS_MODULE
    sysctls:
      - net.ipv4.ip_forward=1
      - net.ipv4.conf.all.src_valid_mark=1
      - net.ipv6.conf.all.disable_ipv6=0
      - net.ipv6.conf.all.forwarding=1
      - net.ipv6.conf.default.forwarding=1
    networks:
      wg:
        ipv4_address: 10.42.42.42
        ipv6_address: fdcc:ad94:bacf:61a3::2a

networks:
  wg:
    driver: bridge
    enable_ipv6: true
    ipam:
      driver: default
      config:
        - subnet: 10.42.42.0/24
        - subnet: fdcc:ad94:bacf:61a3::/64

volumes:
  etc_wireguard:
```

Once it's running, open `http://<server-ip>:51821` and go through the setup wizard. On your router, forward UDP port `51820` to this machine, and never `51821`. If you put wg-easy behind an https proxy, take out the `INSECURE` line.
