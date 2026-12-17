# Unraid

SignalBox can keep an eye on your Unraid server: whether the array is started, how much space is left, any disk that's disabled or throwing errors, parity checks, and what's running.

## Set it up

This uses Unraid's built-in API, which comes with Unraid 7.2 and newer. On older versions you can get it by installing the Unraid Connect plugin.

1. In Unraid, go to **Settings → Management Access → API Keys** and create a key. The **Viewer** role is enough.
2. In SignalBox, open **Settings → Services → Servers → Unraid**.
3. Use the address you normally open Unraid at and paste the key, then press **Test and save**.

If Unraid uses a self-signed certificate, SignalBox trusts it the first time you save. If you get a message about being sent to another address, Unraid is redirecting to its https address. Use that one instead.

## What you get

Unraid shows up on the **Storage servers** card (TrueNAS goes there too, if you have one). You'll see the array state, free space on the array and each pool, a running parity check with its progress, any disk that isn't OK, disks running at 50°C or warmer, unread warnings and alerts, and how many containers and VMs are running.

The server's name opens Unraid's own web page.

## Good to know

SignalBox only reads. It can't start or stop the array, containers or VMs through this.
