# Troubleshooting

## "Can't reach … at http://localhost…"

Inside the container, `localhost` means SignalBox itself, not the machine it's running on. Use the service's LAN IP instead, like `http://192.168.1.20:7878`. The container name also works if both are on the same Docker network.

## "… refused the API key" or "answered 401"

Either the key or password is wrong, or it belongs to a different copy of the service. Copy it again from the place its page here tells you to look (the ⓘ in **Settings → Services** links to that page). A few services also need the key to have certain permissions, and their pages list them.

## "… is unreachable" or "timed out"

SignalBox couldn't connect to that address. Check that the service is running and that you have the right port, since each service's page lists its usual one. It's also easy to mix up `http` and `https`. If all of that looks right, there may be a firewall between SignalBox and the service.

To test the connection from inside SignalBox's container, run this with your service's address. It should print something back:

```sh
docker exec signalbox wget -qO- http://192.168.1.20:7878
```

## A card won't load, but the service itself is fine

The message on the card is whatever the service answered, so start with that. Cards load separately, which is why the others still work. The container log may tell you more:

```sh
docker logs --since 15m signalbox
```

SignalBox only logs problems and a few things like video conversions, so don't worry if the log is empty.

## Video won't play, or the screen stays black

**"Can't open the file"** means the media folder isn't mounted, the mapping in **Settings → Video playback** is wrong, or the files aren't readable by everyone. Press **Save and check** on that page to find out which.

**If video is slow to start when you're away from home**, your server is probably having trouble converting it fast enough for the connection. Pick a lower quality in the player, or set up your graphics chip ([video playback](/docs/video-playback/) explains how).

**If an iPhone says "Converting" but nothing plays**, go to **Settings → Video playback** and press **Test this method**. If the graphics chip fails the test, switch back to software.

## Proxmox's certificate "isn't the one SignalBox trusted"

SignalBox remembers Proxmox's self-signed certificate from the first time you saved it. If you've replaced that certificate since, save Proxmox again in **Settings → Services** and SignalBox will trust the new one.

## The terminal won't connect

Check that the token has Sys.Console and VM.Console, and that your reverse proxy passes WebSockets. Some Proxmox versions also need the optional console sign-in. The [Proxmox page](/docs/services/proxmox/#terminals) goes through each of these.

## Locked out

After five wrong passwords, that username is locked out from that address for 15 minutes. You can usually just wait. If you've forgotten the password, another admin can set a new one under **Settings → People**. If you were the only admin, [open an issue](https://github.com/twaynick/signalbox/issues) and I'll help you get back in.

If you've lost the phone with your two-factor codes, use one of your recovery codes. If you don't have those either, [there's still a way in](/docs/two-factor/#lost-your-phone-and-your-recovery-codes).

## Still stuck?

[Open an issue on GitHub](https://github.com/twaynick/signalbox/issues). Tell me which version you're on (it's in **Settings**) and paste the lines from `docker logs signalbox` that look related. Keys are hidden in the log, but look it over before you post it anyway.
