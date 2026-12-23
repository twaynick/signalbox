# TrueNAS

SignalBox can show whether your TrueNAS pools are healthy, how much space they have, and any alerts.

## Connect it

1. In TrueNAS, click your user at the top right and go to **My API Keys**. On some versions it's under **Credentials → Users**. Add a key and copy it.
2. In SignalBox, open **Settings → Services → Servers → TrueNAS**.
3. Enter TrueNAS's address with `https://`, paste the key and press **Test and save**.

It has to be https. TrueNAS turns off an API key as soon as it's sent over plain http, so SignalBox won't try that. A self-signed certificate is fine. SignalBox trusts it when you first save, and only that one afterwards.

This works with TrueNAS 25.04 and newer through its current API, and with 24.10 and earlier through the older REST API. SignalBox doesn't change anything on it.

## On the dashboard

TrueNAS is on the **Storage servers** card, with Unraid if you have both. Each pool has a bar for its free space and says if it's degraded or unhealthy. If a scrub or resilver is running, you can see how far along it is. Warnings and critical alerts are below the pools, except the ones you've dismissed, and so is the number of apps and VMs that are running.

## Docker Compose

There's no compose file for TrueNAS, because it's the system your server runs. You can use the compose files for other apps on it, though. Go to **Apps → Discover Apps → ⋮ → Install via YAML** and paste one in.
