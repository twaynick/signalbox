# Photos

SignalBox can show the photos and home videos you keep in folders on your server, a lot like Plex's photo libraries. Everyone gets a **Photos** page with a timeline, albums and a slideshow. SignalBox only reads the folders, so your files stay exactly where they are.

If your photos are in Immich, [connect that](/docs/services/immich/) instead, and you can open and manage your Immich library from SignalBox. You can also use both.

## Add your photo folders

First, give the SignalBox container read-only access to the folder. Add a line like this under `volumes` in `docker-compose.yml`, with the folder on your server on the left and the path SignalBox will see on the right:

```yaml
      - /mnt/photos:/photos:ro
```

Run `docker compose up -d`. Then open **Settings → Photos** in SignalBox, type the path on the right (`/photos` here), give the folder a name and press **Save**.

You can add as many folders as you like and choose whether each one is for **Everyone** or **Only admins**. Only admins is a good choice for something like a folder of scanned documents.

A big folder takes a few minutes the first time, because SignalBox opens every picture to read when it was taken. After that, it only opens new ones. It checks for those every 15 minutes while someone has the Photos page open, or whenever you press **Look for new photos**.

## Looking through them

The timeline has everything, newest first and grouped by month, and **Jump to** takes you to a particular month. In **Albums**, each folder is an album, and any folders inside it are albums inside that one. If you only added one folder, you'll see its sub-folders as your albums.

Click a photo to open it full size. The arrow keys move between photos, or you can swipe on a phone. Press **I** to see when it was taken, which camera took it and details about the file. There's a button to download the original too. To get back to the grid, press **Esc**, the close button or your browser's Back button.

To start a slideshow, press the play button in the viewer or **Slideshow** on an album. It shows each photo for 5 seconds and plays videos to the end before moving on. Space pauses it and starts it again.

Photos are on your TVs as well, with the same timeline, albums and slideshow. Look for Photos in the menu of the [Roku app](/docs/roku/) or the [other TV apps](/docs/other-tvs/).

## Which files work

- Photos can be JPEG, PNG, WebP, GIF, HEIC/HEIF (what iPhones use), AVIF, TIFF or BMP.
- Videos can be MP4, MOV, M4V, WebM, MKV, AVI, 3GP or MTS. They play as they are, so if your browser can't handle one (an old AVI, say), you get a **Download it** button instead.

SignalBox skips anything whose name starts with a dot, along with recycle bins and the `@eaDir` thumbnail folders Synology makes.

The date comes from the photo itself, where phones and cameras write when it was taken, or from the video's recording time. If the file doesn't have either, SignalBox uses the file's own date, and the details panel says "File date" instead of "Taken". It also uses what the camera wrote to turn photos the right way up.

## How much space it uses

SignalBox makes smaller copies of your photos so the pages load quickly. They're in its config folder and can take up to 4 GB, after which the oldest are deleted. You can change the limit with `SB_PHOTO_CACHE_MB`.
