# Pi-hole

SignalBox works with Pi-hole 6 and newer.

## Set it up

1. In Pi-hole, go to **Settings → Web interface / API** and press **Configure app password**, then copy it. Your normal web password would work too, but an app password can be revoked on its own if you ever need to.
2. In SignalBox, open **Settings → Services → Network → Pi-hole**, put in its address (like `http://192.168.1.2`), paste the password and press **Test and save**. There's no username.

## What you get

An **Ad blocking** card, which it shares with [AdGuard Home](/docs/services/adguard/) if you run both. It shows queries and blocked queries over the last 24 hours, what share got blocked, whether blocking's on, the most blocked domains, and buttons to **Pause for 5 min** or **Turn blocking back on**.

## Good to know

Pi-hole only allows a few API sessions at once, so SignalBox signs in once and keeps that session going. Pi-hole 5 isn't supported.
