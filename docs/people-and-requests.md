# People and requests

## Adding people

Go to **Settings → People → Add person**. You set a starting password for them (10 characters or more) and pass it on; they can change it themselves under **Account**.

There are two kinds of people:

- **Members** can search, add things to their own list and watch what's in the library. They never see downloads, settings, anyone else's list, or any service address or key.
- **Admins** can do all of that plus approve requests, see downloads and change settings.

If you change someone's password, they're signed out on every other device. And if someone gets a password wrong 5 times, that username is locked out from that address for 15 minutes.

## Requests

Anyone can search for a movie or show and press **Add to my list**. SignalBox sends it straight to Radarr or Sonarr, so you don't need Seerr or Pulsarr just for requests.

What happens next depends on who asked:

- An admin's request goes through straight away.
- A member's request waits on the **Requests** page until an admin OKs it. If you trust someone, turn on **Approve their requests automatically** for them. Or, to skip approvals for everybody, turn on **Approve everyone's requests automatically** in **Settings → Requests**.

**Settings → Requests** is also where you choose the quality profile, the folder things get saved to, and which episodes Sonarr grabs when a new show is added.

## My list

Everyone has their own list. Each item shows where it's up to, in plain words, so nobody has to ask "is it on yet?". Depending on the item you'll see things like:

- Waiting for OK
- Searching, and when it'll check again
- Not out yet, with the release date
- Downloading, with how far along it is and the time left
- Unpacking or importing
- "3 of 8 ready" for a show that's partly there
- Needs the admin, when an import got stuck
- Not approved, with the reason you gave
- Ready, with a pop-up when it finishes

## Watchlists

SignalBox can also pull in each person's watchlists and show them on their My list.

The **Plex watchlist** comes through [Pulsarr](/docs/services/pulsarr/) if you run it. Without Pulsarr, SignalBox can still read the watchlist for the Plex account whose token you saved in the [Plex settings](/docs/services/plex/).

The **Jellyfin watchlist** works if you have the Jellyfin Enhanced or KefinTweaks plugin. Those plugins use Jellyfin's "liked" flag as the watchlist, so that's what SignalBox reads.

Watchlist items get a little Plex or Jellyfin tag, on the web and on the Roku app's My list too. If something isn't in Radarr or Sonarr yet, there's a **Get it** button next to it. SignalBox matches people up by name, and if it guesses wrong you can fix who's who under **Settings → People**.

## Seerr and Pulsarr

Already using [Seerr](/docs/services/seerr/) (or Overseerr or Jellyseerr) or [Pulsarr](/docs/services/pulsarr/)? Connect them and their requests show up on the Requests page alongside SignalBox's own. Anything waiting for approval can be approved or declined right there, without opening the other app.
