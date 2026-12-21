# Seerr (Overseerr, Jellyseerr)

Seerr is what Overseerr and Jellyseerr turned into when they merged, and SignalBox works with all three. You don't need it for requests, since SignalBox does those itself. But if your household already uses it, SignalBox will show its requests too.

## Set it up

1. In Seerr, go to **Settings → General** and copy the **API Key**.
2. In SignalBox, open **Settings → Services → Requests → Seerr**, put in its address (usually port `5055`), paste the key and press **Test and save**.

## What you get

Seerr's requests appear on SignalBox's **Requests** page next to SignalBox's own, with live progress from Radarr and Sonarr. Anything waiting for approval can be approved or declined right there. If the same title was also requested in Pulsarr or SignalBox, it's one line with a tag for each.
