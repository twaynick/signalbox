# Updates and backups

## Updating

New versions are published to `ghcr.io/twaynick/signalbox`. All your setup lives in the config volume, so updating doesn't lose anything.

If you installed with the Proxmox script, type `signalbox-update` in the container's Console. Or from the Proxmox host:

```sh
pct exec <CTID> -- signalbox-update
```

With Docker Compose, run this in the folder that has your `docker-compose.yml`:

```sh
docker compose pull && docker compose up -d
```

You can see what's new in each version in the [changelog](https://github.com/twaynick/signalbox/blob/main/CHANGELOG.md).

The Roku app updates itself through Roku, so there's nothing to do on the TVs.

## Backing up

Go to **Settings → Backup**, type your password and press **Download backup**. You get one file with everything SignalBox remembers: people, services with their keys, settings, requests, playlists, linked TVs and where everyone is in what they're watching.

The file is locked with your SignalBox password, because it has all your service keys in it. You need that same password to restore it. If you change your password later, older backups still open with the old one, so I'd make a new backup after changing it. There's no way into the file without the password.

Keep it somewhere other than the server, like your computer or a cloud drive. A backup on the same disk doesn't help when that disk dies. I make a new one after connecting a service or adding someone.

Your movies, shows, photos and books aren't in it. Neither is what SignalBox can make again by itself, like fast-forward previews and service logos.

## Restoring

On a server that's already running, go to **Settings → Backup → Restore a backup**. Pick the file and type its password. SignalBox shows what's in it next to what you have now, and nothing changes until you press **Replace everything**.

On a new server, or after reinstalling, press **Restore from a backup instead** on the very first page. You need the setup code from the container's log, the same as for making the first account.

SignalBox then starts again by itself, which takes a few seconds. After that:

- Everyone has to sign in again, with the password they had when the backup was made.
- TVs that were linked back then are linked again, including any you've removed since. Check **Settings → TVs**.
- Phones that get notifications start getting them again once you've signed in on them.
- If your media is mounted at a different path on the new server, fix it under **Settings → Video playback**.

A backup from an older SignalBox is fine. If it's from a newer one, update the server first.

## If a restore goes wrong

SignalBox keeps the settings from before the restore. If it can't start with the restored ones, it puts the old ones back the next time it starts, which Docker normally does by itself.

If it starts but you can't sign in, or it was the wrong file, go back with this:

```sh
docker exec signalbox node src/undo-restore.js && docker restart signalbox
```

If you installed with the Proxmox script, run it from the Proxmox host (use your container's number in place of 110):

```sh
pct exec 110 -- sh -c "docker exec signalbox node src/undo-restore.js && docker restart signalbox"
```

It goes back one restore. Running it again puts the restored settings back.

## Backing up by hand

If you'd rather have a script do it, everything is in one file, `/config/signalbox.json`:

```sh
docker cp signalbox:/config/signalbox.json ./signalbox-backup.json
```

> Unlike a backup from the Settings page, this copy isn't locked. Anyone who gets it can read all your service keys and the secrets behind any two-factor codes, so keep it somewhere private.

You can restore a copy like this the same way, from **Settings → Backup** or a new server's first page. It doesn't ask for a password.

If your backup tool copies the whole config folder, you can leave out `cache`. SignalBox makes those files again when it needs them, and your backups stay much smaller.
