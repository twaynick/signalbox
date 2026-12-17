# TrueNAS

SignalBox can show how your TrueNAS pools are doing, how much space they have, scrubs and resilvers in progress, active alerts, and what's running.

## Set it up

1. In TrueNAS, click your user at the top right and go to **My API Keys** (on some versions it's under **Credentials → Users**). Add a key and copy it.
2. In SignalBox, open **Settings → Services → Servers → TrueNAS**.
3. Put in TrueNAS's address with `https://` and paste the key, then press **Test and save**.

Please use https here. TrueNAS switches off an API key the moment it's sent over plain http, so SignalBox won't even try. A self-signed certificate is fine: SignalBox trusts it the first time you save and only that one afterwards.

## What you get

TrueNAS shows up on the **Storage servers** card, next to Unraid if you have both. Each pool gets a bar with its free space, a note if it's degraded or otherwise unhealthy, and the progress of any scrub or resilver. Active warnings and critical alerts show underneath (dismissed ones are left out), along with how many apps and VMs are running.

## Good to know

SignalBox works with TrueNAS 25.04 and newer through its current API, and falls back to the older REST API on 24.10 and earlier. It only reads.
