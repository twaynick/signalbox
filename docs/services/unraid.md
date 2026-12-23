# Unraid

SignalBox can show whether your Unraid array is started, how much space is left, and any disk that's disabled or has errors.

## Connect it

You need Unraid 7.2 or newer, which has the API built in. On older versions, install the Unraid Connect plugin to get it.

1. In Unraid, go to **Settings → Management Access → API Keys** and create a key. The **Viewer** role is enough.
2. In SignalBox, open **Settings → Services → Servers → Unraid**.
3. Enter the address you normally open Unraid at, paste the key and press **Test and save**.

If you get a message about being sent to another address, Unraid is redirecting you to its https address, so use that one. SignalBox trusts a self-signed certificate when you first save.

## On the dashboard

Unraid is on the **Storage servers** card, with TrueNAS if you have both. It shows the state of the array, the free space on the array and each pool, and the progress of a parity check if one's running. Disks that aren't OK are listed, and so are disks at 50°C or warmer. You'll also see unread warnings and alerts, and how many containers and VMs are running.

Click the server's name to open Unraid. SignalBox can't start or stop the array, containers or VMs itself.

## Docker Compose

There's no compose file for Unraid, because it's the system your server runs. If you want to run other apps from these docs on it, look in its **Apps** tab first, because most of them are there.
