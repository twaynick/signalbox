# Caddy

Caddy is a web server and reverse proxy that handles HTTPS on its own. SignalBox reads its admin API to list your sites.

## Set it up

1. Caddy's admin API only listens on the machine itself by default. To let SignalBox reach it, add `admin 0.0.0.0:2019` to the global options block at the top of your Caddyfile, and only do that on a network you trust, since the admin API has no password.
2. In SignalBox, open **Settings → Services → Network → Caddy**.
3. Put in `http://` plus Caddy's address and port `2019`, and press **Test and save**.

## What you get

A **Caddy** card listing each site name and where it sends traffic, with any upstream that's failing marked in red.

## Good to know

Caddy's admin API can change its whole config, so keep port 2019 off the internet. SignalBox only ever reads from it. There's no Open button for Caddy since it has no web page of its own.
