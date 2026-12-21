# Pulsarr

Pulsarr watches everyone's Plex watchlists and passes what's on them to Radarr and Sonarr.

## Set it up

1. In Pulsarr, go to **System → API keys** and press **Create key**.
2. In SignalBox, open **Settings → Services → Requests → Pulsarr**, put in its address (usually port `3003`), paste the key and press **Test and save**.

## What you get

Each person's Plex watchlist shows up on their Watchlist, with live progress. SignalBox matches Plex users to people by name, and you can fix any mix-ups in **Settings → People**.

Pulsarr's requests also appear on the **Requests** page, where you can approve or decline the ones that are waiting.
