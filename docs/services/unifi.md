# UniFi Network

If your network runs on UniFi (a Dream Machine, Cloud Gateway, Cloud Key or a self-hosted Network server), SignalBox can show you which of your gateways, switches and access points are up and how many devices are connected.

## Set it up

This uses UniFi's official Integration API, which needs UniFi Network 9.0 or newer.

1. In UniFi Network, go to **Settings → Control Plane → Integrations** and create an API key. Copy it right away; UniFi only shows it once.
2. In SignalBox, open **Settings → Services → Network → UniFi Network**.
3. Put in your console's address with `https://`, like `https://192.168.1.1`, paste the key, and press **Test and save**.

UniFi consoles use a self-signed certificate. SignalBox trusts it the first time you save and only that one afterwards.

## What you get

A **Network** card with how many of your UniFi devices are online, how many clients are connected (and how many of those are on Wi-Fi versus wired), and a list of every device with its model and IP. Anything offline goes to the top in red, and devices with a firmware update waiting say so.

If you have more than one site, each one gets its own list.

## Good to know

The API key is read-only as far as SignalBox is concerned. It never restarts or changes anything on your network.
