# Pangolin

Pangolin is a self-hosted tunneled reverse proxy, a lot like Cloudflare Tunnels on your own VPS.

## Set it up

1. Turn on Pangolin's integration API (see its docs for the config setting).
2. In Pangolin, open your organization → **API Keys** → **Create**, and let it list sites and resources.
3. In SignalBox, open **Settings → Services → Network → Pangolin**.
4. Put in the integration API's address (like `https://api.example.com/v1`), the key, and your organization ID, then press **Test and save**.

## What you get

Your Pangolin sites online or offline and your resources on the **Tunnels** card, next to Cloudflare Tunnels if you use both.
