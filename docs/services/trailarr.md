# Trailarr

Trailarr downloads a trailer for everything in Radarr and Sonarr and saves it next to the movie or show. SignalBox plays those like any other video, so the **Trailer** button works right away on the web and on every TV. That includes Roku, which can't play YouTube itself.

## Connect it

1. Install Trailarr and connect it to Radarr and Sonarr. It walks you through that the first time. It's usually on port `7889`.
2. In Trailarr, go to **Settings → About** and copy the **API Key**.
3. In SignalBox, open **Settings → Services → Library → Trailarr**, enter its address, paste the key and press **Test and save**.

Trailarr has to see your media folders at the same paths as Radarr and Sonarr, or the trailers end up in the wrong place. If those run in Docker, give Trailarr the same folder mappings.

## Getting trailers

If you press **Trailer** on a Roku and there isn't one yet, SignalBox asks Trailarr for it. The TV waits while it downloads, usually for less than a minute, and then plays it. Everyone else has it after that too. Admins can also use **Get the trailer (Trailarr)** in the ⋯ menu on a movie or show page.

SignalBox uses the Trailarr profile that's turned on for movies, or for shows, and has the highest priority. If you've only set one up for movies, add one for shows under **Trailarr → Settings → Profiles**.

## Getting the right trailer

When Trailarr searches YouTube by itself, it takes the first video that's about the right length. For a show called Body Cam, that can be the trailer of the movie Body Cam. So SignalBox looks up the trailer first and tells Trailarr which video to download.

For a movie that's the one Radarr has, or one that TMDB lists. For a show it's one that TMDB lists. If there are none, SignalBox searches YouTube. A show's trailer has to have the show's full name and come from the network's own channel. A movie's has to have its full name, and its year or the studio's channel. When SignalBox isn't sure, there's no trailer.

Trailarr also downloads trailers on its own schedule, and those can still be wrong. To stop that, open **Settings → Video playback** and turn on **Only get trailers SignalBox is sure about**. Movies and shows each have their own switch. It turns off **Search YouTube** (and **Always Search**) in Trailarr's trailer profiles for movies or for shows. Every hour, SignalBox gives Trailarr the right videos for titles that don't have a trailer yet. You need Trailarr 0.14 or newer for this.

If you already have some wrong ones, press **Check movie trailers** or **Check show trailers** in the same place. It lists the trailers that look like they're for something else, and what SignalBox would use instead. When you replace one, Trailarr deletes the old file and downloads the new one. Trailarr downloads one at a time, and the list shows how far it is. If one doesn't download, you see Trailarr's reason and can try again or choose another video. Trailer files that Trailarr didn't download itself are left alone.

If you've deleted a wrong trailer yourself, the title is listed with **Get it** when SignalBox knows the right one. Some movies end up under **to look at yourself**, because the video has the right name but nothing says which movie it's for. That happens with remakes.

You can also pick one yourself with **Choose the trailer** in the ⋯ menu on the movie or show's page. Use one from the list, paste a YouTube link, or choose to have no trailer.

## All your trailers, and deleting them

**Settings → Video playback → See them all** opens a list of every trailer Trailarr has for whole movies and shows. Season trailers aren't in it. You can search it, sort it by date or size, and tick the ones you want gone. **Select all** only picks what the search is showing.

**Delete** asks once before anything happens, because Trailarr deletes the file from your disk and it can't be undone. You also choose what comes next:

- **Get a better trailer** looks for a different one that SignalBox is sure about and has Trailarr download it. If there isn't one, the trailer you have stays.
- **Leave it without a trailer** means SignalBox shows none for that title, and Trailarr stops monitoring it so it doesn't download one again. Trailarr then also stops getting other videos for that title, like featurettes. To undo it, use **Choose the trailer** on the title's page.

Trailers you added yourself are marked, and this page never deletes them. SignalBox goes by the YouTube id that Trailarr finds in a file. If you downloaded a trailer yourself with yt-dlp, the file can have one too, and then it looks like one of Trailarr's.

## The dashboard card

The **Trailers** card on the dashboard shows how many of your movies and shows have a trailer and what's downloading. If one keeps failing, it's listed with Trailarr's reason.

Trailarr can't help with things you haven't added yet, because they aren't in Radarr or Sonarr. Those trailers still come from YouTube, and the [video playback guide](/docs/video-playback/) explains how.

## Docker Compose

If you don't have Trailarr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  trailarr:
    image: nandyalu/trailarr:latest
    container_name: trailarr
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/movies:/movies   # the same as in Radarr
      - /mnt/media/tv:/tv           # the same as in Sonarr
    ports:
      - 7889:7889
```

Once it's running, open `http://<server-ip>:7889`.
