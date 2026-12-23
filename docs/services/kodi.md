# Kodi

If you have Kodi on a box in the living room, SignalBox can show what it's playing and lets you pause or stop it from the dashboard.

1. In Kodi, go to **Settings → Services → Control** and turn on **Allow remote control via HTTP**. Set a username and password there too.
2. In SignalBox, open **Settings → Services → Watch → Kodi**. Enter the box's address with the port from that screen (usually `8080`), plus the username and password, and press **Test and save**.

The **Kodi** card has the title, the show and episode if it's TV, and how far in it is. It updates every few seconds while it's on screen. **Pause** and **Play** work right away, but **Stop** asks first, because you can't undo it.

New movies and episodes in Kodi's own library are in **Recently added**, next to the ones from Plex, Jellyfin and Emby. When the box is off, they aren't shown.

You can only connect one Kodi, so if you have several, pick the one you use most.

## Docker Compose

There's no official container for Kodi, because it plays video on the screen it's plugged into. [Get it for your device](https://kodi.tv/download/) from Kodi's website.
