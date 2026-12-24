# Updates and backups

## Updating

Your settings are in the config volume, so you won't lose anything by updating. New versions are published to `ghcr.io/twaynick/signalbox`, and the [changelog](https://github.com/twaynick/signalbox/blob/main/CHANGELOG.md) says what's in each one.

If you used the Proxmox script, type `signalbox-update` in the container's Console, or run this on the Proxmox host:

```sh
pct exec <CTID> -- signalbox-update
```

If you use Docker Compose, run this in the folder with your `docker-compose.yml`:

```sh
docker compose pull && docker compose up -d
```

You don't need to do anything on your Roku TVs. Roku updates the app for you.

## Backing up

Go to **Settings → Backup**, type your password and press **Download backup**. You get one file with your people, services and their keys, settings, requests, playlists, linked TVs, how far everyone is in what they're watching, and the history behind the SignalBox stats card and everyone's year in review.

Because your service keys are in there, the file is locked with your SignalBox password, and you can't open it without that password. An older backup keeps the password you had when you made it. If you change your password, I'd make a new backup so you don't have to remember the old one.

Keep the file on your computer or in a cloud drive, not on the server. If the server's disk dies, you don't want the backup to go with it. It's also worth making a new one after you connect a service or add someone.

Your movies, shows, photos and books aren't in the backup. Neither are files SignalBox can make again, like fast-forward previews and service logos.

## Restoring

If SignalBox is already running, go to **Settings → Backup → Restore a backup**, pick the file and type its password. You'll see what's in the backup next to what you have now. Nothing changes until you press **Replace everything**.

On a new server, press **Restore from a backup instead** on the very first page. It asks for the setup code from the container's log, the same one you'd use to make the first account.

SignalBox restarts by itself, which takes a few seconds. Then:

- Everyone has to sign in again, with the password they had when the backup was made.
- Any TV that was linked back then is linked again, even if you've removed it since. Check **Settings → TVs**.
- Phones start getting notifications again once you've signed in on them.
- If your media is in a different place on the new server, fix the path under **Settings → Video playback**.

You can restore a backup from an older version of SignalBox. If it came from a newer one, update the server first.

## If a restore goes wrong

SignalBox keeps a copy of the settings you had before. If it can't start with the restored ones, it puts the old ones back the next time it starts, and Docker normally restarts it for you.

If it starts but you can't sign in, or you picked the wrong file, run this to go back:

```sh
docker exec signalbox node src/undo-restore.js && docker restart signalbox
```

If you used the Proxmox script, run it on the Proxmox host instead, with your container's number in place of 110:

```sh
pct exec 110 -- sh -c "docker exec signalbox node src/undo-restore.js && docker restart signalbox"
```

This only goes back one restore. If you run it a second time, you get the restored settings again.

## Backing up by hand

If you want a script to do your backups, copy `/config/signalbox.json`. Everything is in that one file:

```sh
docker cp signalbox:/config/signalbox.json ./signalbox-backup.json
```

> This copy isn't locked the way a backup from the Settings page is. Anyone who gets it can read your service keys and the secrets behind any two-factor codes, so be careful where you put it.

You can restore it from **Settings → Backup** or a new server's first page, like any other backup. It won't ask for a password.

If your backup tool copies the whole config folder, you can skip `cache`. SignalBox makes those files again when it needs them, and leaving them out keeps your backups a lot smaller.
