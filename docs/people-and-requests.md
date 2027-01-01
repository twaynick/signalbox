# People and requests

## Adding people

Go to **Settings → People → Add person**. Give them a starting password of at least 10 characters. They can change it later under **Account**.

Most people should be **members**. A member can search, add things to their own Watchlist and watch what's in the library. They don't see downloads, settings, other people's Watchlists, or the address or key of any service. **Admins** can do everything a member can, and they also approve requests, see downloads and change settings.

You can also add someone from a Shared TV, with **Add profile** on "Who's watching?" (see the [Roku guide](/docs/roku/)). They don't get a password, so they have a **Shared TVs only** tag here until you press **Set a password**. SignalBox doesn't look for a Plex or Jellyfin account with their name before that either, because anyone with the remote could have typed it. You can still pick their accounts by hand.

## Names

Your name is what people see on "Who's watching?" and next to your requests. You can change it under **Account → Name** on the web, or under **Settings** on your own TV. The username you sign in with stays the same. Two people can't have the same name, and you can't change names from a Shared TV, since anyone in the room could do it.

Admins can change anyone's name under **Settings → People → Change name**. If someone keeps picking names you don't want on your server, turn on **Only admins can change this name** there.

SignalBox also uses names to match people to their Plex and Jellyfin accounts, but only the username and any name an admin gave them. A name someone picks for themselves won't change the match. If you rename someone and they lose their match, pick their account by hand on the same page.

## Passwords

If you change someone's password, they're signed out on all their other devices. After 5 wrong passwords, that username is locked out from that address for 15 minutes.

Anyone can also turn on [two-factor sign-in](/docs/two-factor/) for their own account. Those people have a **Two-factor** tag under **Settings → People**, and you can turn it off there if someone loses their phone.

## Removing someone

**Settings → People → Remove** deletes the account and everything SignalBox kept for it: watch progress and history, star ratings, requests, the Watchlist, playlists and settings. TVs that person linked have to be linked again, including a Shared TV if they're the one who set it up. There's no undo, so [make a backup](/docs/updates-and-backups/) first if you might want any of it back.

The movies and shows they asked for stay in Radarr and Sonarr, and in your library. Plex, Jellyfin, Seerr and Pulsarr also keep what they have about that person. If you want that gone too, delete it there.

Before 0.96, removing someone left their old progress and requests behind. SignalBox deletes those leftovers the first time it starts after the update.

## Kids' limits

Under **Settings → People → Can watch**, you can set the highest rating a member can watch:

- **Teens**: up to PG-13 and TV-14
- **Kids**: up to PG and TV-PG
- **Little kids**: G, TV-Y7 and TV-G

Anything above that disappears for them: the Library, Home, Continue watching, More like this, Picked for you, Recently added, the calendar and search. If they open a link to it, SignalBox won't play the file. Ratings come from Radarr and Sonarr, and number ratings from other countries (like 12 or FSK 16) work too. If a title has no rating, SignalBox can't tell whether it's OK, so it hides that one as well.

Someone with a limit can only request titles within it. Those requests always wait for an admin, even if automatic approval is on. You can't put a limit on an admin.

## Profile PINs

Anyone using a shared TV can pick any profile from "Who's watching?". If you don't want the kids opening yours, set a 4-digit PIN under **Account → Profile PIN**, and shared TVs will ask for it first. You need your password to change or remove the PIN later.

If someone forgets theirs, an admin can use **Settings → People → Clear PIN**. After 5 wrong tries, the TV has to wait 5 minutes.

## Requests

Search for a movie or show and press **Add to Watchlist**, and SignalBox sends it to Radarr or Sonarr. You don't need Seerr or Pulsarr for this.

When an admin asks for something, it goes straight through. When a member does, it waits on the **Requests** page for an admin to OK it. If there's someone whose requests you'd always approve, turn on **Approve movies automatically** or **Approve shows automatically** under their name in **Settings → People**. **Settings → Requests** has the same two switches for the whole house.

Movies and shows are separate because Sonarr starts searching as soon as a show goes through, and it often ends up with single episodes. If you'd rather pick season packs yourself, leave shows off. When one is waiting on the **Requests** page, press **Approve without searching**. It's added to Sonarr, and you can open it and choose a pack under **⋯ → Find releases**. New episodes still download as they air. For a show you add yourself, search for it on the **Watchlist** page and press **Add without searching**.

**Settings → Requests** also has the quality profile, the folder things are saved to, and which episodes Sonarr gets when someone adds a show.

Sometimes the same title gets asked for more than once, by different people, or in Seerr or Pulsarr as well as here. The **Requests** page shows it on one line with everyone's name and a tag for each app, and **Approve** and **Deny** answer all of them. Radarr and Sonarr only keep one entry per title, so it won't download twice. A 4K request in Seerr is on its own line, because that's a separate copy.

## Search

Click the magnifying glass at the top of any page, or press the **/** key. It searches movies, shows, music and books, along with titles you could add. The things you already have come first. The rest are under **Add to your Watchlist**.

## Watchlist

Everyone has their own Watchlist, and each title on it says how it's doing:

- Waiting for OK
- Searching, and when it'll check again
- Not out yet, with the release date
- Downloading, with how far along it is and the time left
- Unpacking or importing
- "3 of 8 ready", for a show you have some of
- Needs the admin, when an import got stuck (admins can [fix it](/docs/services/radarr/) on the Downloads page)
- Not approved, with the reason the admin gave
- Ready

A message pops up in SignalBox when something finishes. To hear about it when SignalBox is closed, turn on [notifications](/docs/notifications/) on your Account page.

You can also put things on your Watchlist that are already in the library, so you remember to watch them. On the web and the TV apps, use the bookmark button next to **Play** (**Add to Watchlist**), and press it again to take the title off. Taking something off your list never deletes it.

## Watched and unwatched

On the web, press the tick next to an episode, **Mark season watched** on a season, or **Mark watched** on a movie or show. On a TV, movies have **Mark watched** and shows have **Watched…**. This only changes your own history, not anyone else's.

## Star ratings and Picked for you

Give a movie or show one to five stars on its page. On the web they're under the buttons, and on a TV it's the star button (**Rate it**). To take a rating off, press the same star again, or pick **Remove my rating** on a TV. On a Roku, go left past the first star until it says **No rating**.

Once you've given something four or five stars, you get a **Picked for you** row in the Library and on your TV's Home. It has things from your own library that you haven't started or rated yet, and usually says which title it's based on. SignalBox looks at the genres you rate high and low, and at the series, studio or network. One or two stars push similar things away. **More like this** takes your ratings into account too. The more you rate, the better it gets.

Your ratings are your own: they don't change what anyone else gets, and other people don't see them. They stay on your server, and aren't sent to Plex or Jellyfin. If you delete a movie, SignalBox remembers what you thought of it. Kids' limits apply here as well.

## Cast

Movies, shows and episodes have a **Cast** row, and an episode's page also lists its guest stars. Pick someone to see what you already have with them in it, then other movies and shows they've been in, with the best known first. You can open any of those and add it to your Watchlist. Profiles with a rating limit only see titles within it.

You get the most complete list from TMDB. SignalBox uses it through Seerr if you've connected that, or with a free TMDB key saved under **Settings → Video playback**. If you have neither, it asks [Wikidata](https://www.wikidata.org), which doesn't need an account. That has the well-known titles, but smaller parts may be missing and there's no biography.

For movies, the cast itself comes from Radarr. Sonarr doesn't keep one for shows, so SignalBox gets it from Seerr or TMDB, or from [TVmaze](https://www.tvmaze.com) if you don't use either. A brand new episode may not have its guest stars listed yet.

## Trending

The **Trending** row on Home has popular movies and shows, on the web and in the TV apps. If you already have one, it says so and opens its usual page. The others open a page with a description, the trailer and **Add to Watchlist**, which works the same as adding something from Search, approvals included. Rating limits apply here too.

This works without connecting anything extra. Movies come from Radarr, which knows what's trending on TMDB. Sonarr has no list like that, so shows come from Seerr, or from TMDB if you saved a key under **Settings → Video playback**. If you have neither, SignalBox asks [TVmaze](https://www.tvmaze.com) for popular shows with new episodes this week. Seerr or a TMDB key also gets you the cast on pages for movies you don't have.

If only you don't want the row on your TV, hide it under **Settings → Home rows** there. To turn it off for everyone, turn off **Show a Trending row on Home** under **Settings → Requests**. SignalBox then stops looking any of this up.

## Watchlists from Plex and Jellyfin

If people already keep a watchlist in Plex or Jellyfin, SignalBox can show it on their Watchlist here. Those titles have a small Plex or Jellyfin tag, on the web and in the Roku app. If one isn't in Radarr or Sonarr yet, there's a **Get it** button next to it.

For **Plex**, connect [Pulsarr](/docs/services/pulsarr/) to get everyone's watchlist. Without it, SignalBox can only read the one for the account whose token you saved in the [Plex settings](/docs/services/plex/).

For **Jellyfin**, you need the Jellyfin Enhanced or KefinTweaks plugin. They use Jellyfin's "liked" flag as the watchlist, so that's what SignalBox reads.

SignalBox matches people by name. If it gets someone wrong, change it under **Settings → People**.

## Watch progress from Plex and Jellyfin

If you're halfway through something in Plex or Jellyfin, it shows up in Continue watching here with the time you have left. The bars and watched marks on posters, seasons and pages match too. What you watch or mark in SignalBox also goes back to both of them.

This starts by itself when you connect Plex or Jellyfin. SignalBox checks every couple of minutes, and again when you open Home. If you've watched the same title in more than one place, it goes with the most recent.

**Jellyfin** works for everyone, matched by name. **Plex** is harder, because each person's progress is behind their own sign-in. The account whose token you saved already works, and SignalBox assumes that's the first admin. Everyone else has to connect their Plex account once. They can press **Connect Plex** on their Account page, or you can do it for them:

1. Go to **Settings → People**, open **Plex and Jellyfin** under their name (it says Audiobookshelf too if you've connected that) and press **Connect Plex**. You'll get a link.
2. Open the link in a private window and sign in to Plex as that person. In a normal window, Plex may just use your own account.

The sign-in is on Plex's own page, so SignalBox never sees the password. What it keeps is a key to your Plex server for that person, not to their whole Plex account. You have to share your server with them in Plex first. Managed users in a Plex Home don't have a sign-in of their own, so you can't connect those.

Under **Plex and Jellyfin** you can also change who's who or turn the syncing off for someone. There's a switch to stop sending their SignalBox progress back, and **Sync now** if you don't want to wait. If you turn a server off, the progress that came from it is removed.

SignalBox matches titles by their TMDB, TheTVDB or IMDb id in Radarr and Sonarr, so something that's only in Plex or Jellyfin won't show up here. If you mark something unwatched in Plex or Jellyfin, it can take up to 12 hours to change here unless you press **Sync now**.

Audiobooks work the same way with [Audiobookshelf](/docs/services/audiobookshelf/), but for one person.

SignalBox doesn't copy progress between Plex and Jellyfin. [WatchState](https://github.com/arabcoders/watchstate) does that, and you can run both.

## Year in review

Everyone has a page with their own year: hours watched, top shows and movies, the biggest day, and how many movies and shows they added to the library. It's on the **Account** page under **See your year**, and on a TV it's **Your year** in Settings. From December 10 to the end of January there's also a line about it on the dashboard, which you can hide. Nobody can open someone else's page, not even an admin.

It covers what that person watched in SignalBox, Plex and Jellyfin. Often two of them saw the same thing, because SignalBox passes on what you finish, so it compares the times and counts it once.

How exact the hours are depends on what you've connected:

- Plex only remembers when you finished something, not how long you watched. SignalBox uses the length of the title. If [Tautulli](/docs/services/tautulli/) is connected, it knows the real time, and that's used instead.
- Jellyfin only remembers the last time you played each title, so if you've watched a movie there three times, it counts once. Connect [Jellystat](/docs/services/jellystat/) and all three count, with real times.
- SignalBox started counting its own plays in 0.95. Anything older comes from the other two.

Marking a whole season as watched in Plex doesn't add hours. If you mark a single movie there, Plex records it like any other viewing, so it does count.

Jellyfin uses the same account as watch progress. For Plex, SignalBox reads the history with your saved token, so people don't have to press **Connect Plex** first, as long as their Plex username is the same as their SignalBox username or the name you gave them. A name they picked themselves doesn't count, so nobody can get to someone else's year by renaming themselves. Anyone who connected Plex before 0.98.1 under a different name has to connect it once more, and their page says so. Turning a server off under **Settings → People → Plex and Jellyfin** leaves it out of their year too.

A title counts as added when it went into Radarr or Sonarr because they asked for it, on their Watchlist, their Plex watchlist, or in Seerr, Pulsarr or Ombi. If it was already in the library, it doesn't count.

The first time you open it, a long Plex history can take a little while. You'll see SignalBox's part first and the rest fills in.

## Seerr and Pulsarr

If you already use [Seerr](/docs/services/seerr/) (or Overseerr or Jellyseerr) or [Pulsarr](/docs/services/pulsarr/), connect it and its requests join SignalBox's own on the Requests page. You can approve or decline them there without opening the other app. The switches for automatic approval only cover requests made in SignalBox. Seerr and Pulsarr have their own rules for what goes straight through and whether Sonarr searches, so set those in the app itself.
