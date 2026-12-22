# Photos

This page is about photo folders on your server. If you use Immich, [connect it](/docs/services/immich/) and you can open and manage that library in SignalBox too.

SignalBox can show your photos and home videos the way Plex's photo libraries do. Point it at the folders where your pictures already live, and everyone gets a **Photos** page with a timeline, albums and a slideshow. SignalBox only reads the folders. Nothing gets moved, renamed or uploaded anywhere.

## Add your photo folders

1. Give the SignalBox container read-only access to the folder. In `docker-compose.yml`, under `volumes`, add a line like this one (left side is the folder on your server, right side is where SignalBox sees it), then run `docker compose up -d`:

   ```yaml
         - /mnt/photos:/photos:ro
   ```

2. In SignalBox, open **Settings → Photos**, type the path SignalBox sees (`/photos` in the example), give it a name, and press **Save**.

You can add more than one folder. Each one can be for **Everyone** or **Only admins**, which is handy for a folder of scanned documents or anything else the kids don't need to see.

The first look through a big folder takes a few minutes, because SignalBox opens each picture once to read when it was taken. After that it only opens new files. It checks for new photos every 15 minutes while someone's using the Photos page, or right away when you press **Look for new photos**.

## What you get

- **Timeline:** everything, newest first, grouped by month. The **Jump to** menu takes you straight to a month.
- **Albums:** each folder is an album, and folders inside it are albums inside that one. If you only added one folder, its sub-folders are your albums.
- **The viewer:** click a photo to see it big. Use the arrow keys (or swipe on a phone) to move through them, **I** for the details (when it was taken, the camera, the file), and the download button for the original file. **Esc**, the close button or your browser's Back button takes you back to the grid.
- **Slideshow:** the play button in the viewer, or **Slideshow** on an album, moves to the next photo every 5 seconds. Videos play all the way through and then the slideshow carries on. Space starts and stops it.
- **Videos:** phone videos show up next to the photos with their length, and play right in the viewer.

## Which files work

Photos: JPEG, PNG, WebP, GIF, HEIC/HEIF (iPhone photos), AVIF, TIFF and BMP. Videos: MP4, MOV, M4V, WebM, MKV, AVI, 3GP and MTS. Files and folders whose names start with a dot are skipped, and so are Synology's `@eaDir` thumbnail folders and recycle bins.

The date comes from the photo itself (the EXIF "date taken" that phones and cameras write), or the video's recording time. If a file has neither, SignalBox uses the file's own date, and the details panel says "File date" instead of "Taken".

## Good to know

- SignalBox makes smaller copies of each photo for the grid and the viewer, and keeps them in its config folder (up to 4 GB by default, set with `SB_PHOTO_CACHE_MB`). The oldest ones get cleared out first when it fills up.
- Photos are turned the right way up, using the same information your phone uses.
- Videos play as they are, so a format your browser can't handle (an old AVI, say) shows a **Download it** button instead.
- Photos are on the TVs too: the [Roku app](/docs/roku/) and the [other TV apps](/docs/other-tvs/) have a Photos item in their menu with the same timeline, albums and slideshow.
