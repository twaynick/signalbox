# Running services with Docker Compose

If you want to use a service you don't have yet, there's a compose file at the bottom of its [page](/docs/services/). The files stay close to each project's own defaults, so there isn't much to change. This page explains the parts you should check before you start one.

If you already run the service, you don't need any of this. SignalBox connects to it no matter how you installed it.

## Start one

You need [Docker](https://docs.docker.com/engine/install/), which comes with Compose now.

1. Make a folder for the service, like `radarr`. Each service needs its own.
2. Save the compose file in it as `docker-compose.yml`.
3. Go through [what to change first](#what-to-change-first).
4. If the service's page says to make a folder or save a second file, do that now.
5. In that folder, run `docker compose up -d`.

The service's page tells you which address to open. Where it says `<server-ip>`, use your server's own address, like `http://192.168.1.20:7878`. Give SignalBox the same address, unless the page says something else.

## What to change first

### Passwords and keys

Replace anything that says `change-me`, `change-this-...` or `paste-...-here`. If you need a long random secret, this makes one:

```sh
openssl rand -hex 32
```

If the file includes a database, its password is in there twice, once for the app and once for the database, and they have to be the same. Pick it before you start the service for the first time. Most databases only read the password when they're created, so changing it in the file later doesn't work.

### Your user

`PUID` and `PGID` (or `user:`) set who owns the files the service makes. On most Linux systems, `1000` is the first user. Run `id` to see your own number. If you want to [play the files](/docs/video-playback/) in SignalBox, it has to be able to read them too.

### Time zone

Change `TZ=Etc/UTC` to your own time zone, like `America/Chicago` or `Europe/London`. The service works without that, but its times will be off.

### Folders

In a line like `/mnt/media/movies:/movies`, the left side is the folder on your server, and the right side is what the service calls it. Change the left side to where your files are, and leave the right side alone.

The compose files assume your media is in these folders:

- `/mnt/media/movies` and `/mnt/media/tv`
- `/mnt/media/music`, `/mnt/media/books` and so on
- `/mnt/media/downloads` for the download clients

A path that starts with `./` is in the folder you made for the service. Its settings are in there, so back that folder up.

Radarr, Sonarr and your download client all have to find downloads at the same path. In these files that's `/downloads`, so you don't have to change anything. The downside is that finished files are copied to your library and not moved, which takes twice the space while a torrent is still seeding. If you'd rather avoid that, mount `/mnt/media:/data` in all of them and set the folders inside each app.

### Ports

In `8080:80`, the left side is the port on your server, and the right side is the one inside the container. Two services can't use the same port on your server, and a lot of them want `8080` or `3000`. If you get "port is already allocated", change the left side to one that's free, like `8090:80`, and use that port in SignalBox. For a few services you have to change more than that, and their pages tell you what.

Most of these files are for using at home over plain http, so don't open the ports to the internet. If you need to reach something from outside, see [remote access](/docs/remote-access/).

## Updating

Run this in the service's folder:

```sh
docker compose pull && docker compose up -d
```

## If something doesn't work

Run `docker compose logs` in the service's folder. The last few lines usually say what's wrong.

### Port 53 is already in use

Pi-hole, AdGuard Home and Technitium need port 53. On Ubuntu, the system's own DNS helper is already using it. These commands make it let go of the port:

```sh
sudo mkdir -p /etc/systemd/resolved.conf.d
printf '[Resolve]\nDNSStubListener=no\n' | sudo tee /etc/systemd/resolved.conf.d/no-stub.conf
sudo ln -sf /run/systemd/resolve/resolv.conf /etc/resolv.conf
sudo systemctl restart systemd-resolved
```

Your server still uses the DNS it gets from your router.

### Permission denied

The service can't write to its folder, or can't read your files. Make sure the folder belongs to the user you set in `PUID` and `PGID`:

```sh
sudo chown -R 1000:1000 ./config
```

### Address family not supported

If a container keeps restarting and this is in its log, IPv6 is turned off on your server and the app needs it. This happens with n8n, Komodo and the Docker socket proxy. Turn IPv6 back on to fix it, even if your network doesn't use it.
