# Navidrome

Navidrome streams your music collection.

## Set it up

1. You just need a Navidrome username and password. If you use an admin account, SignalBox can see everyone who's listening. A normal account only sees itself.
2. In SignalBox, open **Settings → Services → Music → Navidrome**, put in its address (usually port `4533`) and the login, and press **Test and save**.

## What you get

Anyone listening shows up in **Now playing**, with the album cover, artist, album, format and bitrate. Navidrome's newest albums also appear on the **Music** card.

There's also a **Music** page in the menu, so everyone can listen right inside SignalBox, on a phone or a computer:

- **Home** shows recently added, recently played and most played albums, plus a few picked at random.
- **Albums** and **Artists** list everything, and the search box finds artists, albums and songs.
- Album pages have **Play** and **Shuffle**, and you can start from any song. The player sits at the bottom of the page and keeps going while you browse the rest of SignalBox. On a phone the lock screen shows the cover and has next and previous buttons.
- Files a browser can't play (FLAC on some iPhones, for example) are converted to MP3 by Navidrome on the way.

## Good to know

Everyone plays music through the Navidrome account you put in, so play counts and "recently played" are shared by the whole house. If you want them kept apart, give each person their own Navidrome login and use the Navidrome app for now.

The Roku and the other TV apps have Music in their menu too, with the same albums.

SignalBox signs each request with a salted token, which is how the Subsonic API works, so your actual password isn't sent with every request.
