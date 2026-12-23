# Tailscale

SignalBox can list the machines on your tailnet and tell you which ones need something from you, like approving a new device or renewing a key.

1. In the Tailscale admin console, go to **Settings → Trust credentials** (it used to be called OAuth clients) and generate a new one with the **Devices → Core → Read** scope.
2. Copy the client secret, which starts with `tskey-client-`.
3. In SignalBox, open **Settings → Services → Network → Tailscale**, paste the secret and press **Test and save**. Leave the address as `https://api.tailscale.com`.

You can also use an API access token, but those expire after 90 days at most, so you'd have to come back and replace it. The client secret works until you delete it.

The **Tailnet** card lists your machines with their Tailscale IP, online ones first, and says when the others were last seen. A machine has an amber note if it's waiting for approval, has a Tailscale update, or its key expires within two weeks. The Tailscale tile on the Services card opens the machine list in the admin console.

This works with Tailscale's free plan. SignalBox needs internet access for it, because it asks Tailscale's own servers.

## Docker Compose

You don't need this for SignalBox, because it asks Tailscale's own servers. It's for putting a Docker machine on your tailnet without installing Tailscale on it. Save it as `docker-compose.yml`, go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  tailscale:
    image: tailscale/tailscale:latest
    container_name: tailscale
    hostname: my-server              # its name on your tailnet
    restart: unless-stopped
    network_mode: host
    environment:
      - TS_AUTHKEY=tskey-auth-paste-yours-here
      - TS_STATE_DIR=/var/lib/tailscale
      - TS_USERSPACE=false
    volumes:
      - ./state:/var/lib/tailscale
    devices:
      - /dev/net/tun:/dev/net/tun
    cap_add:
      - NET_ADMIN
      - NET_RAW
```

Make the key in the Tailscale admin console under **Settings → Keys → Generate auth key**. That's a different key from the one SignalBox uses.
