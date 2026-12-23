# Cloudflare Tunnels

If you use Cloudflare Tunnels to reach things from outside without opening ports, SignalBox can show you when one goes down.

1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token → Custom token**. Give it **Account → Cloudflare Tunnel → Read** for your account.
2. Copy your **Account ID** from the right side of your account's overview page.
3. In SignalBox, open **Settings → Services → Network → Cloudflare Tunnels**. Leave the address as it is, paste the token and the account ID, and press **Test and save**.

On the **Tunnels** card, each tunnel is healthy, degraded or down. You can also see how many connections it has and which Cloudflare locations they go to.

## Docker Compose

This runs the connector, which stays on at home and keeps the tunnel open. Save it as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  cloudflared:
    image: cloudflare/cloudflared:latest
    container_name: cloudflared
    restart: unless-stopped
    command: tunnel --no-autoupdate run
    environment:
      - TUNNEL_TOKEN=paste-your-tunnel-token-here
```

Cloudflare shows the token when you make the tunnel. It's the long part after `--token` in the command it gives you, and it's different from the API token SignalBox uses.
