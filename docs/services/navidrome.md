# Navidrome

Navidrome streams your music collection.

## Set it up

1. You just need a Navidrome username and password. If you use an admin account, SignalBox can see everyone who's listening. A normal account only sees itself.
2. In SignalBox, open **Settings → Services → Music → Navidrome**, put in its address (usually port `4533`) and the login, and press **Test and save**.

## What you get

Anyone listening shows up in **Now playing**, with the album cover, artist, album, format and bitrate. Navidrome's newest albums also appear on the **Music** card.

## Good to know

SignalBox signs each request with a salted token, which is how the Subsonic API works, so your actual password isn't sent with every request.
