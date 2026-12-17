# Uptime Kuma

## Set it up

1. In Uptime Kuma, go to **Settings → API Keys → Add API Key** and copy the key. It starts with `uk`.
2. In SignalBox, open **Settings → Services → Monitoring → Uptime Kuma**, put in its address (usually port `3001`), paste the key and press **Test and save**.

## What you get

An **Uptime** card with every monitor and a status light for each. Anything that's down goes to the top in red. You also get response times, 24-hour uptime, and a heads-up on any certificate expiring in the next 14 days. The card's header sums it up, like "1 down" or "12/12 up".

## Good to know

SignalBox reads Uptime Kuma's `/metrics` page using the API key. Groups themselves aren't shown, but the monitors inside them are.
