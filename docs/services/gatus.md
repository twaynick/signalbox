# Gatus

Gatus checks your sites and services on a schedule and keeps track of which ones are up. If you also run [Uptime Kuma](/docs/services/uptimekuma/), both show up together on the same card.

## Set it up

In SignalBox, open **Settings → Services → Monitoring → Gatus** and put in its address (usually port `8080`).

If you haven't turned on any security in Gatus, leave the username and password empty and press **Test and save**.

If you have `security.basic` set in Gatus's config, enter that username and the actual password. Not the bcrypt hash from the config file, the password you hashed to make it.

## What you get

Every Gatus endpoint goes on the **Uptime** card with a status light, its last response time and its uptime over the last 24 hours. Groups show in front of the name, like "home / Router". Anything down moves to the top, and if you hover over it you'll see the error Gatus got.

## Good to know

Gatus has no API keys, and SignalBox can't sign in through OIDC. If you use OIDC to protect Gatus, SignalBox won't be able to read it.
