# Troubleshooting

## "Can't reach … at http://localhost…"

Inside the SignalBox container, `localhost` is SignalBox itself, not the machine it runs on. Use the service's LAN IP instead, like `http://192.168.1.20:7878`. If both are on the same Docker network, the container name works too.

## "… refused the API key" or "answered 401"

The key or password is wrong, or it's from a different copy of the service. Copy it again from wherever that service's page here says (the ⓘ in **Settings → Services** links straight to it). Some services also need certain permissions on the key, and their page lists those.

## "… is unreachable" or "timed out"

SignalBox couldn't connect to that address at all. The usual suspects:
- the wrong port (each service's page lists its usual one)
- `http` where it should be `https`, or the other way round
- a firewall between SignalBox and the service
- the service isn't running

You can test from inside SignalBox's container. `docker exec signalbox wget -qO- http://192.168.1.20:7878` should print something back.

## A card won't load, but the service itself is fine

Each card loads separately, so one broken service doesn't take the others down with it. The message on the card is whatever the service answered. For more detail, check the container log:

```sh
docker logs --since 15m signalbox
```

SignalBox doesn't log anything when things are working, so an empty log means nothing went wrong on its end.

## Video won't play, or the screen stays black

If it says **"Can't open the file"**, either the media folder isn't mounted, the mapping in **Settings → Video playback** is off, or the files aren't readable by everyone. Press **Save and check** on that page and it'll tell you which.

If it's **slow to start when you're away from home**, converting has to get ahead of your connection first. Try a lower quality in the player, or set up your graphics chip (see [video playback](/docs/video-playback/)).

If an **iPhone shows "Converting" but nothing plays**, go to **Settings → Video playback** and press **Test this method**. If the graphics chip test fails, switch back to software.

## Proxmox's certificate "isn't the one SignalBox trusted"

The first time you save Proxmox, SignalBox remembers its self-signed certificate. If you've since replaced that certificate, save Proxmox again in **Settings → Services** so it trusts the new one.

## The terminal won't connect

The [Proxmox page](/docs/services/proxmox/#terminals) goes through this properly. The short version: the token needs Sys.Console and VM.Console, your reverse proxy has to pass WebSockets, and some Proxmox versions need the optional console sign-in.

## Locked out

Five wrong passwords locks that username out from that address for 15 minutes, so waiting it out usually works. If another admin can sign in, they can set you a new password under **Settings → People**. If you've forgotten the only admin password, [open an issue](https://github.com/twaynick/signalbox/issues) and I'll help you get back in.

Lost the phone with your two-factor codes? Use one of your recovery codes. If you don't have those either, [there's a way back in](/docs/two-factor/#lost-your-phone-and-your-recovery-codes).

## Still stuck?

[Open an issue on GitHub](https://github.com/twaynick/signalbox/issues). Let me know which version you're on (it's shown in **Settings**) and paste the relevant lines from `docker logs signalbox`. Keys are hidden in the log, but give it a quick look before you post it anyway.
