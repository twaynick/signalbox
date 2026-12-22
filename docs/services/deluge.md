# Deluge

Deluge is a torrent client. SignalBox talks to it through its Web UI.

## Set it up

1. Make sure Deluge's Web UI is running (usually on port `8112`) and that you know its password. You'll find it under **Preferences → Interface → Password**. There's no username.
2. In SignalBox, open **Settings → Services → Downloads → Deluge**, put in the Web UI address and password, and press **Test and save**.

## What you get

Your torrents on the Downloads card and page, with **Pause all**, **Resume all** and History.

On the Downloads page you can also pause one torrent, move it to the top or remove it. Removing an unfinished torrent deletes its files. Removing a finished one from History keeps them, unless you tick the box to delete them too.

## Good to know

If the Web UI isn't connected to a Deluge daemon yet, SignalBox connects it to the first one it knows about.
