# Tailscale

SignalBox can show every machine on your tailnet, whether it's online, and which ones need you to do something, like approve a new device or renew a key that's about to expire.

## Set it up

You can give SignalBox either an OAuth client secret or an API access token. Go with the OAuth client if you can. Access tokens expire after 90 days at most, so you'd be back here every few months, while an OAuth client secret keeps working until you delete it.

1. In the Tailscale admin console, go to **Settings → Trust credentials** (it used to be called OAuth clients) and generate a new one.
2. Give it the **Devices → Core → Read** scope. That's all it needs.
3. Copy the client secret. It starts with `tskey-client-`.
4. In SignalBox, open **Settings → Services → Network → Tailscale**, paste the secret, and press **Test and save**. Leave the address as `https://api.tailscale.com`.

## What you get

A **Tailnet** card listing your machines with their Tailscale IP, online ones first. Offline machines show when they were last seen. A machine gets an amber note if it's waiting for approval, its key expires within two weeks, or there's a Tailscale update for it.

The Tailscale tile on the Services card opens your admin console's machine list.

## Good to know

This talks to Tailscale's own servers at api.tailscale.com, so SignalBox needs to reach the internet for it. It works on Tailscale's free plan.
