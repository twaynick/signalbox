# rTorrent

rTorrent doesn't have a web page of its own, so it usually sits behind ruTorrent, Flood or a plain web server that passes its XML-RPC through. SignalBox talks to that same XML-RPC endpoint.

## Set it up

1. Find the address of the XML-RPC endpoint. It usually ends in `/RPC2`, like `http://192.168.1.20:8000/RPC2`. If you leave `/RPC2` off, SignalBox adds it for you.
2. In SignalBox, open **Settings → Services → Downloads → rTorrent** and put that address in.
3. If the web server in front of rTorrent asks for a username and password, enter them. Otherwise leave both empty.
4. Press **Test and save**. The test shows rTorrent's version.

## What you get

rTorrent joins the **Downloads** card and the Downloads page next to your other clients: what's downloading, how fast, how long is left, and finished torrents in the history. The pause button pauses and resumes rTorrent along with everything else.

You can pause or remove a single torrent too. rTorrent doesn't delete files when a torrent is removed, so you'll have to clear those off the disk yourself.

## Good to know

If the test says nothing answers XML-RPC, the endpoint isn't exposed at that address. In ruTorrent setups it's often the web server's `/RPC2` location, and some images (like crazy-max/rtorrent-rutorrent) put it on its own port.
