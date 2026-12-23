# SignalBox docs

SignalBox is a free app that runs on your own server, in one Docker container. The people you live with use it to watch movies, listen to audiobooks and ask for new things. You use it to see how your downloads, servers, network and smart home are doing.

These pages explain how to install it, how to connect each service, and what to try when something doesn't work.

## Where to start

1. [Install](/docs/install/) SignalBox on Proxmox, or on any machine that runs Docker.
2. Go through the [first setup](/docs/first-setup/), where you make your admin account and connect a couple of services.
3. Add everyone else you live with. [People and requests](/docs/people-and-requests/) explains what they can and can't see.
4. Set up [video playback](/docs/video-playback/), then get the [Roku app](/docs/roku/) on your TVs. You can add your [photos](/docs/photos/) at this point too.
5. If you want to use SignalBox away from home, read [Remote access](/docs/remote-access/).

## Services

SignalBox connects to about 90 services, including Radarr, Sonarr, Plex, Jellyfin, Proxmox and Home Assistant. Each one has a page in the [services list](/docs/services/) that says what SignalBox does with it and how to connect it. If you don't run it yet, there's a [Docker Compose file](/docs/docker-compose/) at the bottom of its page. There's a shorter version inside SignalBox as well: tap the ⓘ next to a service in **Settings → Services**.

## Your keys and your data

Your service keys and passwords stay in one config file on your server, and SignalBox never sends them to a browser or a TV. It tests each service before saving it, so you find out about a wrong key right away.

People who aren't admins see the library and their own Watchlist. They can't get to downloads, settings or service addresses.

You don't need an account with anyone to use SignalBox, and it has no ads or tracking. It does contact a few outside sites to do its job. For example, it downloads service logos, checks GitHub for a newer version, and may ask TVmaze which shows are popular this week. The [settings reference](/docs/settings-reference/) explains how to turn those off.

> If you get stuck, try [Troubleshooting](/docs/troubleshooting/) first. If that doesn't fix it, [open an issue on GitHub](https://github.com/twaynick/signalbox/issues) and I'll take a look.
