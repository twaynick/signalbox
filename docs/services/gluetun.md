# Gluetun

Gluetun is a VPN container that people often put their download clients behind. SignalBox shows whether the VPN is really connected, and what address the rest of the internet sees.

## Give SignalBox a key

SignalBox reads Gluetun's control server, on port `8000` in the container. Current versions of Gluetun need a sign-in for that, so you have to make a key first. This prints one with 22 characters:

```sh
docker run --rm qmcgaw/gluetun genkey
```

The quickest way to use it is an environment variable on the Gluetun container:

```yaml
    environment:
      - HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"apikey","apikey":"paste-your-key-here"}
    ports:
      - 8000:8000/tcp
```

If you want the key to work only for what SignalBox reads, add a role to Gluetun's `config.toml` instead:

```toml
[[roles]]
name = "signalbox"
routes = ["GET /v1/vpn/status", "GET /v1/publicip/ip", "GET /v1/portforward", "GET /v1/dns/status"]
auth = "apikey"
apikey = "paste-your-key-here"
```

Restart Gluetun afterwards. If you have an older Gluetun without a sign-in on the control server, you can skip all of this and leave the key empty.

## Connect it

In SignalBox, open **Settings → Services → Network → Gluetun**, enter `http://<docker-host>:8000`, paste the key and press **Test and save**.

The **VPN** card says Connected or Stopped. It also shows the public IP, its city and country, the network it belongs to, and the forwarded port if your provider gives you one. If you left a route out of the role, that line is missing from the card.

If you have [notifications](/docs/notifications/) on, you hear about it when the VPN stops and when it's connected again.

SignalBox only reads from Gluetun and can't start or stop the VPN.

## Docker Compose

If you don't have Gluetun yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. Make a key with the command at the top of this page and paste it in. The rest of the control server's setup is already in the file.

```yaml
services:
  gluetun:
    image: qmcgaw/gluetun:latest
    container_name: gluetun
    restart: unless-stopped
    cap_add:
      - NET_ADMIN
    devices:
      - /dev/net/tun:/dev/net/tun
    environment:
      - TZ=Etc/UTC
      - VPN_SERVICE_PROVIDER=mullvad    # your VPN provider
      - VPN_TYPE=wireguard
      - WIREGUARD_PRIVATE_KEY=paste-your-private-key-here
      - WIREGUARD_ADDRESSES=10.64.222.21/32
      - HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"apikey","apikey":"paste-your-key-here"}
    volumes:
      - ./gluetun:/gluetun
    ports:
      - 8000:8000/tcp    # the control server, for SignalBox
```

The VPN lines are different for each provider, and some use OpenVPN with a username and password instead. [Gluetun's wiki](https://github.com/qdm12/gluetun-wiki/tree/main/setup/providers) has a page for each one.

To send another container through the VPN, put it in the same file with `network_mode: service:gluetun`, and move its `ports` lines to Gluetun.
