# Plex

If you watch through Plex, connecting it lets SignalBox show what's streaming and what's new.

## Set it up

1. First you need your Plex token. Open any movie in Plex's web app, choose **⋯ → Get Info → View XML**, and copy whatever comes after `X-Plex-Token=` at the end of the address.
2. In SignalBox, open **Settings → Services → Watch → Plex**, put in the server address (usually `http://<ip>:32400`), paste the token and press **Test and save**.

## What you get

**Now playing** shows what people are streaming from Plex, whether it's Direct Play or Transcoding, and the bandwidth. New titles show up in **Recently added**.

You also get the Plex watchlist of whichever account the token belongs to, on that person's Watchlist. That's when [Pulsarr](/docs/services/pulsarr/) isn't connected. If it is, everyone's watchlist shows instead.

It also syncs watch progress: what you started in Plex shows in Continue watching, and what you watch in SignalBox goes back to Plex. That works for your account right away, and for everyone else once their Plex account is connected. [How that works](/docs/people-and-requests/#watch-progress-from-plex-and-jellyfin).

## Good to know

That token is effectively the key to your Plex account. SignalBox keeps it on the server and never sends it to a browser or a TV. If you want play history and stats as well, add [Tautulli](/docs/services/tautulli/).
