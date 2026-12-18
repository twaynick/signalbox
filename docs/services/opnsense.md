# OPNsense

OPNsense is a firewall and router. SignalBox shows whether your internet connections are up and whether an update is waiting.

## Set it up

1. In OPNsense, open **System → Access → Users** and pick (or make) a user for SignalBox. Give it the gateway, diagnostics and firmware status privileges.
2. On that user, under **API keys**, press **+**. A file downloads with a key and a secret.
3. In SignalBox, open **Settings → Services → Network → OPNsense**.
4. Put in OPNsense's address, paste the key and the secret and press **Test and save**.

## What you get

A **Firewall** card with each gateway (online, slow, losing packets or down, with its delay and loss), traffic per interface since the last boot, and whether an update is out.

## Good to know

Most OPNsense boxes use a self-signed certificate. SignalBox trusts the one it sees the first time you save and then only that one, so nobody can quietly swap it.
