# Jellyfin

If you watch through Jellyfin, connecting it lets SignalBox show what's playing and what's new.

## Set it up

1. In Jellyfin, go to **Dashboard → API Keys** and press **+**. Call it "SignalBox".
2. In SignalBox, open **Settings → Services → Watch → Jellyfin**, put in its address (usually port `8096`), paste the key and press **Test and save**.

## What you get

**Now playing** shows who's watching what on Jellyfin, with the poster, the episode, the quality, whether it's Direct Play or Transcoding, and the bandwidth it's using. New titles show up in **Recently added**.

If you have the Jellyfin Enhanced or KefinTweaks plugin, everyone's Jellyfin watchlist appears on their Watchlist too. Those plugins use Jellyfin's "liked" flag as the watchlist. SignalBox matches Jellyfin users to people by name, and you can fix any mismatches in **Settings → People**.

Watch progress syncs both ways too, for everyone whose name matches a Jellyfin user. [How that works](/docs/people-and-requests/#watch-progress-from-plex-and-jellyfin).
