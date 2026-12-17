# Transmission

Transmission is a torrent client.

## Set it up

1. Find Transmission's RPC address. It's usually `http://<ip>:9091`. If it asks for a login, the username and password are `rpc-username` and `rpc-password` in its `settings.json`.
2. In SignalBox, open **Settings → Services → Downloads → Transmission**, put in the address (and the login, if there is one) and press **Test and save**.

## What you get

Your torrents on the Downloads card and page, with **Pause all**, **Resume all** and History. Anything from Transmission 2.x up to 4.x works.

## Good to know

If `rpc-whitelist-enabled` is on in Transmission, add SignalBox's IP to `rpc-whitelist`. Otherwise you'll get "answered 403".
