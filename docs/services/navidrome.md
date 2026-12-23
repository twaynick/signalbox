# Navidrome

With Navidrome connected, everyone can listen to your music in SignalBox, on the web and on TVs.

## Connect it

In SignalBox, open **Settings → Services → Music → Navidrome**, enter its address (usually port `4533`) with a Navidrome username and password, and press **Test and save**.

If you use an admin account, **Now playing** shows everyone who's listening, with the album cover, artist, album, format and bitrate. A normal account only sees itself. SignalBox doesn't send the password with each request. It signs them with a salted token, which is how the Subsonic API works.

Navidrome's newest albums are on the dashboard's **Music** card.

## Listening

The **Music** page in the menu starts with albums you added or played recently, the ones you play most, and a few random ones. **Albums** and **Artists** list everything, and the search box finds artists, albums and songs.

Open an album and press **Play** or **Shuffle**, or start from any song. The player stays at the bottom of the page while you use the rest of SignalBox. On a phone, the lock screen has the cover and buttons for next and previous. If your browser can't play a file, like FLAC on some iPhones, Navidrome converts it to MP3.

The Roku app and the other TV apps have Music in their menu too, with the same albums.

## Play counts are shared

Everyone in SignalBox plays music through the one Navidrome account you entered. Play counts and "recently played" are therefore the same for the whole house. If you want to keep them separate, give everyone their own Navidrome login and have them use the Navidrome app for now.

## Docker Compose

If you don't have Navidrome yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  navidrome:
    image: navidrome/navidrome:latest
    container_name: navidrome
    restart: unless-stopped
    user: "1000:1000"
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./data:/data
      - /mnt/media/music:/music:ro
    ports:
      - 4533:4533
```

Navidrome runs as your own user in this file, so create its folder before you start it:

```sh
mkdir data
```

Once it's running, open `http://<server-ip>:4533`. The first account you make is the admin.
