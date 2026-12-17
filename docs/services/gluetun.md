# Gluetun

Gluetun is the VPN container a lot of people put their download clients behind. SignalBox shows whether the VPN is actually connected, the IP and country the outside world sees, and the forwarded port if your provider gives you one.

## Set it up

SignalBox reads Gluetun's control server, which listens on port `8000` inside the container. In current versions of Gluetun every route on it needs a sign-in, so you'll need to give SignalBox an API key first.

1. Make a key: `docker run --rm qmcgaw/gluetun genkey`. It prints a 22-character key.
2. Tell Gluetun about it. The quickest way is an environment variable on the Gluetun container:

```yaml
    environment:
      - HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"apikey","apikey":"paste-your-key-here"}
    ports:
      - 8000:8000/tcp
```

If you'd rather lock it down to just what SignalBox reads, add a role to Gluetun's `config.toml` instead:

```toml
[[roles]]
name = "signalbox"
routes = ["GET /v1/vpn/status", "GET /v1/publicip/ip", "GET /v1/portforward", "GET /v1/dns/status"]
auth = "apikey"
apikey = "paste-your-key-here"
```

3. Restart Gluetun. Then in SignalBox, open **Settings → Services → Network → Gluetun**, put in `http://<docker-host>:8000`, paste the key and press **Test and save**.

On an older Gluetun with no sign-in on the control server, you can leave the key empty.

## What you get

A **VPN** card on the dashboard that says Connected or Stopped, with the public IP, the city and country it's coming out of, the network it belongs to, and the forwarded port. If your role leaves out one of the routes above, that line just doesn't show.

## Good to know

SignalBox only reads from Gluetun. It never starts or stops the VPN.
