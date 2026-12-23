# SignalBox docs

SignalBox is a free, self-hosted home for everything running on your homelab. It's a single Docker container, and it pulls your services onto one dashboard the whole household can use: requests, downloads, a video and audiobook player, a Roku app, and cards for your servers, network and smart home.

This is where you'll find how to install it, how to hook up each service, and what to try when something isn't working.

## Where to start

If you're new, go through these in order:

1. [Install](/docs/install/) it on Proxmox or any machine that runs Docker.
2. Do the [first setup](/docs/first-setup/). You'll make your admin account and connect a couple of services.
3. Add the rest of the household in [People and requests](/docs/people-and-requests/).
4. Set up [video playback](/docs/video-playback/), then put the [Roku app](/docs/roku/) on your TVs. Add your [photos](/docs/photos/) too if you like.
5. Want it away from home too? Read [Remote access](/docs/remote-access/).

## Services

SignalBox works with over 30 services, from Radarr and Sonarr to Plex, Jellyfin, Proxmox and Home Assistant. Each one has its own page in the [services list](/docs/services/) that tells you what SignalBox does with it and what you'll need to connect it. Inside SignalBox, tap the ⓘ next to a service in **Settings → Services** and you'll get the short version plus a link back here.

## Your keys and your data

A few things worth knowing up front:

- SignalBox tests every service before saving it, so a wrong key gets caught right away instead of failing later.
- Keys and passwords stay on your server in one config file. They're never sent to a browser or a TV.
- Members of the household only see their own Watchlist and the library. Downloads, settings and service addresses are admin-only.
- There are no accounts, no ads and no tracking, and SignalBox doesn't phone home. The one outside request it makes is to download service logos, and you can [turn that off](/docs/settings-reference/).

> Stuck? Have a look at [Troubleshooting](/docs/troubleshooting/). If that doesn't sort it out, [open an issue on GitHub](https://github.com/twaynick/signalbox/issues) and I'll take a look.
