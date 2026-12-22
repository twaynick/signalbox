# qBittorrent

qBittorrent is a torrent client.

## Set it up

1. In qBittorrent, open **Tools → Options → Web UI**. Make sure the Web UI is turned on, and note its port, username and password.
2. In SignalBox, open **Settings → Services → Downloads → qBittorrent**, put in the Web UI address, username and password, and press **Test and save**.

> If SignalBox's IP is on qBittorrent's "Bypass authentication for clients in whitelisted IP subnets" list, you can leave the username and password empty.

## What you get

Your torrents show up on the **Downloads** card and the Downloads page along with everything else, with **Pause all** and **Resume all**. Files being moved after they finish appear under "Unpacking & moving", and finished ones end up in History.

On the Downloads page you can also pause one torrent, move it to the top or remove it. Removing an unfinished torrent deletes its files. Removing a finished one from History keeps them, unless you tick the box to delete them too. Moving to the top needs **Torrent Queueing**, which is in qBittorrent's options under **BitTorrent**.

## Good to know

If you start getting "answered 403" after a few attempts, qBittorrent has banned the address for too many wrong passwords. Either wait it out or restart qBittorrent, then try again with the right password.
