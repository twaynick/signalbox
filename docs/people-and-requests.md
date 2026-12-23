# People and requests

## Adding people

Go to **Settings → People → Add person**. You set a starting password for them (10 characters or more) and pass it on; they can change it themselves under **Account**.

There are two kinds of people:

- **Members** can search, add things to their own Watchlist and watch what's in the library. They never see downloads, settings, anyone else's Watchlist, or any service address or key.
- **Admins** can do all of that plus approve requests, see downloads and change settings.

## Names

Everyone can change the name people see, under **Account → Name** on the web or **Settings** on their own TV. It's what shows on "Who's watching?" and next to their requests. Their username, the one they sign in with, stays the same. Two people can't pick the same name, and names can't be changed from a Shared TV, because anyone in the room could do it.

As an admin you can change anyone's name under **Settings → People → Change name**. If somebody keeps picking something you don't want on your server, turn on **Only admins can change this name** there and it stays the way you set it.

A name someone picks for themselves doesn't affect which Plex or Jellyfin account they're matched with. Only their username and a name you gave them count for that. If you rename someone and the match goes away, pick their account by hand on the same page.

## Passwords

If you change someone's password, they're signed out on every other device. And if someone gets a password wrong 5 times, that username is locked out from that address for 15 minutes.

If you want more than a password, everyone can turn on [two-factor sign-in](/docs/two-factor/) for their own account. People who have it on show a **Two-factor** tag under **Settings → People**, and you can turn it off there for someone who lost their phone.

## Kids' limits

You can cap what a member can watch at a rating, under **Settings → People → Can watch**:

- **Teens**: up to PG-13 and TV-14
- **Kids**: up to PG and TV-PG
- **Little kids**: G, TV-Y7 and TV-G

The rating comes from Radarr and Sonarr. Anything above the limit disappears for that person everywhere: the Library, Home, Continue watching, More like this, Recently added, the calendar and search. If they try a link to it anyway, SignalBox won't play the file. Things with no rating are hidden too, because SignalBox can't tell what's in them. Number ratings from other countries (like 12 or FSK 16) work as well.

A limited person can only request titles within their limit, and their requests always wait for an admin, even if automatic approval is on. Admins never have a limit.

## Profile PINs

On a shared TV anyone can pick anyone's profile from "Who's watching?". To stop a kid from picking yours, give your profile a PIN under **Account → Profile PIN**. Shared TVs then ask for the 4 numbers before they open your profile. Changing or turning off a PIN later needs your password.

If someone forgets theirs, an admin can clear it under **Settings → People → Clear PIN**. After 5 wrong PINs, the TV has to wait 5 minutes before it can try again.

## Requests

Anyone can search for a movie or show and press **Add to Watchlist**. SignalBox sends it straight to Radarr or Sonarr, so you don't need Seerr or Pulsarr just for requests.

To mark something watched or unwatched, use the tick next to an episode, **Mark season watched** on a season, or **Mark watched** on a movie or show. On a TV it's **Mark watched** on a movie and **Watched…** on a show. Everyone's watched list is their own.

The magnifying glass at the top of every page (or the **/** key) searches everything at once: movies and shows you have, music, books, and titles you could add. What you already have comes first, and things you don't have yet show up under **Add to your Watchlist**.

What happens next depends on who asked:

- An admin's request goes through straight away.
- A member's request waits on the **Requests** page until an admin OKs it. If you trust someone, turn on **Approve their requests automatically** for them. Or, to skip approvals for everybody, turn on **Approve everyone's requests automatically** in **Settings → Requests**.

If the same title was asked for more than once, by different people or in Seerr or Pulsarr as well as here, the **Requests** page shows it as one line with everyone's name and a tag for each app. **Approve** and **Deny** answer all of them together. It won't download twice either, because Radarr and Sonarr only keep one entry per title. A 4K request in Seerr stays on its own line, since that's a separate copy.

**Settings → Requests** is also where you choose the quality profile, the folder things get saved to, and which episodes Sonarr grabs when a new show is added.

## Watchlist

Everyone has their own Watchlist. Each item shows where it's up to, in plain words, so nobody has to ask "is it on yet?". Depending on the item you'll see things like:

- Waiting for OK
- Searching, and when it'll check again
- Not out yet, with the release date
- Downloading, with how far along it is and the time left
- Unpacking or importing
- "3 of 8 ready" for a show that's partly there
- Needs the admin, when an import got stuck
- Not approved, with the reason you gave
- Ready, with a pop-up when it finishes

To hear about it with SignalBox closed, turn on [notifications](/docs/notifications/) on your Account page.

It's also the place to remember things for later. Movies and shows that are already in your library have an **Add to Watchlist** button next to **Play** (the bookmark), on the web and on the TV apps. Press it again to take the title off. That only changes your list and never deletes anything.

## Cast

Movies, shows and episodes all have a **Cast** row, and an episode's page lists its guest stars as well. Click someone (or press OK on them on a TV) and you get a page for that person. It starts with what you already have with them in it. Below that are other movies and shows they've been in, best known first, and each one opens a page where you can add it to your Watchlist. Profiles with a rating limit only see titles within it.

The most complete list comes from TMDB, through Seerr if you've connected it or with a free TMDB key saved under **Settings → Video playback**. Without either, SignalBox asks [Wikidata](https://www.wikidata.org) instead, which needs no account. You still get the well-known titles, but no life story, and smaller parts can be missing.

Radarr knows who's in your movies, but Sonarr doesn't keep a cast for shows. SignalBox gets that from Seerr or TMDB too, and from [TVmaze](https://www.tvmaze.com) if you haven't set up either. A brand new episode may not have its guest stars listed yet.

## Trending

Home has a **Trending** row on the web and on the TV apps: popular movies and shows, whether you have them or not. The ones in your library say so and open their usual page. The rest open a page with the description, the trailer and **Add to Watchlist**, and adding one works just like adding it from Search, approvals included. Profiles with a rating limit only see titles within it.

You don't need to connect anything extra. Movies come from Radarr, which already knows what's trending on TMDB. Sonarr doesn't have a list like that, so shows come from Seerr if you've connected it, or from TMDB if you saved a key under **Settings → Video playback**. If you have neither, SignalBox asks [TVmaze](https://www.tvmaze.com) for popular shows with new episodes this week. Seerr or a TMDB key also adds the cast to the pages of movies you don't have.

If you'd rather not have it, turn off **Show a Trending row on Home** under **Settings → Requests**. That also stops SignalBox looking anything up for it.

## Watchlists

SignalBox can also pull in each person's Plex and Jellyfin watchlists and show them on their Watchlist here.

The **Plex watchlist** comes through [Pulsarr](/docs/services/pulsarr/) if you run it. Without Pulsarr, SignalBox can still read the watchlist for the Plex account whose token you saved in the [Plex settings](/docs/services/plex/).

The **Jellyfin watchlist** works if you have the Jellyfin Enhanced or KefinTweaks plugin. Those plugins use Jellyfin's "liked" flag as the watchlist, so that's what SignalBox reads.

Watchlist items get a little Plex or Jellyfin tag, on the web and on the Roku app's Watchlist too. If something isn't in Radarr or Sonarr yet, there's a **Get it** button next to it. SignalBox matches people up by name, and if it guesses wrong you can fix who's who under **Settings → People**.

## Watch progress from Plex and Jellyfin

If you're halfway through an episode in Plex or a movie in Jellyfin, SignalBox can pick it up from there. It shows in Continue watching with the time you have left, and the bars and watched marks on posters, seasons and pages match too. It goes the other way as well: what you watch or mark in SignalBox is sent back to both.

It starts by itself once Plex or Jellyfin is connected. SignalBox checks every couple of minutes, and again when you open Home. If the same title was watched in more than one place, the most recent one wins.

**Jellyfin** works for everyone, matched by name. **Plex** keeps each person's progress behind their own sign-in. The account whose token you saved is covered already, and SignalBox takes that to be the first admin. Everyone else needs their Plex account connected once, which can happen in two ways:

- They do it themselves with **Connect Plex** on their Account page.
- You do it for them under **Settings → People**: open **Plex and Jellyfin** under their name and press **Connect Plex**. That gives you a link. Open it in a private window and sign in to Plex as that person, because in your normal window Plex may just use your own account.

Either way the sign-in happens on Plex's own page, so SignalBox never sees the password. It keeps a key to your Plex server for that person, not one for their whole Plex account. Your server has to be shared with them in Plex first. Managed users in a Plex Home have no sign-in of their own, so they can't be connected.

You can change who's who under **Settings → People** (open **Plex and Jellyfin** under someone's name), or turn it off for someone. There's also a switch to stop sending their SignalBox progress back, and a **Sync now** button if you don't want to wait. Turning a server off removes the progress that came from it.

A few things to know:

- Titles are matched to Radarr and Sonarr by their TMDB, TheTVDB or IMDb id. Something that's only in Plex or Jellyfin won't show up here.
- Marking something unwatched in Plex or Jellyfin can take up to 12 hours to show here, or press **Sync now**.
- SignalBox doesn't copy progress between Plex and Jellyfin. If you want those two to match each other, [WatchState](https://github.com/arabcoders/watchstate) does that, and it's fine to run both.

## Seerr and Pulsarr

Already using [Seerr](/docs/services/seerr/) (or Overseerr or Jellyseerr) or [Pulsarr](/docs/services/pulsarr/)? Connect them and their requests show up on the Requests page alongside SignalBox's own. Anything waiting for approval can be approved or declined right there, without opening the other app.
