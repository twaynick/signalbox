# Kodi

Kodi is the media player a lot of people run on a living room box. SignalBox shows what it's playing and gives you pause and stop from the dashboard.

## Set it up

1. In Kodi, go to **Settings → Services → Control** and turn on **Allow remote control via HTTP**. Set a username and password there while you're at it.
2. In SignalBox, open **Settings → Services → Watch → Kodi**.
3. Put in the Kodi box's address with the port from that screen (usually `8080`), plus the username and password, and press **Test and save**.

## What you get

A **Kodi** card with whatever's playing right now: the title, the show and episode if it's TV, how far in it is, and **Pause** (or **Play**) and **Stop** buttons. It refreshes every few seconds while it's on screen.

New movies and episodes in Kodi's own library also show up in **Recently added**, next to the ones from Plex, Jellyfin and Emby. If the Kodi box is off, the row just leaves them out.

## Good to know

Stop asks you first, since there's no undo for it. If you run more than one Kodi, connect the one you care about most. SignalBox only talks to one.
