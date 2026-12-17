# Syncthing

Connect Syncthing to see at a glance whether your folders are in sync.

## Set it up

1. In Syncthing's web GUI, go to **Actions → Settings → General** and copy the **API Key**.
2. In SignalBox, open **Settings → Services → Files → Syncthing**, put in the GUI address (usually port `8384`), paste the key and press **Test and save**.

> By default Syncthing's GUI often only listens on `127.0.0.1`, and SignalBox can't reach that. Change the GUI listen address to `0.0.0.0:8384` under **Settings → GUI**, and keep a GUI password set.

## What you get

A **Syncthing** card that shows each folder as up to date, syncing (with a percentage and how much is left), paused, or in trouble. It also shows which devices are connected, and has a **Rescan all** button.

Every Syncthing install is separate, so SignalBox shows the one you connected it to and the devices that one shares with.
