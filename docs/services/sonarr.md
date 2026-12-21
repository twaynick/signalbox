# Sonarr

Sonarr does for TV shows what Radarr does for movies. In SignalBox it handles show requests, the show library with its seasons and episodes, the player, and the "3 of 8 ready" progress on your Watchlist.

## Set it up

1. In Sonarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Sonarr**.
3. Put in Sonarr's address, like `http://192.168.1.20:8989`, paste the key and press **Test and save**.
4. Over in **Settings → Requests**, choose the quality profile, the root folder, and which episodes a new show should get (everything, only new episodes, just the first season and so on).

## What you get

Show requests work just like movies, and your Watchlist shows progress episode by episode.

The library gets a page for each show and each season, with episode pictures and the player.

Admins get a ⋯ menu where they can search again, use **Find releases** to pick a season pack or a single episode by hand, or delete the files for one season or the whole show.

The **Coming up** card on the dashboard lists what's airing over the next 7 days.

## Good to know

- If Sonarr runs under a URL base like `/sonarr`, include it in the address.
- If a season is missing from the season picker, it just means there aren't any files for it yet.
