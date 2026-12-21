# Trailarr

Trailarr downloads trailers for everything in Radarr and Sonarr and saves each one next to its movie or show. SignalBox already plays trailer files like any other video, so once Trailarr has one, the **Trailer** button starts it straight away on the web and on every TV, Roku included.

## Set it up

1. Install Trailarr and connect it to Radarr and Sonarr (it walks you through this the first time). Its address is usually port `7889`.
2. In Trailarr, go to **Settings → About** and copy the **API Key**.
3. In SignalBox, open **Settings → Services → Library → Trailarr**, put in its address, paste the key and press **Test and save**.

Trailarr needs to see your media folders at the same paths Radarr and Sonarr use, so the trailers land in the right place. If your Radarr and Sonarr run in Docker, give Trailarr the same folder mappings they have.

## What you get

- A **Trailers** card on the dashboard: how many of your movies and shows have a trailer, what Trailarr is downloading right now, and anything that keeps failing, with Trailarr's reason.
- On a Roku, pressing **Trailer** on something that doesn't have one yet asks Trailarr for it. The TV waits while it downloads (usually under a minute), then plays it. After that it's there for everyone.
- Admins get **Get the trailer (Trailarr)** in the ⋯ menu on movie and show pages.

Trailarr picks the trailer with its own trailer profiles. SignalBox asks for the profile that's turned on for movies (or for shows) with the highest priority. If you've only set up a profile for movies, add one for shows under **Trailarr → Settings → Profiles** as well.

Things you find in search and haven't added yet aren't in Radarr or Sonarr, so Trailarr can't help with those. They still play from YouTube, as described in the [video playback guide](/docs/video-playback/).
