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

There's only one file to worry about: `/config/signalbox.json`. It has your people, settings, requests and service keys. To copy it out:

```sh
docker cp signalbox:/config/signalbox.json ./signalbox-backup.json
```

> That file has all your service keys and passwords in it, so keep the backup somewhere private, like your password manager or an encrypted drive.

To restore, stop SignalBox, put the file back and start it again:

```sh
docker stop signalbox
docker cp ./signalbox-backup.json signalbox:/config/signalbox.json
docker start signalbox
```

You don't need to back up the service logos or anything in the `cache` folder inside the config folder. SignalBox makes those again when it needs them. If your backup tool lets you leave a folder out, leaving out `cache` keeps your backups much smaller.
