# pfSense

pfSense doesn't come with a REST API, so you have to add one before SignalBox can read it.

1. Install the REST API package (pfrest) from its GitHub releases page. Its readme has the command to run on pfSense.
2. In pfSense, open **System → REST API → Keys** and add a key.
3. In SignalBox, open **Settings → Services → Network → pfSense**, enter pfSense's address, paste the key and press **Test and save**.

If pfSense has a self-signed certificate, SignalBox trusts it when you first save, and only that one afterwards.

The **Firewall** card says whether your gateways are up, with their delay and loss. It also shows the traffic on each interface, and pfSense's CPU, memory and uptime. OPNsense uses the same card if you have both.

## Docker Compose

pfSense is a whole operating system for your router, so there's no compose file for it. [Install it](https://www.pfsense.org/download/) on its own machine or in a VM.
