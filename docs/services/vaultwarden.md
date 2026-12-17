# Vaultwarden

Vaultwarden is a lightweight Bitwarden server. Since it holds your passwords, SignalBox deliberately does very little with it: it checks that it's up and which version it's running, and that's it.

## Set it up

There's nothing to sign in with. In SignalBox, open **Settings → Services → Security → Vaultwarden**, put in the address you normally open Vaultwarden at, and press **Test and save**.

## What you get

Vaultwarden shows up on the **Services** card with its status light and version, so you'll know quickly if it goes down.

## Good to know

SignalBox only calls Vaultwarden's `/api/alive` and `/api/version`. Neither needs a sign-in, and neither has anything to do with your vault.
