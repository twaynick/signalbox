# pfSense

pfSense is a firewall and router. It doesn't come with a REST API, so you add one first.

## Set it up

1. Install the REST API package (pfrest) from its GitHub releases page. Its readme has the one command to run on pfSense.
2. In pfSense, open **System → REST API → Keys** and add a key.
3. In SignalBox, open **Settings → Services → Network → pfSense**.
4. Put in pfSense's address, paste the key and press **Test and save**.

## What you get

Your gateways (up or down, with delay and loss), traffic per interface, and CPU, memory and uptime on the **Firewall** card. If you run OPNsense somewhere too, they share it.

## Good to know

Like OPNsense, a self-signed certificate is trusted the first time you save, and only that one after.
