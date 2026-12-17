# Nginx Proxy Manager

If you use Nginx Proxy Manager for your reverse proxy, SignalBox can show every proxy host, flag the broken ones, and warn you before a certificate runs out.

## Set it up

1. You'll need an email and password that can sign in to Nginx Proxy Manager. Your own admin account works. If you'd rather use a separate user, make sure it's allowed to see all hosts, not just its own.
2. In SignalBox, open **Settings → Services → Network → Nginx Proxy Manager**, put in its admin address (usually port `81`), the email and password, and press **Test and save**.

Accounts with two-factor sign-in turned on can't be used here, because SignalBox has no way to type the code. Make a separate user without it.

## What you get

A **Reverse proxy** card listing your proxy hosts with their domains and where they forward to. Hosts Nginx Proxy Manager marks as offline go to the top with the error nginx gave. Certificates that expire in the next 14 days are flagged, and hosts you've turned off are shown greyed out at the bottom.

If you also run [Traefik](/docs/services/traefik/), its sites go on the same card.

## Good to know

SignalBox signs in once and reuses the session until it runs out, so it doesn't hit Nginx Proxy Manager's sign-in limits.
