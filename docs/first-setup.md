# First setup

## Make your admin account

The first time SignalBox starts, it writes an 8-digit **setup code** to its log. That way only someone with access to the server can create the first account.

```sh
docker logs signalbox
```

Open SignalBox (`http://<server-ip>:1111`), type in the code, then pick your name, a username and a password of at least 10 characters. That's you set up as the admin, and you'll land on **Settings → Services**.

> Lost the code? It's printed again every time the container starts, right up until the admin account exists. Run `docker restart signalbox && docker logs signalbox` and it'll be there.

## Connect your services

Every service has its own card in **Settings → Services**, grouped the same way as the dashboard. Open one up and:

1. Put in its **address**, like `http://192.168.1.20:7878`. Use the LAN IP or a hostname SignalBox can reach. Don't use `localhost`, because inside the container that just means SignalBox itself.
2. Add its **key**, or a **username and password**, depending on the service. Not sure where to find it? Tap the ⓘ next to the service name. It tells you, and links to the full page here.
3. Hit **Test** to check it, then **Test and save**. If the service doesn't answer, nothing gets saved.

There's also an optional **Remote address**. That's the address you'd use for the service when you're out, say `https://sonarr.example.com` behind a reverse proxy. SignalBox only uses it for the "Open" links when you're away from home. There's more in [remote access](/docs/remote-access/).

If you only connect two things today, make them Radarr and Sonarr. Requests, the library and the video player all depend on them. Everything else adds its own card to the dashboard.

## The dashboard

As you connect services, their cards show up on the dashboard: Now playing, Downloads, Requests waiting on you, Recently added, Coming up, Servers, Uptime and so on. Members get a simpler version with their list and what's new.

At the bottom there's a **Services** card with a status light for each connected service. Tap a name to open that service, or the gear to jump to its settings in SignalBox.

Up top you'll see a **Getting started** list. It ticks things off as you set them up (Radarr and Sonarr, a download client, people, a TV and so on), so it's an easy way to see what's left. Once you're done with it, press **Hide the guide**. You can bring it back from Edit layout.

### Make it yours

Press **Edit layout** above the cards. Drag a card to move it, or use the arrows if you're on a phone. **Hide** takes a card off your dashboard without disconnecting anything, and **Show** puts it back. Changes save as you go, and **Reset to default** undoes the lot.

Everyone's layout is their own, so hiding the Cameras card for yourself doesn't hide it for anyone else. When you connect a new service, its card shows up next to where it would normally sit, and you can move it from there.

## What next

- Add the people you live with: [People and requests](/docs/people-and-requests/).
- Watch your movies and shows in the browser: [Video playback](/docs/video-playback/).
- Get it on the TV: [Roku app](/docs/roku/).
