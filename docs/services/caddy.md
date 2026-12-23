# Caddy

Caddy is a web server and reverse proxy that takes care of HTTPS by itself. SignalBox reads its admin API to list your sites, and never changes anything.

## Connect it

1. By default, Caddy's admin API only answers on its own machine. Add `admin 0.0.0.0:2019` to the global options block at the top of your Caddyfile so SignalBox can reach it.
2. Restart Caddy with `systemctl restart caddy`, or restart its container. Reloading doesn't work this first time. It stops with "host not allowed", because the running Caddy still only accepts the old admin address. You can reload as usual after this.
3. In SignalBox, open **Settings → Services → Network → Caddy**, enter `http://` plus Caddy's address and port `2019`, and press **Test and save**.

> The admin API has no password, and it can change Caddy's whole config. Only do this on a network you trust, and keep port 2019 off the internet.

The **Caddy** card then lists each site and where it sends traffic. Upstreams that are failing are red. There's no Open button, since Caddy doesn't have a web page of its own.

## If Caddy refuses SignalBox

Check that the `admin` line is exactly as above and that you've restarted Caddy since you added it. Also check your SignalBox version, because anything older than 0.80.1 can't connect to Caddy 2.11 or newer.

## Docker Compose

If you don't have Caddy yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  caddy:
    image: caddy:2
    container_name: caddy
    restart: unless-stopped
    volumes:
      - ./conf:/etc/caddy
      - ./site:/srv
      - caddy_data:/data
      - caddy_config:/config
    ports:
      - 80:80
      - 443:443
      - 443:443/udp
      - 2019:2019    # the admin API, for SignalBox

volumes:
  caddy_data:
  caddy_config:
```

Caddy needs a Caddyfile before it starts. Save this as `conf/Caddyfile` with your own domain and the app it should go to:

```txt
{
	admin 0.0.0.0:2019
}

signalbox.example.com {
	reverse_proxy 192.168.1.20:1111
}
```

> Port 2019 has no password, and whoever reaches it can change Caddy's config. Never forward it on your router. If SignalBox is in the same compose file, leave out the `2019:2019` line and use `http://caddy:2019` in SignalBox.
