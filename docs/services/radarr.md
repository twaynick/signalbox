# Radarr

Radarr is the thing that finds and downloads your movies. SignalBox leans on it for a lot: movie requests, the movie library, the video player, and the progress you see on everyone's Watchlist.

## Set it up

1. In Radarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Radarr**.
3. Put in Radarr's address, like `http://192.168.1.20:7878`, paste the key and press **Test and save**.
4. Then go to **Settings → Requests** and pick the quality profile and root folder you want new movies to use.

## What you get

When someone searches for a movie and presses **Add to Watchlist**, it goes straight to Radarr (once you've approved it, if they're a member).

Every movie Radarr has shows up in the library with its poster, cast, a **More like this** row and the video player.

As an admin you also get a ⋯ menu on each movie. From there you can search again, have Radarr re-read the files, use **Find releases** to look through your indexers and pick a release yourself, delete files, or jump to the movie in Radarr.

On the dashboard, Radarr feeds **Coming up** and **Recently added**.

## Good to know

- To actually play movies in the browser, SignalBox needs to see the files too. That's covered in [video playback](/docs/video-playback/).
- If Radarr runs under a URL base like `/radarr`, include it in the address: `http://192.168.1.20:7878/radarr`.
