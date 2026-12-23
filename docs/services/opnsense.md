# OPNsense

SignalBox can show whether your internet connections are up and whether your OPNsense firewall has an update waiting.

1. In OPNsense, open **System → Access → Users** and pick or make a user for SignalBox. It needs the gateway, diagnostics and firmware status privileges.
2. On that user, press **+** under **API keys**. OPNsense downloads a file with a key and a secret in it.
3. In SignalBox, open **Settings → Services → Network → OPNsense**, enter OPNsense's address, paste the key and the secret, and press **Test and save**.

OPNsense normally uses a self-signed certificate. SignalBox trusts the one it sees when you first save, and won't accept a different one after that.

The **Firewall** card says whether each gateway is online, slow, losing packets or down, with its delay and loss. It also has the traffic on each interface since the last boot, and tells you if there's an update.

## Docker Compose

OPNsense is a whole operating system for your router, so there's no compose file for it. [Install it](https://opnsense.org/download/) on its own machine or in a VM.
